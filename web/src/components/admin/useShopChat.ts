"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/api-client";
import {
  CHAT_MESSAGE_MAX_CHARS,
  CONFIRM_QUERY,
  createSseParser,
  historyFor,
  readAgentReply,
  relockItems,
  type ChatConfirm,
  type ChatCustomerRef,
  type ChatItem,
} from "@/lib/shop-assistant/chat-client";
import { readShopReply } from "@/lib/shop-assistant/detect";
import { forgetStoredReport } from "@/lib/shop-assistant/report-storage";

export type ShopChat = {
  /** False until the server says the assistant is switched on for this person. */
  enabled: boolean;
  items: ChatItem[];
  busy: boolean;
  /** `customers` are ids the person attached to this message. */
  send: (text: string, customers?: string[]) => void;
  /** Which token is which customer in this conversation. */
  refs: ChatCustomerRef[];
  /** Opens a customer list the assistant offered, after the person asks for it. */
  confirm: (itemId: number, tool: string) => void;
  /** Stops a reply that is still arriving. */
  stop: () => void;
  /** Hides every opened customer list again. */
  relock: () => void;
  reset: () => void;
};

/** The conversation with the store assistant. It lives in memory only. */
export function useShopChat(): ShopChat {
  const [enabled, setEnabled] = useState(false);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [refs, setRefs] = useState<ChatCustomerRef[]>([]);
  const refsRef = useRef<ChatCustomerRef[]>([]);
  const itemsRef = useRef<ChatItem[]>([]);
  const nextId = useRef(1);
  const request = useRef<AbortController | null>(null);

  const update = useCallback((change: (current: ChatItem[]) => ChatItem[]) => {
    itemsRef.current = change(itemsRef.current);
    setItems(itemsRef.current);
  }, []);

  useEffect(() => {
    let cancelled = false;
    adminFetch("/api/admin/shop-assistant/chat")
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as { enabled?: unknown } | null;
        if (!cancelled) setEnabled(res.ok && data?.enabled === true);
      })
      .catch(() => {
        if (!cancelled) setEnabled(false);
      });
    return () => {
      cancelled = true;
      request.current?.abort();
    };
  }, []);

  /**
   * Reads a streamed reply: shows what the assistant is doing and its words as
   * they arrive, and returns the `done` event's data (the finished reply).
   */
  const readStream = useCallback(
    async (body: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<unknown> => {
      const parse = createSseParser();
      const reader = body.getReader();
      const decoder = new TextDecoder();
      const previewId = nextId.current++;
      const preview = (change: (item: Extract<ChatItem, { kind: "assistant" }>) => Extract<ChatItem, { kind: "assistant" }>) =>
        update((current) => {
          const blank: Extract<ChatItem, { kind: "assistant" }> = { id: previewId, kind: "assistant", text: "", panels: [], confirms: [], pending: true };
          const has = current.some((item) => item.id === previewId);
          const withPreview = has ? current : [...current, blank];
          return withPreview.map((item) => (item.id === previewId && item.kind === "assistant" ? change(item) : item));
        });
      let final: unknown = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (done || signal.aborted) break;
        for (const { event, data } of parse(decoder.decode(value, { stream: true }))) {
          const d = (data ?? {}) as Record<string, unknown>;
          if (event === "status" && typeof d.text === "string") preview((item) => ({ ...item, status: d.text as string }));
          else if (event === "text" && typeof d.delta === "string") preview((item) => ({ ...item, status: undefined, text: item.text + (d.delta as string) }));
          else if (event === "done") final = data;
          else if (event === "error") final = { streamError: d.error };
        }
      }
      return final;
    },
    [update],
  );

  const send = useCallback(
    (raw: string, customers: string[] = []) => {
      const text = raw.replace(/\s+/g, " ").trim().slice(0, CHAT_MESSAGE_MAX_CHARS);
      if (!text || request.current) return;
      const history = historyFor(itemsRef.current);
      const userId = nextId.current++;
      update((current) => [...current, { id: userId, kind: "user", text, picked: customers, ambiguous: [] }]);
      const controller = new AbortController();
      request.current = controller;
      setBusy(true);
      adminFetch("/api/admin/shop-assistant/chat", {
        method: "POST",
        body: JSON.stringify({
          message: text,
          history,
          refs: refsRef.current,
          customers: customers.map((id) => ({ id })),
        }),
        headers: { Accept: "text/event-stream, application/json" },
        signal: controller.signal,
      })
        .then(async (res) => {
          const streamed = (res.headers.get("content-type") ?? "").includes("text/event-stream") && res.body;
          const data: unknown = streamed
            ? await readStream(res.body!, controller.signal)
            : await res.json().catch(() => null);
          if (controller.signal.aborted) return;
          // A stream that ended in an error event is an error reply.
          const failed = streamed && data !== null && typeof data === "object" && "streamError" in data;
          const reply = readAgentReply(res.ok && !failed, failed ? { error: (data as { streamError: unknown }).streamError } : data);
          if (reply.kind === "reply") {
            refsRef.current = reply.refs;
            setRefs(reply.refs);
          }
          update((current) => [
            // The preview shown while the reply streamed is replaced by the finished reply.
            ...current
              .filter((item) => !(item.kind === "assistant" && item.pending))
              .map((item) =>
                item.id === userId && item.kind === "user" && reply.kind === "reply"
                  ? { ...item, sent: reply.sent, ambiguous: reply.ambiguous }
                  : item,
              ),
            reply.kind === "reply"
              ? {
                  id: nextId.current++,
                  kind: "assistant",
                  text: reply.text,
                  caution: reply.caution,
                  panels: reply.panels,
                  confirms: reply.confirms.map((tool): ChatConfirm => ({ tool, state: "locked" })),
                  report: reply.report,
                }
              : { id: nextId.current++, kind: "error", text: reply.message },
          ]);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          update((current) => [
            ...current.filter((item) => !(item.kind === "assistant" && item.pending)),
            { id: nextId.current++, kind: "error", text: "Couldn't reach the assistant. Try again in a moment." },
          ]);
        })
        .finally(() => {
          if (request.current === controller) {
            request.current = null;
            setBusy(false);
          }
        });
    },
    [update, readStream],
  );

  /** Stops a reply that is still arriving. The server is told through the closed connection. */
  const stop = useCallback(() => {
    if (!request.current) return;
    request.current.abort();
    request.current = null;
    setBusy(false);
    update((current) => [
      ...current.filter((item) => !(item.kind === "assistant" && item.pending)),
      { id: nextId.current++, kind: "error", text: "Stopped." },
    ]);
  }, [update]);

  const setConfirm = useCallback(
    (itemId: number, tool: string, next: ChatConfirm) => {
      update((current) =>
        current.map((item) =>
          item.id === itemId && item.kind === "assistant"
            ? { ...item, confirms: item.confirms.map((c) => (c.tool === tool ? next : c)) }
            : item,
        ),
      );
    },
    [update],
  );

  const confirm = useCallback(
    (itemId: number, tool: string) => {
      setConfirm(itemId, tool, { tool, state: "loading" });
      // The same route, and the same checks, as the search box's confirm step.
      adminFetch("/api/admin/shop-assistant", {
        method: "POST",
        body: JSON.stringify({ query: CONFIRM_QUERY, confirm: true, tool }),
      })
        .then(async (res) => {
          const data: unknown = await res.json().catch(() => null);
          const reply = readShopReply(res.ok, res.status, data);
          setConfirm(
            itemId,
            tool,
            reply.kind === "answer" && reply.tool === tool
              ? { tool, state: "shown", answer: reply.answer }
              : {
                  tool,
                  state: "failed",
                  message: reply.kind === "error" ? reply.message : "Couldn't open that just now.",
                },
          );
        })
        .catch(() => setConfirm(itemId, tool, { tool, state: "failed", message: "Couldn't open that just now." }));
    },
    [setConfirm],
  );

  const relock = useCallback(() => update(relockItems), [update]);

  const reset = useCallback(() => {
    forgetStoredReport();
    request.current?.abort();
    request.current = null;
    setBusy(false);
    refsRef.current = [];
    setRefs([]);
    update(() => []);
  }, [update]);

  return { enabled, items, busy, send, stop, refs, confirm, relock, reset };
}
