"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SHIFT_QUESTIONS, shiftQuestion } from "@/lib/shop-assistant/shift-questions";
import { ShopAnswerPanel } from "@/components/admin/ShopAnswerPanel";
import { ShopProposalCard } from "@/components/admin/ShopProposalCard";
import type { ShopChat } from "@/components/admin/useShopChat";
import {
  CHAT_MESSAGE_MAX_CHARS,
  REPORT_PAGE_PATH,
  confirmLabel,
  showCustomerNames,
  type ShopReportView,
} from "@/lib/shop-assistant/chat-client";
import { useAdmin } from "@/context/AdminContext";
import { storeReport } from "@/lib/shop-assistant/report-storage";
import { ASSISTANT_MAX_PICKED, onAssistantOpenRequest, resolveAskedPick } from "@/lib/shop-assistant/open-request";

const STARTERS = [SHIFT_QUESTIONS.shift_brief.question, SHIFT_QUESTIONS.shift_restock.question, "How are we doing today?", "What needs to move?", "Which shelves are slowest?"];
const PANEL_FRAME = "mt-2 rounded-lg border border-slate-200 px-3 py-3";
const MAX_PICKED = ASSISTANT_MAX_PICKED;

/** A customer as the admin's own list holds them. Names stay in the browser. */
export type DrawerCustomer = { id: string; firstName: string; lastName: string; email: string };

function fullName(customer: DrawerCustomer): string {
  return `${customer.firstName} ${customer.lastName}`.trim() || customer.email;
}

/**
 * The conversation with the store assistant, in a panel on the right. It only
 * shows what `useShopChat` holds; replies are rendered as text.
 */
export function ShopAgentDrawer({
  open,
  chat,
  customers,
  customersLoaded = true,
  onAsked,
  onClose,
}: {
  open: boolean;
  chat: ShopChat;
  /** The admin's customer list, for picking a customer and for showing names. */
  customers: DrawerCustomer[];
  /** False while that list is still loading, so a customer asked for from another page waits for it. */
  customersLoaded?: boolean;
  /** Another page asked for the assistant about a customer: the owner of `open` should open the drawer. */
  onAsked?: () => void;
  onClose: () => void;
}) {
  /** The customers the person picked in the drawer. `picked` below adds one asked for from another page. */
  const [chosen, setPicked] = useState<string[]>([]);
  /** A customer another page asked about (the Customers report's button), until sent, removed or replaced. */
  const [asked, setAsked] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [find, setFind] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const onAskedRef = useRef(onAsked);
  const askedIdRef = useRef<string | null>(null);
  useEffect(
    () =>
      onAssistantOpenRequest((request) => {
        // An earlier asked-for customer who was picked stays picked when a second one is asked for.
        const earlier = askedIdRef.current;
        if (earlier && earlier !== request.customerId) setPicked((current) => (current.includes(earlier) ? current : [...current, earlier]));
        setAsked(request.customerId);
        setPicking(false);
        setFind("");
        onAskedRef.current?.();
        // Already open: put the cursor in the box. (Opening does this itself.)
        inputRef.current?.focus();
      }),
    [],
  );
  const byId = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  // Only a customer in this store's own list is ever picked: an id from anywhere else picks nobody.
  const askedPick = resolveAskedPick({ asked, listLoaded: customersLoaded, knownIds: byId, picked: chosen, max: MAX_PICKED });
  const askedId = askedPick.state === "picked" ? askedPick.id : null;
  const picked = askedId ? [...chosen, askedId] : chosen;
  useEffect(() => {
    onAskedRef.current = onAsked;
    askedIdRef.current = askedId;
  }, [onAsked, askedId]);
  const nameOf = (id: string) => {
    const customer = byId.get(id);
    return customer ? fullName(customer) : undefined;
  };
  /** The name behind a token number, from this conversation's own list. */
  const customerName = (n: number) => {
    const ref = chat.refs.find((r) => r.n === n);
    return ref ? nameOf(ref.id) : undefined;
  };
  const findWords = find.trim().toLowerCase();
  const matches =
    findWords.length < 2
      ? []
      : customers.filter((c) => !picked.includes(c.id) && `${fullName(c)} ${c.email}`.toLowerCase().includes(findWords)).slice(0, 6);

  /**
   * The words the person typed for a name that fit several customers, in the
   * message this reply answers. The model wrote "[a customer]" in its place.
   */
  function typedBefore(itemId: number): string | undefined {
    const at = chat.items.findIndex((item) => item.id === itemId);
    for (let i = at - 1; i >= 0; i -= 1) {
      const item = chat.items[i]!;
      if (item.kind === "user") return item.ambiguous.length === 1 ? item.ambiguous[0]!.text : undefined;
    }
    return undefined;
  }

  function pick(id: string) {
    if (picked.includes(id) || picked.length >= MAX_PICKED) return;
    setPicked((current) => (current.includes(id) ? current : [...current, id]));
    setPicking(false);
    setFind("");
    inputRef.current?.focus();
  }
  const { staff } = useAdmin();
  const [draft, setDraft] = useState("");
  const [reportTrouble, setReportTrouble] = useState<number | null>(null);

  function openReport(itemId: number, report: ShopReportView) {
    // The new tab starts with a copy of this tab's session storage, so the
    // report is there when the page loads. It must not be opened "noopener".
    if (storeReport(report, staff?.staffId ?? null) && window.open(REPORT_PAGE_PATH, "_blank")) {
      setReportTrouble(null);
    } else {
      setReportTrouble(itemId);
    }
  }
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ block: "end" });
  }, [open, chat.items, chat.busy]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const pending = chat.items.find((item) => item.kind === "assistant" && item.pending);
  const pendingStatus = pending?.kind === "assistant" ? pending.status : undefined;

  function submit(text: string) {
    if (!text.trim() || chat.busy) return;
    chat.send(text, picked);
    setDraft("");
    setPicked([]);
    setAsked(null);
  }

  return (
    <aside
      role="dialog"
      aria-label="Store assistant"
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-slate-200 bg-white text-slate-900 shadow-lg"
    >
      <header className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Store assistant</h2>
        <div className="flex items-center gap-3 text-xs">
          {chat.items.length > 0 ? (
            <button
              type="button"
              className="font-medium text-indigo-600 hover:underline"
              onClick={() => {
                setPicked([]);
                setAsked(null);
                chat.reset();
              }}
            >
              New conversation
            </button>
          ) : null}
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 font-medium text-slate-700 hover:bg-slate-50"
            aria-label="Hide the assistant. The conversation is kept."
            title="Hide (Esc). The conversation is kept."
            onClick={onClose}
          >
            Hide
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-3" aria-live="polite">
        {chat.items.length === 0 ? (
          <div className="text-sm text-slate-600">
            <p>
              Ask about sales, stock, shelves, what to pay for a card, or what needs to move. Follow-up
              questions work.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              A calendar event it drafts shows up as a card in this chat. Type your PIN on the card and press Approve and add. The conversation stays when you change pages.
            </p>
            <div className="mt-3 flex flex-col items-start gap-2">
              {STARTERS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-left text-sm text-slate-800 hover:bg-slate-200/60"
                  onClick={() => shiftQuestion(starter) ? chat.send(starter) : submit(starter)}
                >
                  {starter}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {chat.items.map((item) =>
          item.kind === "user" ? (
            <div key={item.id} className="mt-3 flex flex-col items-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-slate-200 px-3 py-2 text-sm text-slate-900">
                {item.text}
              </p>
              {item.picked.length > 0 ? (
                <p className="mt-1 text-xs text-slate-500">
                  About {item.picked.map((id) => nameOf(id) ?? "a customer").join(", ")}
                </p>
              ) : null}
              {item.ambiguous.map((name) => (
                <div key={name.text} className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2">
                  <p className="text-xs text-slate-600">
                    More than one customer is called {name.text}. Which one? Pick, then ask again.
                  </p>
                  <div className="mt-1 flex flex-col items-start gap-1">
                    {name.ids.map((id) => {
                      const customer = byId.get(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          className="rounded-lg border border-slate-200 px-3 py-1 text-left text-sm text-slate-800 hover:bg-slate-200/60"
                          onClick={() => pick(id)}
                        >
                          {customer ? `${fullName(customer)} · ${customer.email}` : "Customer"}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : item.kind === "error" ? (
            <p key={item.id} className="mt-3 text-sm text-slate-600">
              {item.text}
            </p>
          ) : item.pending ? null : (
            <div key={item.id} className="mt-3">
              {/* Names are put back here, from the admin's own list. The model wrote only tokens. */}
              <p className="whitespace-pre-wrap text-sm text-slate-800">
                {showCustomerNames(item.text, chat.refs, nameOf, typedBefore(item.id))}
              </p>
              {item.caution ? (
                <p className="mt-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700">
                  {item.caution}
                </p>
              ) : null}
              {item.proposal ? (
                <ShopProposalCard
                  proposal={item.proposal}
                  onEdit={(text, topic, event) => chat.editProposal(item.id, text, topic, event)}
                  onDecide={(action, pin) => chat.decideProposal(item.id, action, pin)}
                />
              ) : null}
              {item.report ? (
                <div className={PANEL_FRAME}>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">Report</div>
                  <div className="text-sm font-semibold text-slate-900">{item.report.title}</div>
                  <p className="mt-1 text-sm text-slate-800">{item.report.summary}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {item.report.sections.map((section) => section.heading).join(" · ")}
                  </p>
                  <button
                    type="button"
                    className="mt-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                    onClick={() => openReport(item.id, item.report!)}
                  >
                    Open report
                  </button>
                  {reportTrouble === item.id ? (
                    <p className="mt-2 text-xs text-slate-600">
                      Couldn&apos;t open the report. Allow pop-ups for this site and try again.
                    </p>
                  ) : null}
                </div>
              ) : null}
              {item.panels.map((panel, index) => (
                <div key={index}>
                <ShopAnswerPanel answer={panel.customer === undefined ? panel.answer : { ...panel.answer, title: confirmLabel(panel.tool, customerName(panel.customer)) }} onNavigate={onClose} className={PANEL_FRAME} />
                {panel.tool.startsWith("shift_") && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {Object.entries(SHIFT_QUESTIONS).filter(([key]) => panel.tool !== key).map(([key, value]) => (
                      <button key={key} type="button" disabled={chat.busy} onClick={() => chat.send(value.question)}
                        className="rounded-lg border border-indigo-200 px-2 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">
                        {value.label}
                      </button>
                    ))}
                  </div>
                )}
                </div>
              ))}
              {item.confirms.map((confirm) =>
                confirm.state === "shown" && confirm.answer ? (
                  <ShopAnswerPanel key={`${confirm.tool}:${confirm.customer ?? ""}:${confirm.period ? JSON.stringify(confirm.period) : ""}`} answer={confirm.customer === undefined ? confirm.answer : { ...confirm.answer, title: confirmLabel(confirm.tool, customerName(confirm.customer)) }} onNavigate={onClose} className={PANEL_FRAME} />
                ) : (
                  <div key={`${confirm.tool}:${confirm.customer ?? ""}:${confirm.period ? JSON.stringify(confirm.period) : ""}`} className={PANEL_FRAME}>
                    <div className="text-sm font-semibold text-slate-900">{confirmLabel(confirm.tool, confirm.customer === undefined ? undefined : customerName(confirm.customer))}</div>
                    <p className="mt-1 text-xs text-slate-600">
                      {confirm.state === "failed"
                        ? (confirm.message ?? "Couldn't open that just now.")
                        : confirm.customer === undefined
                          ? "This shows customer names and balances. The assistant does not see them."
                          : "This shows one customer's records. The assistant does not see them."}
                    </p>
                    <button
                      type="button"
                      disabled={confirm.state === "loading"}
                      className="mt-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                      onClick={() => chat.confirm(item.id, confirm.tool, confirm.customer, confirm.period)}
                    >
                      {confirm.state === "loading" ? "Opening…" : confirm.customer === undefined ? "Show the list" : "Show"}
                    </button>
                  </div>
                ),
              )}
            </div>
          ),
        )}
        {chat.busy ? (
          <p className="mt-3 text-xs text-slate-500" role="status" aria-live="polite">
            {pendingStatus ?? "Looking that up…"}
          </p>
        ) : null}
        <div ref={endRef} />
      </div>

      <form
        className="border-t border-slate-200 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit(draft);
        }}
      >
        {askedPick.state === "unknown" || askedPick.state === "full" || askedPick.state === "waiting" ? (
          <p className="mb-2 flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700" role="status">
            <span>
              {askedPick.state === "waiting"
                ? "Finding that customer…"
                : askedPick.state === "unknown"
                  ? "That customer isn't in this store's list, so nobody was picked."
                  : `You already have ${MAX_PICKED} customers picked. Remove one to add ${nameOf(askedPick.id) ?? "this customer"}.`}
            </span>
            {askedPick.state === "waiting" ? null : (
              <button type="button" className="shrink-0 font-medium text-slate-500 hover:text-slate-900" aria-label="Dismiss" onClick={() => setAsked(null)}>
                ×
              </button>
            )}
          </p>
        ) : null}
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          {picked.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-slate-800">
              {nameOf(id) ?? "Customer"}
              <button
                type="button"
                aria-label={`Remove ${nameOf(id) ?? "customer"}`}
                className="font-medium text-slate-500 hover:text-slate-900"
                onClick={() => {
                  setPicked((current) => current.filter((x) => x !== id));
                  if (id === asked) setAsked(null);
                }}
              >
                ×
              </button>
            </span>
          ))}
          {picked.length < MAX_PICKED ? (
            <button
              type="button"
              className="font-medium text-indigo-600 hover:underline"
              onClick={() => setPicking((value) => !value)}
            >
              {picking ? "Cancel" : "About a customer…"}
            </button>
          ) : null}
        </div>
        {picking ? (
          <div className="mb-2">
            <label htmlFor="shop-agent-customer" className="sr-only">
              Find a customer
            </label>
            <input
              id="shop-agent-customer"
              value={find}
              autoFocus
              placeholder="Type a name or email"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-600 focus:outline-none"
              onChange={(event) => setFind(event.target.value)}
            />
            {matches.map((customer) => (
              <button
                key={customer.id}
                type="button"
                className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-1.5 text-left text-sm text-slate-800 hover:bg-slate-200/60"
                onClick={() => pick(customer.id)}
              >
                {fullName(customer)} <span className="text-xs text-slate-500">{customer.email}</span>
              </button>
            ))}
            {find.trim().length >= 2 && matches.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">No customer matches.</p>
            ) : null}
            <p className="mt-1 text-xs text-slate-500">The assistant is told a customer was picked, never the name.</p>
          </div>
        ) : null}
        <label htmlFor="shop-agent-input" className="sr-only">
          Message the store assistant
        </label>
        <div className="flex items-end gap-2">
          <textarea
            id="shop-agent-input"
            ref={inputRef}
            value={draft}
            rows={2}
            maxLength={CHAT_MESSAGE_MAX_CHARS}
            placeholder="Ask a question…"
            className="min-h-[2.75rem] flex-1 resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-indigo-600 focus:outline-none"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit(draft);
              }
            }}
          />
          {chat.busy ? (
            <button
              type="button"
              onClick={chat.stop}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!draft.trim()}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              Send
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
