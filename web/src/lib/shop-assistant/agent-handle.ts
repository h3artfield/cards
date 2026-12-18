import type { AdminSession } from "../types";
import { TurnStopped, readAgentRequest, runAgentTurn, type AgentProposalCard, type CustomerLookups, type AgentToolName, type AgentTurnResult, type EventChanger, type EventDrafter, type FlyerDrafter, type NoteSuggester, type PostDrafter, type SqlRunner } from "./agent";
import { checkEventDraft, checkFlyerRequest, eventDraftSummary, flyerRequestSummary, type EventContextSource, type FlyerRequest } from "./calendar-event";
import { draftCalendarChange, filterCalendarEvents } from "./tools/calendar-events";
import type { CardLookup } from "./tools/card-lookup";
import { CUSTOMER_FIGURES_TO_MODEL, runCustomerLookup, type CustomerSources } from "./customer-lookups";
import { NOTES_MAX, checkNoteText, notesForTurn, tidyNote, type NoteStore, type TurnNotes } from "./notes";
import { buildSqlSnapshot, type SnapshotTable } from "./query";
import type { SqlRunResult } from "./sql/run";
import { sqlToolOutcome } from "./sql/tool";
import { draftPost as writePostDraft } from "./post-draft";
import { isOutOfCredit } from "./openai-tools";
import type { ProposalStore } from "./proposals";
import { readCustomerRefs } from "./redact";
import type { ShopDataLoader } from "./load";
import type { AgentModel } from "./openai-tools";
import { attachPicked, type AmbiguousName, type CustomerRef } from "./redact";
import type { ShopRedaction } from "./redact-load";
import type { ModelPrice } from "./model-prices";
import { capResetsOn, checkSpend, meter, microToDollars } from "./spend";
import type { UsageStore } from "./usage-store";

/**
 * Everything the chat route does after sign-in is checked, with its
 * dependencies passed in so it can be tested without a database, a model or a
 * web server.
 */

export const SHOP_AGENT_RATE_LIMIT = 20;
export const SHOP_AGENT_RATE_WINDOW_MS = 60_000;
export const DEFAULT_AGENT_DAILY_TURNS = 200;

/** The conversation model's name, or null when the agent is not switched on. */
export function staffAgentModel(): string | null {
  return process.env.STAFF_AGENT_MODEL?.trim() || null;
}

export function staffAgentDailyTurns(): number {
  const raw = Number.parseInt(process.env.STAFF_AGENT_DAILY_TURNS ?? "", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_AGENT_DAILY_TURNS;
}

/** A conversation is with a person. A display screen has none behind it. */
export function agentAvailableTo(input: {
  session: Pick<AdminSession, "role">;
  staff: unknown | null;
  setupNeeded: boolean;
}): boolean {
  return Boolean(input.staff) || input.setupNeeded || input.session.role === "platform";
}

export type ShopAgentOutcome =
  | "answered"
  | "off"
  | "sign_in_needed"
  | "bad_request"
  | "bad_customer"
  | "rate_limited"
  | "daily_limit"
  | "no_price"
  | "cap_reached"
  | "stopped"
  | "no_credit"
  | "error";

/** One line per turn. It never holds what was said, by either side. */
export type ShopAgentAudit = {
  severity: "INFO" | "WARNING";
  event: "shop_agent";
  userId: string;
  staffId: string | null;
  storeId: string;
  tools: AgentToolName[];
  modelCalls: number;
  historyTurns: number;
  flagged: boolean;
  /** How many names, emails and phones were taken out before the model saw the text. */
  redactions: number;
  /** How many customers the person picked. Never which. */
  customersPicked: number;
  /** What this turn's model calls cost, in millionths of a dollar. */
  costMicro: number;
  outcome: ShopAgentOutcome;
  ms: number;
  ok: boolean;
};

export type ShopAgentInput = {
  body: unknown;
  storeId: string;
  session: Pick<AdminSession, "userId" | "role">;
  /** `role` comes from the person's own staff profile, read on this request. */
  staff: { staffId: string; role?: string } | null;
  setupNeeded: boolean;
};

/** What drafting a public post needs. Left out, nobody is offered the draft tool. */
export type ShopAgentPosts = {
  store: ProposalStore;
  /** Whether the Discord webhook is set. The card says so; a draft can still be written. */
  connected: () => boolean;
  /** The store's own sites, the only places a post may link. */
  allowedHosts: () => string[];
};

/** What the calendar drafts need. Left out, nobody is offered them. */
export type ShopAgentCalendar = {
  /** Where a drafted event or flyer request waits for the owner. */
  proposals: ProposalStore;
  /** The store's time zone and event categories. */
  context: EventContextSource;
  allowedHosts: () => string[];
  /** False when the Shopify calendar is not connected: the card is shown with Approve disabled. */
  connected: (storeId: string) => Promise<boolean>;
  /** Whether flyers can be made here at all (the picture service is set up). */
  flyersReady: () => boolean;
};

/** What store notes need: where they are kept, and where a suggested one waits for the owner. */
export type ShopAgentNotes = {
  store: NoteStore;
  proposals: ProposalStore;
};

/** One line per SQL statement. Never the statement itself: it can hold a card name the person typed. */
export type ShopAgentSqlAudit = {
  severity: "INFO" | "WARNING";
  event: "shop_agent_sql";
  storeId: string;
  staffId: string;
  outcome: SqlRunResult["kind"];
  rows: number;
  ms: number;
};

/** The SQL runner. Left out, or switched off, nobody is offered `run_sql`. */
export type ShopAgentSql = {
  /** `SHOP_AGENT_SQL=1`. */
  enabled: () => boolean;
  run: (input: { sql: unknown; tables: SnapshotTable[] }, options: { signal?: AbortSignal }) => Promise<SqlRunResult>;
  audit: (line: ShopAgentSqlAudit) => void;
};

/** What lookups about one picked customer need. */
export type ShopAgentCustomers = {
  sources: CustomerSources;
  /** Tests set this. Left out, it is the shipped constant, which is the owner's decision. */
  figuresToModel?: boolean;
};

export type ShopAgentDeps = {
  /** Null when `STAFF_AGENT_MODEL` is not set. */
  model: AgentModel | null;
  /** The model's name, for looking up its price. */
  modelName: string | null;
  /** Daily turn counts and the month's spend, shared across servers. */
  usage: UsageStore;
  dailyLimit: number;
  /** Defaults to the shipped price table and the configured cap. Tests pass their own. */
  prices?: Record<string, ModelPrice>;
  capMicro?: number;
  loader: ShopDataLoader;
  /** Takes customer and staff names out of typed text before any model sees it. */
  redaction: ShopRedaction;
  now: () => Date;
  /** The shop's calendar day for `now`, for the daily count. */
  today: (now: Date) => string;
  allow: (key: string) => boolean;
  audit: (line: ShopAgentAudit) => void;
  posts?: ShopAgentPosts;
  sql?: ShopAgentSql;
  /** The owner's notes about the store. Left out, the assistant has none and can suggest none. */
  notes?: ShopAgentNotes;
  /** Drafting calendar events and flyer requests for the owner. Left out, nobody is offered them. */
  calendar?: ShopAgentCalendar;
  /** Lookups about one picked customer. Left out, nobody is offered them. */
  customers?: ShopAgentCustomers;
  /** Finds Magic cards in the card database, for questions about cards themselves. Left out, nobody is offered it. */
  cardLookup?: CardLookup;
};

export type ShopAgentResponse = Pick<AgentTurnResult, "text" | "panels" | "confirms" | "customerCards" | "caution" | "report"> & {
  /** A drafted post waiting for the owner. `connected` is false when Discord is not set up, and Approve is then disabled. */
  proposal?: AgentProposalCard & { connected: boolean };
  /** The person's message as the model was shown it. The browser sends this back as history. */
  sent: string;
  /** Which token is which customer in this conversation. The browser shows the names. */
  refs: CustomerRef[];
  /** Names that fit several customers; the browser asks which. */
  ambiguous: AmbiguousName[];
};

export type ShopAgentResult =
  | { status: 200; body: ShopAgentResponse }
  | { status: 400 | 402 | 403 | 429 | 500 | 503; body: { error: string } };

/** What a streamed turn reports while it runs. */
export type ShopAgentEvents = {
  /** Every check has passed and the turn is about to run. Nothing is streamed before this. */
  start?: () => void;
  status?: (text: string) => void;
  text?: (delta: string) => void;
  /** Stops the turn between model calls. */
  signal?: AbortSignal;
};

export async function handleShopAgent(
  input: ShopAgentInput,
  deps: ShopAgentDeps,
  events: ShopAgentEvents = {},
): Promise<ShopAgentResult> {
  const started = Date.now();
  let tools: AgentToolName[] = [];
  let modelCalls = 0;
  let historyTurns = 0;
  let flagged = false;
  let redactions = 0;
  let customersPicked = 0;
  let costMicro = 0;

  const done = (outcome: ShopAgentOutcome, result: ShopAgentResult): ShopAgentResult => {
    const ok = outcome !== "error";
    // (A turn the person stopped is not an error.)
    deps.audit({
      // Out of credit is not a fault in the turn, but someone has to act on it.
      severity: ok && outcome !== "no_credit" ? "INFO" : "WARNING",
      event: "shop_agent",
      userId: input.session.userId,
      staffId: input.staff?.staffId ?? null,
      storeId: input.storeId,
      tools,
      modelCalls,
      historyTurns,
      flagged,
      redactions,
      customersPicked,
      costMicro,
      outcome,
      ms: Date.now() - started,
      ok,
    });
    return result;
  };

  try {
    if (!deps.model || !deps.modelName) {
      return done("off", { status: 503, body: { error: "The assistant isn't switched on yet." } });
    }
    if (!agentAvailableTo(input)) {
      return done("sign_in_needed", { status: 403, body: { error: "Sign in with your PIN to use the assistant." } });
    }
    const request = readAgentRequest(input.body);
    if (!request) return done("bad_request", { status: 400, body: { error: "Type a question first." } });
    historyTurns = request.history.length;

    const person = input.staff?.staffId ?? input.session.userId;
    if (!deps.allow(`shop-agent:${person}`)) {
      return done("rate_limited", {
        status: 429,
        body: { error: "Too many questions at once. Wait a minute and try again." },
      });
    }
    const now = deps.now();
    const day = deps.today(now);
    const month = day.slice(0, 7);

    // Money first: no price on file, or the month's cap reached, and no model is called.
    const gate = await checkSpend({
      store: deps.usage,
      storeId: input.storeId,
      month,
      model: deps.modelName,
      prices: deps.prices,
      capMicro: deps.capMicro,
    });
    if (!gate.ok && gate.reason === "no_price") {
      return done("no_price", {
        status: 503,
        body: { error: "The assistant is switched off until its prices are confirmed. Ask the owner." },
      });
    }
    if (!gate.ok) {
      return done("cap_reached", {
        status: 402,
        body: {
          error: `The assistant has reached this month's spending limit of ${microToDollars(gate.capMicro)}. It starts again on ${capResetsOn(month)}. The search box still works.`,
        },
      });
    }

    if (!(await deps.usage.takeDailyTurn({ storeId: input.storeId, staffId: person, day, limit: deps.dailyLimit }))) {
      return done("daily_limit", {
        status: 429,
        body: { error: "You've reached today's limit for the assistant. It resets tomorrow." },
      });
    }

    // Redaction at the door. Nothing typed reaches a model before this.
    const redactor = await deps.redaction.forStore(input.storeId);
    const given = readCustomerRefs(input.body as Record<string, unknown>, redactor);
    if (!given.ok) {
      return done("bad_customer", {
        status: 400,
        body: { error: "That customer isn't on file for this store. Pick them again." },
      });
    }
    customersPicked = given.picked.length;
    let refs = given.refs;
    const ambiguous: AmbiguousName[] = [];
    // History comes from the browser, so it is cleaned again here.
    const history = request.history.map((turn) => {
      const cleaned = redactor.redact(turn.text, refs);
      refs = cleaned.refs;
      redactions += cleaned.count;
      return { role: turn.role, text: cleaned.text };
    });
    const cleaned = redactor.redact(request.message, refs, given.picked);
    redactions += cleaned.count;
    ambiguous.push(...cleaned.ambiguous);
    const attached = attachPicked(cleaned.text, given.picked, cleaned.refs);
    refs = attached.refs;

    // Every model call in the turn is priced as it returns, and the total is
    // added to the store's month whether the turn finishes or fails.
    const metered = meter(deps.model, gate.price);
    // A public post is the owner's to ask for: their own staff profile, on this
    // request. The store login alone, a clerk, or a screen with nobody signed
    // in is never offered the tool.
    const posts = deps.posts;
    const owner = input.staff?.role === "owner" ? input.staff : null;
    const rawTurnId = (input.body as Record<string, unknown> | null)?.turnId;
    const turnKey = typeof rawTurnId === "string" && /^[\w-]{8,64}$/.test(rawTurnId) ? rawTurnId : "";
    const draftPost: PostDrafter | undefined =
      posts && owner
        ? async ({ brief, figures, notes: postNotes, mustState }) => {
            const drafted = await writePostDraft(
              { brief, figures, notes: postNotes, mustState },
              { model: metered.model, check: { redactor, allowedHosts: posts.allowedHosts() }, signal: events.signal },
            );
            if (!drafted.ok) return { ok: false, problems: drafted.problems };
            const proposal = await posts.store.create({ storeId: input.storeId, staffId: owner.staffId, kind: "discord_post", text: drafted.text, turnKey });
            // A retried turn gets the proposal it already made. If that one has since been decided, there is nothing to show.
            if (proposal.status !== "pending") return { ok: false, problems: ["That draft was already dealt with. Ask for a new one."] };
            return { ok: true, proposal: { id: proposal.id, kind: proposal.kind, text: proposal.text, expiresAt: proposal.expiresAt } };
          }
        : undefined;

    // A new calendar event is for anyone signed in at the store. Flyers for events already
    // on the calendar stay with the owner. Each is a proposal until they approve it with
    // their PIN; nothing here touches the calendar.
    const calendar = deps.calendar;
    const signedIn = input.staff ?? null;
    const draftEvent: EventDrafter | undefined =
      calendar && signedIn
        ? async ({ draft }) => {
            const context = await calendar.context(input.storeId);
            const problems = checkEventDraft(draft, { redactor, allowedHosts: calendar.allowedHosts(), now: deps.now(), timeZone: context.timeZone, categories: context.categories });
            if (problems.length) return { ok: false, problems };
            const text = eventDraftSummary(draft, context.categories);
            const proposal = await calendar.proposals.create({ storeId: input.storeId, staffId: signedIn.staffId, kind: "calendar_event", text, event: draft, turnKey: turnKey ? `event:${turnKey}` : "" });
            if (proposal.status !== "pending") return { ok: false, problems: ["That event was already dealt with. Ask for a new one."] };
            return { ok: true, proposal: { id: proposal.id, kind: "calendar_event", text: proposal.text, expiresAt: proposal.expiresAt, event: proposal.event ?? draft } };
          }
        : undefined;
    const changeEvent: EventChanger | undefined =
      calendar && signedIn
        ? async ({ raw, mode }) => {
            const context = await calendar.context(input.storeId);
            const all = (await deps.loader.load(input.storeId, ["events"])).events;
            const built = draftCalendarChange(raw, all, context.timeZone, mode);
            if (!built.ok) return built;
            const problems = checkEventDraft(built.draft, { redactor, allowedHosts: calendar.allowedHosts(), now: deps.now(), timeZone: context.timeZone, categories: context.categories });
            if (problems.length) return { ok: false, problems };
            const text = eventDraftSummary(built.draft, context.categories);
            const proposal = await calendar.proposals.create({
              storeId: input.storeId,
              staffId: signedIn.staffId,
              kind: "calendar_event",
              text,
              event: built.draft,
              turnKey: turnKey ? `event-${mode}:${turnKey}` : "",
            });
            if (proposal.status !== "pending") return { ok: false, problems: ["That was already dealt with. Ask again."] };
            return { ok: true, proposal: { id: proposal.id, kind: "calendar_event", text: proposal.text, expiresAt: proposal.expiresAt, event: proposal.event ?? built.draft } };
          }
        : undefined;
    const draftFlyers: FlyerDrafter | undefined =
      calendar && owner
        ? async ({ from, to, category, orientations }) => {
            const context = await calendar.context(input.storeId);
            // The server finds the events, with the same filter the lookup uses. The model names none.
            const all = (await deps.loader.load(input.storeId, ["events"])).events;
            const found = filterCalendarEvents(all, category ? { from, to, category } : { from, to }, context.timeZone).filter((event) => Date.parse(event.endAt) > deps.now().getTime());
            if (!found.length) {
              const label = category ? `${category.replace(/_/g, " ")} ` : "";
              return { ok: false, problems: [`No upcoming ${label}events on the calendar match those dates. Nothing to make flyers for.`] };
            }
            const request: FlyerRequest = { events: found.map((event) => ({ id: event.id, title: event.title, startAt: event.startAt })), orientations };
            const problems = checkFlyerRequest(request, all);
            if (problems.length) return { ok: false, problems };
            const text = flyerRequestSummary(request, context.timeZone);
            const proposal = await calendar.proposals.create({ storeId: input.storeId, staffId: owner.staffId, kind: "event_flyers", text, flyers: request, turnKey: turnKey ? `flyers:${turnKey}` : "" });
            if (proposal.status !== "pending") return { ok: false, problems: ["Those flyers were already dealt with. Ask again for a new card."] };
            return { ok: true, proposal: { id: proposal.id, kind: "event_flyers", text: proposal.text, expiresAt: proposal.expiresAt, flyers: proposal.flyers ?? request } };
          }
        : undefined;

    // The owner's notes about the store, for anyone who asks. Each is checked again now:
    // a customer or staff member may have been added since it was written.
    const noteDeps = deps.notes;
    const notes: TurnNotes | undefined = noteDeps
      ? notesForTurn(await noteDeps.store.list(input.storeId).catch(() => []), redactor)
      : undefined;
    // Only the owner can be offered a note to save, and it is a proposal until they save it.
    const suggestNote: NoteSuggester | undefined =
      noteDeps && owner
        ? async ({ text, topic }) => {
            const problems = checkNoteText(text, redactor);
            if (problems.length) return { ok: false, problems };
            if ((await noteDeps.store.list(input.storeId)).length >= NOTES_MAX) {
              return { ok: false, problems: [`The assistant already holds ${NOTES_MAX} notes, which is the most it can. One has to be removed in Settings first.`] };
            }
            const proposal = await noteDeps.proposals.create({ storeId: input.storeId, staffId: owner.staffId, kind: "store_note", text: tidyNote(text), topic, turnKey: turnKey ? `note:${turnKey}` : "" });
            if (proposal.status !== "pending") return { ok: false, problems: ["That note was already dealt with."] };
            return { ok: true, proposal: { id: proposal.id, kind: "store_note", text: proposal.text, expiresAt: proposal.expiresAt, topic } };
          }
        : undefined;

    // SQL questions: switched on by a setting, and for the owner only while it is new.
    const sql = deps.sql;
    const runSql: SqlRunner | undefined =
      sql && owner && sql.enabled()
        ? async (statement) => {
            // The copy is built from the same loader as every other lookup, cut to the query form's own fields.
            const data = await deps.loader.load(input.storeId, ["inventory", "sales"]);
            const snapshot = buildSqlSnapshot(data.inventory, data.sales, now);
            const result = await sql.run({ sql: statement, tables: snapshot.tables }, { signal: events.signal });
            sql.audit({
              severity: result.kind === "ok" || result.kind === "sql_error" ? "INFO" : "WARNING",
              event: "shop_agent_sql",
              storeId: input.storeId,
              staffId: owner.staffId,
              outcome: result.kind,
              rows: result.kind === "ok" ? result.rows.length : 0,
              ms: result.ms,
            });
            const size = { stock: snapshot.tables[0]?.rows.length ?? 0, sales: snapshot.tables[1]?.rows.length ?? 0 };
            return sqlToolOutcome(result, typeof statement === "string" ? statement.trim().slice(0, 4000) : "", now, snapshot.cut, size);
          }
        : undefined;

    // One picked customer's records. The model names the customer by token; the id comes from this
    // conversation's refs, which were checked against this store's customer list a moment ago.
    const customerDeps = deps.customers;
    const turnRefs = refs;
    const customers: CustomerLookups | undefined = customerDeps
      ? {
          picked: turnRefs.map((ref) => ref.n),
          figuresToModel: customerDeps.figuresToModel ?? CUSTOMER_FIGURES_TO_MODEL,
          lookup: async (tool, n, args) => {
            const ref = turnRefs.find((r) => r.n === n);
            if (!ref) return { ok: false, reason: "not_this_store" };
            return runCustomerLookup(tool, { storeId: input.storeId, customerId: ref.id, args }, customerDeps.sources, now);
          },
        }
      : undefined;

    let turn: AgentTurnResult | undefined;
    let stopped = false;
    const ranSoFar: AgentToolName[] = [];
    events.start?.();
    try {
      turn = await runAgentTurn(
        { message: attached.text, history, storeId: input.storeId, session: input.session },
        {
          model: metered.model,
          shiftChecks: agentAvailableTo(input),
          loader: deps.loader,
          now,
          signal: events.signal,
          onStatus: events.status,
          onText: events.text,
          onTool: (tool) => ranSoFar.push(tool),
          draftPost,
          draftEvent,
          changeEvent,
          draftFlyers,
          runSql,
          notes,
          suggestNote,
          customers,
          cardLookup: deps.cardLookup,
        },
      );
    } catch (err) {
      // The person pressed Stop or left. What was spent so far is still counted below.
      if (err instanceof TurnStopped || events.signal?.aborted) stopped = true;
      else throw err;
    } finally {
      costMicro = metered.totalMicro();
      await deps.usage
        .addSpend({ storeId: input.storeId, month, micro: costMicro, calls: metered.calls() })
        .catch(() => undefined);
    }
    if (stopped || !turn) {
      // The line still says what was done and paid for before the stop.
      tools = ranSoFar;
      modelCalls = metered.calls();
      return done("stopped", { status: 500, body: { error: "Stopped." } });
    }
    tools = turn.tools;
    modelCalls = turn.modelCalls;
    flagged = Boolean(turn.caution);
    return done("answered", {
      status: 200,
      body: {
        text: turn.text,
        panels: turn.panels,
        confirms: turn.confirms,
        customerCards: turn.customerCards,
        caution: turn.caution,
        report: turn.report,
        proposal: turn.proposal
          ? turn.proposal.kind === "discord_post"
            ? posts
              ? { ...turn.proposal, connected: posts.connected() }
              : undefined
            : turn.proposal.kind === "calendar_event"
              ? { ...turn.proposal, connected: calendar ? await calendar.connected(input.storeId).catch(() => false) : false }
              : turn.proposal.kind === "event_flyers"
                ? { ...turn.proposal, connected: Boolean(calendar?.flyersReady()) }
                : { ...turn.proposal, connected: true }
          : undefined,
        sent: attached.text,
        refs,
        ambiguous,
      },
    });
  } catch (err) {
    // Saying "try again" would be untrue here: it will fail until the account is topped up.
    if (isOutOfCredit(err)) {
      return done("no_credit", {
        status: 503,
        body: { error: "The assistant's OpenAI account is out of credit, so it can't answer right now. Ask the owner. The search box still works." },
      });
    }
    return done("error", {
      status: 500,
      body: { error: "Couldn't work that out just now. Try again in a moment." },
    });
  }
}
