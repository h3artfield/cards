import { readShopAnswer, type ShopAnswerView } from "./detect";

/**
 * Browser-side helpers for the chat drawer. Nothing here may import server
 * code; the admin bundles this file.
 */

export const CHAT_MESSAGE_MAX_CHARS = 600;
export const CHAT_HISTORY_TURNS = 10;
/** The server cuts each history turn to this many characters. */
export const CHAT_HISTORY_TURN_MAX_CHARS = 1200;
/** The question route wants a full question; a confirmation names its tool, so this text is never routed. */
export const CONFIRM_QUERY = "show the list I asked for";

/** `customer` is set on a table about one picked customer: the token number, which the browser turns into the name. */
export type ChatPanel = { tool: string; answer: ShopAnswerView; customer?: number };

/** A report as the browser holds it: the same shape the server sends, re-validated. */
export type ShopReportView = {
  kind: string;
  title: string;
  period?: { from: string; to: string };
  summary: string;
  sections: Array<{ heading: string; answer: ShopAnswerView; comment?: string }>;
  cautions: string[];
  asOf: string;
};

/** The one place a report waits for the report page. A report never holds customer data. */
export const REPORT_STORAGE_KEY = "shop-assistant:report";
export const REPORT_PAGE_PATH = "/admin/reports/assistant";
export const REPORT_GONE_MESSAGE = "This report is no longer available. Ask the assistant again.";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Reads a report from untrusted JSON (the chat response, or storage). Null when it is not one. */
export function readShopReport(raw: unknown): ShopReportView | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!isText(r.kind) || !isText(r.title) || !isText(r.summary) || !isText(r.asOf) || !Array.isArray(r.sections)) {
    return null;
  }
  const sections: ShopReportView["sections"] = [];
  for (const rawSection of r.sections) {
    const section = rawSection as { heading?: unknown; answer?: unknown; comment?: unknown } | null;
    const answer = readShopAnswer(section?.answer);
    if (!section || !isText(section.heading) || !answer) return null;
    sections.push({
      heading: section.heading,
      answer,
      comment: isText(section.comment) && section.comment.trim() ? section.comment : undefined,
    });
  }
  if (!sections.length) return null;
  const p = r.period as { from?: unknown; to?: unknown } | undefined;
  const period = p && isText(p.from) && isText(p.to) && DAY.test(p.from) && DAY.test(p.to) ? { from: p.from, to: p.to } : undefined;
  return {
    kind: r.kind,
    title: r.title,
    period,
    summary: r.summary,
    sections,
    cautions: (Array.isArray(r.cautions) ? r.cautions : []).filter(isText),
    asOf: r.asOf,
  };
}

/** What sits under the storage key: the report and who asked for it. */
export function wrapReportForStorage(report: ShopReportView, staffId: string | null): string {
  return JSON.stringify({ forStaff: staffId, report });
}

/**
 * The report from stored text, for the person now signed in. Null when there
 * is none, it is not readable, or it was made for somebody else.
 */
export function parseStoredReport(stored: string | null, staffId: string | null): ShopReportView | null {
  if (!stored) return null;
  try {
    const wrapped = JSON.parse(stored) as { forStaff?: unknown; report?: unknown } | null;
    if (!wrapped || typeof wrapped !== "object" || (wrapped.forStaff ?? null) !== staffId) return null;
    return readShopReport(wrapped.report);
  } catch {
    return null;
  }
}

/**
 * A report as a few lines of text, appended to the reply that produced it when
 * that reply is sent back as history. It lets the assistant answer "what stood
 * out?" without building the report again. Words the person already saw; no
 * table rows.
 */
export function reportDigest(report: Pick<ShopReportView, "title" | "summary" | "sections">): string {
  const sections = report.sections
    .map((section) => `${section.heading}: ${section.answer.lines[0] ?? "nothing to show"}`)
    .join(" | ");
  return `[Report shown: ${report.title}. Summary: ${report.summary} Sections: ${sections}]`;
}

/** The text of an assistant turn as it goes back in history, within the server's per-turn cap. */
export function assistantHistoryText(
  text: string,
  report?: Pick<ShopReportView, "title" | "summary" | "sections">,
  proposal?: Pick<ChatProposal, "text"> & { kind?: ChatProposal["kind"] },
): string {
  const parts = [text, report ? reportDigest(report) : "", proposal ? proposalDigest(proposal) : ""].filter(Boolean);
  return parts.join(" ").slice(0, CHAT_HISTORY_TURN_MAX_CHARS);
}

/** Which numbered token stands for which customer in this conversation. */
export type ChatCustomerRef = { n: number; id: string };
export type ChatAmbiguousName = { text: string; ids: string[] };

function readRefs(raw: unknown): ChatCustomerRef[] {
  const refs: ChatCustomerRef[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const ref = item as { n?: unknown; id?: unknown } | null;
    if (ref && Number.isInteger(ref.n) && isText(ref.id)) refs.push({ n: ref.n as number, id: ref.id });
  }
  return refs;
}

function readAmbiguous(raw: unknown): ChatAmbiguousName[] {
  const out: ChatAmbiguousName[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const entry = item as { text?: unknown; ids?: unknown } | null;
    if (entry && isText(entry.text) && Array.isArray(entry.ids)) out.push({ text: entry.text, ids: entry.ids.filter(isText) });
  }
  return out;
}

/**
 * Puts customers' names back for the person reading. The model only ever
 * writes tokens such as "[customer 2]"; the name comes from the browser's own
 * customer list. A token that cannot be resolved is shown as written.
 */
export function showCustomerNames(
  text: string,
  refs: ChatCustomerRef[],
  nameOf: (id: string) => string | undefined,
  /** What the person typed for a name that fit several customers, when there was exactly one such name. */
  typedForUnresolved?: string,
): string {
  const shown = typedForUnresolved ? text.replaceAll("[a customer]", typedForUnresolved) : text;
  return shown.replace(/\[customer (\d{1,3})\]/g, (token, digits: string) => {
    const ref = refs.find((r) => r.n === Number(digits));
    return (ref && nameOf(ref.id)) || token;
  });
}

/**
 * A drafted public post, as the browser holds it. `text` is what the owner is
 * editing; `status` follows the server's record, plus "sending" while the
 * approval is on its way. The PIN is never kept here.
 */
export type ChatProposal = {
  id: string;
  /** A Discord post to approve with the owner's PIN, or a note about the store to save. */
  kind: "discord_post" | "store_note" | "calendar_event" | "event_flyers";
  /** For a note: what it is about. */
  topic?: string;
  /** For a calendar event: the fields the owner can change before approving. All in the shop's own time. */
  event?: ChatEventDraft;
  /** For event flyers: the events the server found, and which shapes. Not editable. */
  flyers?: { events: Array<{ title: string; startAt: string }>; orientations: string[] };
  text: string;
  /** False when Discord is not set up: the draft can be read, not posted. */
  connected: boolean;
  status: "pending" | "sending" | "executed" | "unknown" | "failed" | "declined" | "expired";
  /** What is wrong with the text as it stands, from the server's checks. */
  problems: string[];
  /** A sentence about the last thing that happened ("Wrong PIN.", "Posted to Discord."). */
  message?: string;
};

export type ChatEventDraft = {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  category: string;
  description: string;
  weekly?: boolean;
  until?: string;
  makeFlyers?: boolean;
  cost?: number;
  /** Set when this card changes an event already on the calendar. */
  replacesId?: string;
  series?: boolean;
  remove?: boolean;
};

export const EVENT_CARD_TITLE_MAX = 80;
export const EVENT_CARD_DESCRIPTION_MAX = 600;
/** The built-in event categories, with the words shown for each. The server checks against the store's full list. */
export const EVENT_CARD_CATEGORIES: ReadonlyArray<{ id: string; label: string }> = [
  { id: "", label: "No category" },
  { id: "pokemon", label: "Pokemon" },
  { id: "magic", label: "Magic" },
  { id: "standard", label: "Standard" },
  { id: "commander", label: "Commander" },
  { id: "prerelease", label: "Prerelease" },
  { id: "set_release", label: "Set Release" },
  { id: "lorcana", label: "Lorcana" },
  { id: "warhammer", label: "Warhammer" },
  { id: "riftbound", label: "Riftbound" },
  { id: "other", label: "Other" },
];

function readChatEvent(raw: unknown): ChatEventDraft | undefined {
  const from = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!from) return undefined;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
  const event: ChatEventDraft = { title: text(from.title, 200), date: text(from.date, 10), startTime: text(from.startTime, 5), endTime: text(from.endTime, 5), category: text(from.category, 40), description: text(from.description, 1500) };
  if (from.weekly === true) event.weekly = true;
  const until = text(from.until, 10);
  if (until) event.until = until;
  if (from.makeFlyers === true) event.makeFlyers = true;
  if (typeof from.cost === "number" && Number.isFinite(from.cost) && from.cost >= 0 && from.cost <= 10_000) event.cost = Math.round(from.cost * 100) / 100;
  const replacesId = text(from.replacesId, 80);
  if (replacesId) event.replacesId = replacesId;
  if (from.series === true) event.series = true;
  if (from.remove === true) event.remove = true;
  return event;
}

function readChatFlyers(raw: unknown): ChatProposal["flyers"] {
  const from = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!from || !Array.isArray(from.events)) return undefined;
  const events = from.events
    .filter((event): event is Record<string, unknown> => Boolean(event) && typeof event === "object")
    .map((event) => ({ title: typeof event.title === "string" ? event.title.slice(0, 120) : "", startAt: typeof event.startAt === "string" ? event.startAt.slice(0, 40) : "" }))
    .filter((event) => event.title)
    .slice(0, 12);
  const orientations = (Array.isArray(from.orientations) ? from.orientations : []).filter((value): value is string => value === "portrait" || value === "landscape");
  return { events, orientations };
}

export const PROPOSAL_MAX_CHARS = 2000;
export const NOTE_CARD_MAX_CHARS = 240;
/** The topics a note can be filed under, with the words shown for each. The server holds the same list and checks it. */
export const NOTE_CARD_TOPICS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "always", label: "Every question" },
  { id: "buying", label: "Buying cards from customers" },
  { id: "pricing", label: "Prices, cost and margin" },
  { id: "stock", label: "Stock and shelves" },
  { id: "sales", label: "Sales" },
  { id: "events", label: "Events" },
  { id: "posts", label: "Discord posts" },
];

/** Reads a proposal card from untrusted JSON. Null when it is not one. */
export function readChatProposal(raw: unknown): ChatProposal | null {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!input || typeof input.id !== "string" || !/^[a-f0-9]{32}$/.test(input.id) || typeof input.text !== "string") return null;
  const kind: ChatProposal["kind"] =
    input.kind === "store_note" ? "store_note" : input.kind === "calendar_event" ? "calendar_event" : input.kind === "event_flyers" ? "event_flyers" : "discord_post";
  const event = kind === "calendar_event" ? readChatEvent(input.event) : undefined;
  const flyers = kind === "event_flyers" ? readChatFlyers(input.flyers) : undefined;
  // A calendar card with no fields, or a flyer card with no events, is not a card.
  if ((kind === "calendar_event" && !event) || (kind === "event_flyers" && !flyers?.events.length)) return null;
  return {
    id: input.id,
    kind,
    ...(event ? { event } : {}),
    ...(flyers ? { flyers } : {}),
    topic: kind === "store_note" && typeof input.topic === "string" && /^[a-z]{1,20}$/.test(input.topic) ? input.topic : undefined,
    text: input.text.slice(0, PROPOSAL_MAX_CHARS * 2),
    connected: kind === "calendar_event" ? true : input.connected === true,
    status: "pending",
    problems: [],
  };
}

const PROPOSAL_STATUSES: ReadonlyArray<ChatProposal["status"]> = ["pending", "executed", "unknown", "failed", "declined", "expired"];

/**
 * What the approval route answered, applied to the card. The route's own
 * sentences are shown as they are; anything unreadable is a plain failure and
 * the card stays as it was, still pending.
 */
export function applyProposalReply(card: ChatProposal, ok: boolean, data: unknown): ChatProposal {
  const body = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const record = body.proposal && typeof body.proposal === "object" ? (body.proposal as Record<string, unknown>) : {};
  // "executing" means someone else's approval is sending it: for this card that is simply no longer pending.
  const status =
    PROPOSAL_STATUSES.find((s) => s === record.status) ?? (record.status === "executing" ? "unknown" : "pending");
  const problems = (Array.isArray(body.problems) ? body.problems : []).filter(isText).slice(0, 8);
  const message = isText(body.message) ? body.message : isText(body.error) ? body.error : ok ? undefined : "Couldn't do that just now. Try again in a moment.";
  return { ...card, status, problems, message };
}

/** A drafted post as a line of history, so "make it shorter" has something to refer to. It never says whether it was sent. */
export function proposalDigest(proposal: Pick<ChatProposal, "text"> & { kind?: ChatProposal["kind"] }): string {
  const words = proposal.text.replace(/\s+/g, " ").trim().slice(0, 600);
  // Never whether it was sent or saved: the assistant does not know, and must not be led to say.
  if (proposal.kind === "calendar_event") return `[Event drafted: ${words}]`;
  if (proposal.kind === "event_flyers") return `[Flyers offered: ${words}]`;
  return proposal.kind === "store_note" ? `[Note suggested: ${words}]` : `[Post drafted: ${words}]`;
}

/** A card about one picked customer. `period` is the days asked for, sent back as given when the card is opened. */
export type ChatCustomerCard = { tool: string; customer: number; period?: Record<string, string> };

function readCardPeriod(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const key of ["period", "date", "from", "to"]) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === "string" && value.length <= 20) out[key] = value;
  }
  return out.period ? out : undefined;
}

export type ChatReply =
  | {
      kind: "reply";
      text: string;
      panels: ChatPanel[];
      confirms: string[];
      /** Cards about one picked customer, waiting to be opened. */
      customerCards: ChatCustomerCard[];
      caution?: string;
      report?: ShopReportView;
      proposal?: ChatProposal;
      /** The person's message as the model was shown it, names removed. */
      sent?: string;
      refs: ChatCustomerRef[];
      ambiguous: ChatAmbiguousName[];
    }
  | { kind: "error"; message: string };

const isText = (value: unknown): value is string => typeof value === "string";
const FALLBACK = "Couldn't work that out just now. Try again in a moment.";

/** Turns the chat route's response into what the drawer shows. Never throws. */
export function readAgentReply(ok: boolean, data: unknown): ChatReply {
  const body = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  if (!ok) return { kind: "error", message: isText(body.error) ? body.error : FALLBACK };
  if (!isText(body.text) || !body.text.trim()) return { kind: "error", message: FALLBACK };

  const panels: ChatPanel[] = [];
  for (const raw of Array.isArray(body.panels) ? body.panels : []) {
    const panel = raw as { tool?: unknown; answer?: unknown; customer?: unknown } | null;
    const answer = readShopAnswer(panel?.answer);
    if (panel && isText(panel.tool) && answer) panels.push({ tool: panel.tool, answer, customer: Number.isInteger(panel.customer) ? (panel.customer as number) : undefined });
  }
  const customerCards: ChatCustomerCard[] = [];
  for (const raw of Array.isArray(body.customerCards) ? body.customerCards : []) {
    const card = raw as { tool?: unknown; customer?: unknown; period?: unknown } | null;
    if (card && isText(card.tool) && Number.isInteger(card.customer)) {
      const period = readCardPeriod(card.period);
      customerCards.push({ tool: card.tool, customer: card.customer as number, ...(period ? { period } : {}) });
    }
  }
  return {
    kind: "reply",
    text: body.text,
    panels,
    confirms: (Array.isArray(body.confirms) ? body.confirms : []).filter(isText),
    customerCards,
    caution: isText(body.caution) && body.caution.trim() ? body.caution : undefined,
    report: readShopReport(body.report) ?? undefined,
    proposal: readChatProposal(body.proposal) ?? undefined,
    sent: isText(body.sent) ? body.sent : undefined,
    refs: readRefs(body.refs),
    ambiguous: readAmbiguous(body.ambiguous),
  };
}

export type ChatConfirm = {
  tool: string;
  /** Set on a card about one picked customer: the token number. */
  customer?: number;
  /** For a purchases card: the days asked for. */
  period?: Record<string, string>;
  state: "locked" | "loading" | "shown" | "failed";
  answer?: ShopAnswerView;
  message?: string;
};

export type ChatItem =
  | {
      id: number;
      kind: "user";
      /** What the person typed, shown to them as typed. */
      text: string;
      /** The same message with names removed: what is sent back as history. */
      sent?: string;
      /** Customers attached to this message. */
      picked: string[];
      /** Names that fit several customers, waiting for the person to choose. */
      ambiguous: ChatAmbiguousName[];
    }
  | {
      id: number;
      kind: "assistant";
      text: string;
      caution?: string;
      panels: ChatPanel[];
      confirms: ChatConfirm[];
      report?: ShopReportView;
      proposal?: ChatProposal;
      /** The reply is still being worked out. It has no words yet: only `status` is shown. */
      pending?: boolean;
      /** What it is doing right now ("Looking up sales…"), while pending. */
      status?: string;
    }
  | { id: number; kind: "error"; text: string };

/**
 * What is sent back as context: the words each side said, most recent last,
 * plus a short digest of any report. Tables and anything opened behind a
 * confirm card are never sent.
 */
export function historyFor(items: ChatItem[]): Array<{ role: "user" | "assistant"; text: string }> {
  const turns: Array<{ role: "user" | "assistant"; text: string }> = [];
  for (const item of items) {
    // The cleaned text when the server has returned it. The server cleans
    // history again in any case, so a turn without it is still safe.
    if (item.kind === "user") turns.push({ role: "user", text: item.sent ?? item.text });
    else if (item.kind === "assistant" && !item.pending) turns.push({ role: "assistant", text: assistantHistoryText(item.text, item.report, item.proposal) });
  }
  return turns.slice(-CHAT_HISTORY_TURNS);
}

/** Puts every opened customer list back behind its confirm card. */
export function relockItems(items: ChatItem[]): ChatItem[] {
  return items.map((item) =>
    item.kind === "assistant" && item.confirms.some((c) => c.state !== "locked")
      ? { ...item, confirms: item.confirms.map((c): ChatConfirm => ({ tool: c.tool, customer: c.customer, ...(c.period ? { period: c.period } : {}), state: "locked" })) }
      : item,
  );
}

export type StreamEvent = { event: string; data: unknown };

/**
 * Splits server-sent events out of text as it arrives. Feed it each piece;
 * it returns the complete events so far and keeps any unfinished one.
 */
export function createSseParser(): (piece: string) => StreamEvent[] {
  let rest = "";
  return (piece) => {
    rest += piece;
    const events: StreamEvent[] = [];
    for (;;) {
      const end = rest.search(/\r?\n\r?\n/);
      if (end < 0) break;
      const block = rest.slice(0, end);
      rest = rest.slice(end).replace(/^\r?\n\r?\n/, "");
      let event = "message";
      const data: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
      }
      if (!data.length) continue;
      try {
        events.push({ event, data: JSON.parse(data.join("\n")) as unknown });
      } catch {
        // A block that is not JSON is skipped.
      }
    }
    return events;
  };
}

/** What a confirm card is called, by tool. */
export function confirmLabel(tool: string, customerName?: string): string {
  if (tool === "store_credit") return "Store credit list";
  const who = customerName ?? "This customer";
  if (tool === "customer_credit") return `${who}: store credit`;
  if (tool === "customer_purchases") return `${who}: what they bought`;
  if (tool === "customer_sales_to_us") return `${who}: what they sold to the store`;
  return "Customer details";
}

/** The reply's confirm cards: lists first, then cards about one customer. */
export function confirmsFor(reply: { confirms: string[]; customerCards: ChatCustomerCard[] }): ChatConfirm[] {
  return [
    ...reply.confirms.map((tool): ChatConfirm => ({ tool, state: "locked" })),
    ...reply.customerCards.map((card): ChatConfirm => ({ tool: card.tool, customer: card.customer, ...(card.period ? { period: card.period } : {}), state: "locked" })),
  ];
}

/** Reads the customer route's response. Never throws. */
export function readCustomerCardReply(ok: boolean, data: unknown, tool: string): { kind: "answer"; answer: ShopAnswerView } | { kind: "error"; message: string } {
  const body = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const answer = ok && body.tool === tool ? readShopAnswer(body.answer) : null;
  if (answer) return { kind: "answer", answer };
  return { kind: "error", message: !ok && isText(body.error) ? body.error : "Couldn't open that just now." };
}
