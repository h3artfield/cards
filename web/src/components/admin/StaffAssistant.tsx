"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { isSetupQuestion } from "@/lib/staff-assistant/setup-guide";
import { useRouter } from "next/navigation";
import { useAdmin } from "@/context/AdminContext";
import { adminFetch } from "@/lib/api-client";
import { ShopAgentDrawer } from "@/components/admin/ShopAgentDrawer";
import { ShopAnswerPanel } from "@/components/admin/ShopAnswerPanel";
import { SHIFT_QUESTIONS, shiftQuestion } from "@/lib/shop-assistant/shift-questions";
import { useShopChat } from "@/components/admin/useShopChat";
import {
  isShopQuestion,
  readShopReply,
  type ShopAnswerView,
} from "@/lib/shop-assistant/detect";
import {
  isStaffQuestion,
  matchStaffDestinations,
} from "@/lib/staff-assistant/destinations";

type CustomerHit = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
};

type AnswerHit = {
  title: string | null;
  answer: string;
  covered: boolean;
};

type Row =
  | { key: string; kind: "page"; label: string; hint: string; href: string }
  | { key: string; kind: "customer"; label: string; hint: string; href: string }
  | { key: string; kind: "answer"; label: string; hint: string }
  | { key: string; kind: "confirm"; label: string; hint: string; tool: string }
  | { key: string; kind: "chat"; label: string; hint: string };

/** What the store's own numbers have to say about the typed question. */
type ShopState =
  | { status: "idle" }
  | { status: "asking" }
  | { status: "confirm"; tool: string }
  | { status: "answer"; tool: string; answer: ShopAnswerView; confirmed: boolean }
  | { status: "error"; message: string };

const SHOP_DEBOUNCE_MS = 600;

/** What a confirm row is called, by tool. */
const CONFIRM_LABELS: Record<string, string> = {
  store_credit: "Store credit",
};

function customerScore(customer: CustomerHit, query: string): number {
  const name = `${customer.firstName} ${customer.lastName}`.toLowerCase();
  const email = customer.email.toLowerCase();
  const phone = (customer.phone ?? "").replace(/\D/g, "");
  const digits = query.replace(/\D/g, "");
  if (name === query) return 100;
  if (name.startsWith(query)) return 90;
  const parts = query.split(/\s+/).filter(Boolean);
  if (parts.length > 1 && parts.every((part) => name.includes(part))) return 85;
  if (name.includes(query)) return 70;
  if (email.startsWith(query)) return 60;
  if (digits.length >= 4 && phone.includes(digits)) return 50;
  return 0;
}

/**
 * The search box and the assistant. Everything it holds (the typed text, any
 * answer, the whole conversation) belongs to the person signed in, so it is
 * rebuilt from nothing whenever that person changes.
 */
export function StaffAssistant() {
  const { staff, activeStore, session } = useAdmin();
  // A platform operator can change shops without changing identity.
  const staffId = JSON.stringify([activeStore?.id, session?.userId, staff?.staffId]);
  return <StaffAssistantFor key={staffId} staffId={staffId} />;
}

function StaffAssistantFor({ staffId }: { staffId: string }) {
  const { staff, isOwner } = useAdmin();
  const router = useRouter();
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, changeQuery] = useState("");
  const shift = shiftQuestion(query);
  const [open, setOpen] = useState(false);
  const [customers, setCustomers] = useState<CustomerHit[] | null>(null);
  const [active, setActive] = useState(0);
  const [answer, setAnswer] = useState<AnswerHit | null>(null);
  const [asking, setAsking] = useState(false);
  const [shop, setShop] = useState<ShopState>({ status: "idle" });
  /** The question the shop assistant was last asked, so reopening the box does not ask again. */
  const shopAskedFor = useRef<string | null>(null);
  const shopRequest = useRef<AbortController | null>(null);
  const chat = useShopChat(staffId);
  const [chatOpen, setChatOpen] = useState(() => {
    try {
      return typeof window !== "undefined" && sessionStorage.getItem(`shop-assistant-open:${staffId}`) === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(`shop-assistant-open:${staffId}`, chatOpen ? "1" : "0");
    } catch {
      /* keep the open panel even if it cannot be remembered */
    }
  }, [chatOpen, staffId]);

  /** Closes the box. Customer data goes back behind its confirmation. */
  const close = useCallback(() => {
    setOpen(false);
    setShop((current) =>
      current.status === "answer" && current.confirmed
        ? { status: "confirm", tool: current.tool }
        : current,
    );
  }, []);

  useEffect(() => {
    // The assistant needs the list too: it shows customers' names in place of
    // the tokens the model writes, and lets the person pick one.
    if ((!chatOpen && (!open || shift)) || customers) return;
    let cancelled = false;
    adminFetch("/api/admin/customers?include=shopify")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not load customers");
        if (!cancelled) setCustomers((data.customers ?? []) as CustomerHit[]);
      })
      .catch(() => {
        if (!cancelled) setCustomers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, chatOpen, customers, shift]);

  useEffect(() => {
    function onPointer(event: MouseEvent) {
      if (!boxRef.current?.contains(event.target as Node)) close();
    }
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [close]);

  const pages = useMemo(() => matchStaffDestinations(query), [query]);
  const people = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2 || !customers) return [];
    return customers
      .map((customer) => ({ customer, score: customerScore(customer, q) }))
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((row) => row.customer);
  }, [customers, query]);

  const setup = isSetupQuestion(query);
  const question = setup || (!shift && isStaffQuestion(query));
  const shopQuestion = !setup && (Boolean(shift) || isShopQuestion(query));
  const rows = useMemo<Row[]>(() => {
    const next: Row[] = [];
    if (shop.status === "confirm") {
      next.push({
        key: "shop-confirm",
        kind: "confirm",
        label: CONFIRM_LABELS[shop.tool] ?? "Customer details",
        hint: "This shows customer balances. Press Enter to show.",
        tool: shop.tool,
      });
    }
    if (shop.status === "answer" && shop.answer.href) {
      next.push({
        key: "shop-link",
        kind: "page",
        label: shop.answer.hrefLabel ?? "Open",
        hint: shop.answer.title,
        href: shop.answer.href,
      });
    }
    for (const page of pages) {
      next.push({
        key: `page:${page.id}`,
        kind: "page",
        label: page.label,
        hint: page.hint,
        href: page.href,
      });
    }
    for (const person of people) {
      const name = `${person.firstName} ${person.lastName}`.trim();
      next.push({
        key: `customer:${person.id}`,
        kind: "customer",
        label: name || person.email,
        hint: person.email,
        href: `/admin/reports?section=customers&customer=${encodeURIComponent(person.id)}`,
      });
    }
    // When the store's own data answered, "the handbook does not cover that" is noise.
    const storeAnswered = shop.status === "answer" || shop.status === "confirm";
    if (question && !(storeAnswered && !asking && answer && !answer.covered)) {
      next.push({
        key: "answer",
        kind: "answer",
        label: answer?.covered ? answer.title ?? "From the handbook" : "Ask the handbook",
        hint: asking
          ? "Looking that up…"
          : answer?.answer ?? "Press enter for the steps",
      });
    }
    // The conversation. For a typed request (three words or more, or a
    // question) it goes first, so Enter sends it to the assistant: a sentence
    // is something to answer, not a page to jump to. A pending confirmation
    // stays above it, because that Enter was already asked for. For an empty
    // box or a one-word jump it stays last and never displaces a page.
    const wordy = query.trim().split(/\s+/).length >= 3;
    const request = wordy || question || shopQuestion;
    if (!setup && !shift && chat.enabled && (!query.trim() || request)) {
      const row: Row = {
        key: "chat",
        kind: "chat",
        label: "Ask the assistant",
        hint: query.trim()
          ? "Press Enter to ask. Follow-up questions work."
          : "Sales, stock, shelves, buy prices. Follow-up questions work.",
      };
      if (request) next.splice(next[0]?.kind === "confirm" ? 1 : 0, 0, row);
      else next.push(row);
    }
    return next;
  }, [pages, people, question, shopQuestion, answer, asking, shop, chat.enabled, query, shift, setup]);

  function setQuery(next: string) {
    if (next === query) return;
    changeQuery(next);
    setActive(0);
    setAsking(false);
    setAnswer(null);
    // A new question starts clean: no earlier answer carries over.
    shopRequest.current?.abort();
    shopAskedFor.current = null;
    setShop({ status: "idle" });
  }

  const askShop = useCallback((text: string, confirmTool?: string) => {
    shopRequest.current?.abort();
    const controller = new AbortController();
    shopRequest.current = controller;
    setShop({ status: "asking" });
    adminFetch("/api/admin/shop-assistant", {
      method: "POST",
      body: JSON.stringify(
        confirmTool ? { query: text, confirm: true, tool: confirmTool } : { query: text },
      ),
      signal: controller.signal,
    })
      .then(async (res) => {
        const data: unknown = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        const reply = readShopReply(res.ok, res.status, data);
        if (reply.kind === "answer") {
          setShop({
            status: "answer",
            tool: reply.tool,
            answer: reply.answer,
            confirmed: Boolean(confirmTool),
          });
        } else if (reply.kind === "confirm") {
          setShop({ status: "confirm", tool: reply.tool });
        } else if (reply.kind === "error") {
          setShop({ status: "error", message: reply.message });
        } else {
          setShop({ status: "idle" });
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setShop({ status: "error", message: "Could not reach the store. Try again." });
      });
  }, []);

  useEffect(() => {
    if (!open || !shopQuestion) return;
    const text = query.trim();
    if (shopAskedFor.current === text) return;
    const timer = window.setTimeout(() => {
      shopAskedFor.current = text;
      askShop(text);
    }, SHOP_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [open, shopQuestion, query, askShop]);

  useEffect(() => () => shopRequest.current?.abort(), []);

  useEffect(() => {
    if (!open || !question) return;
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(() => {
      setAsking(true);
      adminFetch("/api/admin/assistant", {
        method: "POST",
        body: JSON.stringify({ query: query.trim() }),
        signal: controller.signal,
      })
        .then(async (res) => {
          const data = await res.json();
          if (!active) return;
          if (!res.ok) throw new Error(data.error ?? "Could not answer");
          setAnswer({
            title: data.title ?? null,
            answer: data.answer ?? "This handbook does not cover that.",
            covered: Boolean(data.covered),
          });
        })
        .catch((err: unknown) => {
          if (!active) return;
          if (err instanceof DOMException && err.name === "AbortError") return;
          setAnswer({
            title: null,
            answer: "This handbook does not cover that.",
            covered: false,
          });
        })
        .finally(() => {
          if (active) setAsking(false);
        });
    }, 450);
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, question, query]);

  function showShift(text: string) {
    setOpen(true);
    inputRef.current?.focus();
    if (text === query) {
      shopAskedFor.current = text;
      askShop(text);
    } else {
      setQuery(text);
    }
  }

  function go(row: Row) {
    if (row.kind === "answer") return;
    if (row.kind === "confirm") {
      askShop(query.trim(), row.tool);
      return;
    }
    if (row.kind === "chat") {
      const text = query.trim();
      close();
      setQuery("");
      setChatOpen(true);
      if (text) chat.send(text);
      return;
    }
    setOpen(false);
    setQuery("");
    router.push(row.href);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + 1, Math.max(rows.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Escape") {
      close();
    } else if (event.key === "Enter") {
      event.preventDefault();
      const row = rows[active];
      if (row) go(row);
    }
  }

  return (
    <div ref={boxRef} className="relative mx-auto max-w-7xl px-4 pb-3">
      <label htmlFor={listId} className="sr-only">
        Search customers, pages, or ask a question about the store
      </label>
      <div className="flex items-center gap-2">
      <input
        id={listId}
        ref={inputRef}
        value={query}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${listId}-list`}
        aria-autocomplete="list"
        placeholder="Search a customer, a page, or ask a question…"
        className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-[var(--ink-750)] px-3 py-2 text-sm text-[var(--text-hi)] placeholder:text-[var(--text-lo)] focus:border-[var(--accent)] focus:outline-none"
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {staff || isOwner ? (
        <button type="button"
          className="rounded-lg border border-[var(--line)] px-3 py-2 text-sm font-medium text-[var(--text-hi)] hover:border-[var(--accent)]"
          title="Check buybacks, shelf moves and slow stock without using a model"
          onClick={() => showShift(SHIFT_QUESTIONS.shift_brief.question)}>
          Shift briefing
        </button>
      ) : null}
      </div>
      {open && (rows.length > 0 || shop.status !== "idle") ? (
        <div className="absolute z-30 mt-1 max-h-[70vh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border border-slate-200 bg-white text-slate-900 shadow-lg">
          {shop.status === "answer" ? (
            <ShopAnswerPanel
              answer={shop.answer}
              onNavigate={() => {
                close();
                setQuery("");
              }}
            />
          ) : shop.status === "asking" ? (
            <p className="border-b border-slate-200 px-3 py-2 text-xs text-slate-600" aria-live="polite">
              Checking your store…
            </p>
          ) : shop.status === "error" ? (
            <p className="border-b border-slate-200 px-3 py-2 text-xs text-slate-600" aria-live="polite">
              {shop.message}
            </p>
          ) : null}
          {shift && shop.status === "answer" ? (
            <div className="flex flex-wrap gap-2 border-b border-slate-200 p-2">
              {Object.entries(SHIFT_QUESTIONS).filter(([key]) => key !== shift).map(([key, value]) => (
                <button key={key} type="button" onClick={() => showShift(value.question)}
                  className="rounded-lg border border-indigo-200 px-2 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50">
                  {value.label}
                </button>
              ))}
            </div>
          ) : null}
          {rows.length > 0 ? (
            <ul id={`${listId}-list`} role="listbox" className="py-1">
              {rows.map((row, index) => (
                // The option is the row itself. A button inside an option is a control inside a control,
                // which screen readers handle badly; rows are reached with the arrow keys from the input.
                <li
                  key={row.key}
                  role="option"
                  aria-selected={index === active}
                  className={`flex w-full cursor-pointer flex-col items-start px-3 py-2 text-left ${
                    index === active ? "bg-slate-200" : "hover:bg-slate-200/60"
                  }`}
                  onMouseEnter={() => setActive(index)}
                  // Keeps focus in the input, so the list does not close before the click lands.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => go(row)}
                >
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                      {row.kind === "customer"
                        ? "Customer"
                        : row.kind === "page"
                          ? "Go to"
                          : row.kind === "confirm"
                            ? "Your store"
                            : row.kind === "chat"
                              ? "Assistant"
                              : "Handbook"}
                    </span>
                    <span className="text-sm font-medium">{row.label}</span>
                    <span className="whitespace-pre-wrap text-xs text-slate-600">
                      {row.hint}
                    </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {chat.enabled && !chatOpen ? (
        // Always within reach: the assistant's panel is on the right, and this opens it from any admin page.
        // The conversation is kept while the panel is hidden, so the dot says there is one to come back to.
        <button
          type="button"
          aria-label={chat.items.length > 0 ? "Open the store assistant (conversation in progress)" : "Open the store assistant"}
          title="Store assistant"
          className="fixed bottom-4 right-4 z-30 flex h-12 items-center gap-2 rounded-full border border-indigo-700 bg-indigo-600 pl-3 pr-4 text-sm font-medium text-white shadow-lg hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 print:hidden"
          onClick={() => {
            close();
            setChatOpen(true);
          }}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4h0A2.5 2.5 0 0 1 4 13.5z" />
            <path d="M8.5 8h7M8.5 11.5h4.5" />
          </svg>
          <span>Assistant</span>
          {chat.items.length > 0 ? <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-300" /> : null}
        </button>
      ) : null}
      {chat.enabled ? (
        <ShopAgentDrawer
          open={chatOpen}
          chat={chat}
          customers={customers ?? []}
          customersLoaded={customers !== null}
          onAsked={() => {
            // Another page (the Customers report) asked about a customer: open the conversation.
            close();
            setChatOpen(true);
          }}
          onClose={() => {
            setChatOpen(false);
            chat.relock();
            // Focus goes back to where the person opened it from, not to the top of the page.
            inputRef.current?.focus();
          }}
        />
      ) : null}
    </div>
  );
}
