"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "@/lib/api-client";
import {
  CHAT_MESSAGE_MAX_CHARS,
  CONFIRM_QUERY,
  applyProposalReply,
  confirmsFor,
  createSseParser,
  type ChatEventDraft,
  type ChatProposal,
  historyFor,
  readAgentReply,
  readCustomerCardReply,
  relockItems,
  type ChatConfirm,
  type ChatCustomerRef,
  type ChatItem,
} from "@/lib/shop-assistant/chat-client";
import { isSetupQuestion } from "@/lib/staff-assistant/setup-guide";
import { shiftQuestion } from "@/lib/shop-assistant/shift-questions";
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
  confirm: (itemId: number, tool: string, customer?: number, period?: Record<string, string>) => void;
  /** Stops a reply that is still arriving. */
  stop: () => void;
  editProposal: (itemId: number, text: string, topic?: string, event?: ChatEventDraft) => void;
  decideProposal: (itemId: number, action: "approve" | "decline", pin?: string) => void;
  /** Hides every opened customer list again. */
  relock: () => void;
  reset: () => void;
};

const CHAT_STORE = "shop-assistant-chat-v1";

function chatStoreKey(staffId: string): string {
  return `${CHAT_STORE}:${staffId}`;
}

/** The conversation survives a page change. A new sign-in gets its own copy. */
function readChatStore(staffId: string): { items: ChatItem[]; refs: ChatCustomerRef[]; next: number } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(chatStoreKey(staffId));
    if (!raw) return null;
    const data = JSON.parse(raw) as { items?: ChatItem[]; refs?: ChatCustomerRef[]; next?: number };
    if (!Array.isArray(data.items)) return null;
    const items = data.items
      .filter((item) => item && (item.kind === "user" || item.kind === "assistant" || item.kind === "error") && typeof item.text === "string")
      .filter((item) => !(item.kind === "assistant" && item.pending))
      .map((item) =>
        item.kind === "assistant" && item.proposal?.status === "sending"
          ? { ...item, proposal: { ...item.proposal, status: "pending" as const } }
          : item,
      )
      .slice(-40);
    const refs = Array.isArray(data.refs) ? data.refs.filter((ref) => ref && typeof ref.id === "string" && Number.isInteger(ref.n)) : [];
    const next = Math.max(items.reduce((max, item) => Math.max(max, item.id), 0) + 1, Number(data.next) || 1);
    return { items, refs, next };
  } catch {
    return null;
  }
}

function writeChatStore(staffId: string, items: ChatItem[], refs: ChatCustomerRef[], next: number) {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(chatStoreKey(staffId), JSON.stringify({ items: items.slice(-40), refs, next }));
  } catch {
    /* a full browser store should not wipe the conversation on screen */
  }
}

/** The conversation with the store assistant. It is kept for this sign-in until they start a new one. */
function newTurnId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function useShopChat(staffId: string): ShopChat {
  const [enabled, setEnabled] = useState(false);
  // StaffAssistantFor remounts whenever shop, user or staff identity changes.
  const [saved] = useState(() => readChatStore(staffId));
  const [items, setItems] = useState<ChatItem[]>(saved?.items ?? []);
  const [busy, setBusy] = useState(false);
  const [refs, setRefs] = useState<ChatCustomerRef[]>(saved?.refs ?? []);
  const refsRef = useRef<ChatCustomerRef[]>(refs);
  const itemsRef = useRef<ChatItem[]>(items);
  const nextId = useRef(saved?.next ?? 1);
  const request = useRef<AbortController | null>(null);


  useEffect(() => {

    writeChatStore(staffId, items, refs, nextId.current);
  }, [items, refs, staffId]);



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
   * Reads a streamed reply: shows what the assistant is doing while it works,
   * and returns the `done` event's data (the finished, figure-checked reply).
   * No words are shown before `done`: the server sends none, and a `text`
   * event, should one ever arrive, is ignored.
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
      const shift = customers.length === 0 && shiftQuestion(text);
      const setup = customers.length === 0 && isSetupQuestion(text);
      adminFetch(setup ? "/api/admin/assistant" : shift ? "/api/admin/shop-assistant" : "/api/admin/shop-assistant/chat", {
        method: "POST",
        body: JSON.stringify(shift || setup ? { query: text } : {
          message: text,
          history,
          refs: refsRef.current,
          customers: customers.map((id) => ({ id })),
          // Names this turn, so a draft made in it is made once even if the request is repeated.
          turnId: newTurnId(),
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
          if (setup) {
            const id = nextId.current++;
            const item: ChatItem = res.ok && data && typeof data === "object" && "answer" in data && typeof data.answer === "string"
              ? {id,kind:"assistant",text:data.answer,panels:[],confirms:[]}
              : {id,kind:"error",text:"Check your staff sign-in and try again."};
            update(current => [...current, item]);
            return;
          }
          if (shift) {
            const result = readShopReply(res.ok, res.status, data);
            const id = nextId.current++;
            const item: ChatItem = result.kind === "answer"
              ? { id, kind: "assistant", text: "Here’s what I checked for this shift.", panels: [{ tool: shift, answer: result.answer }], confirms: [] }
              : { id, kind: "error", text: result.kind === "error" ? result.message : "Couldn’t load the shift check." };
            update((current) => [...current, item]);
            return;
          }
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
                  confirms: confirmsFor(reply),
                  report: reply.report,
                  proposal: reply.proposal,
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
            ? { ...item, confirms: item.confirms.map((c) => (c.tool === tool && c.customer === next.customer && JSON.stringify(c.period ?? null) === JSON.stringify(next.period ?? null) ? next : c)) }
            : item,
        ),
      );
    },
    [update],
  );

  const confirm = useCallback(
    (itemId: number, tool: string, customer?: number, period?: Record<string, string>) => {
      if (customer !== undefined) {
        // One customer's card. The id comes from this conversation's own list; the route checks it against the store.
        const failed = (message = "Couldn't open that just now."): ChatConfirm => ({ tool, customer, period, state: "failed", message });
        const ref = refsRef.current.find((r) => r.n === customer);
        if (!ref) return setConfirm(itemId, tool, failed("Pick the customer again."));
        setConfirm(itemId, tool, { tool, customer, period, state: "loading" });
        adminFetch("/api/admin/shop-assistant/customer", { method: "POST", body: JSON.stringify({ ...(period ?? {}), tool, customerId: ref.id }) })
          .then(async (res) => {
            const reply = readCustomerCardReply(res.ok, await res.json().catch(() => null), tool);
            setConfirm(itemId, tool, reply.kind === "answer" ? { tool, customer, period, state: "shown", answer: reply.answer } : failed(reply.message));
          })
          .catch(() => setConfirm(itemId, tool, failed()));
        return;
      }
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

  const setProposal = useCallback(
    (itemId: number, change: (card: ChatProposal) => ChatProposal) => {
      update((current) =>
        current.map((item) => (item.id === itemId && item.kind === "assistant" && item.proposal ? { ...item, proposal: change(item.proposal) } : item)),
      );
    },
    [update],
  );

  /** The owner edits the draft. Earlier problems are cleared; the server checks again on approve. */
  const editProposal = useCallback(
    (itemId: number, text: string, topic?: string, event?: ChatEventDraft) =>
      setProposal(itemId, (card) => (card.status === "pending" ? { ...card, text, topic: topic ?? card.topic, event: event ?? card.event, problems: [], message: undefined } : card)),
    [setProposal],
  );

  /**
   * Approve (with the owner's PIN) or decline a drafted post. The PIN goes
   * straight into the request and is kept nowhere. The text sent is the text
   * on the card, and the server posts exactly that or nothing.
   */
  const decideProposal = useCallback(
    (itemId: number, action: "approve" | "decline", pin?: string) => {
      const item = itemsRef.current.find((entry) => entry.id === itemId);
      const card = item?.kind === "assistant" ? item.proposal : undefined;
      if (!card || card.status !== "pending") return;
      setProposal(itemId, (current) => ({ ...current, status: "sending", message: undefined }));
      adminFetch(`/api/admin/shop-assistant/proposals/${card.id}`, {
        method: "POST",
        body: JSON.stringify(
          action === "approve"
            ? { action, text: card.text, pin, topic: card.kind === "store_note" ? card.topic : undefined, event: card.kind === "calendar_event" ? card.event : undefined }
            : { action },
        ),
      })
        .then(async (res) => {
          const data: unknown = await res.json().catch(() => null);
          if (res.ok && action === "approve" && card.kind === "calendar_event") {
            window.dispatchEvent(new Event("store-calendar-changed"));
          }
          setProposal(itemId, (current) => applyProposalReply({ ...current, status: "pending" }, res.ok, data));
        })
        .catch(() =>
          // No answer at all: it may have gone out. Never offer to send it again from here.
          setProposal(itemId, (current) => ({
            ...current,
            status: action === "approve" ? "unknown" : "pending",
            message:
              action !== "approve"
                ? "Couldn't reach the assistant. Try again in a moment."
                : current.kind === "store_note"
                  ? "Lost the connection while saving, so it may or may not have been saved. Check the list in Settings."
                  : current.kind === "calendar_event"
                    ? "Lost the connection while adding it, so it may or may not be on the calendar. Check the Events tab. It will not be added again from this card."
                    : current.kind === "event_flyers"
                      ? "Lost the connection while the flyers were being made, so some may have been made and some not. Check the Events tab. This card will not run again."
                  : "Lost the connection while posting, so it may or may not have gone out. Check the channel. It will not be sent again from this card.",
          })),
        );
    },
    [setProposal],
  );

  const relock = useCallback(() => update(relockItems), [update]);

  const reset = useCallback(() => {
    forgetStoredReport();
    request.current?.abort();
    request.current = null;
    setBusy(false);
    refsRef.current = [];
    setRefs([]);
    try {
      sessionStorage.removeItem(chatStoreKey(staffId));
    } catch {
      /* already gone */
    }
    update(() => []);
  }, [staffId, update]);

  return { enabled, items, busy, send, stop, refs, confirm, editProposal, decideProposal, relock, reset };
}
