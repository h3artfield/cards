import type { AdminSession } from "../types";
import {
  CALENDAR_EVENTS_PER_DAY,
  FLYER_BATCHES_PER_DAY,
  checkEventDraft,
  checkFlyerRequest,
  eventDraftSummary,
  eventEndIso,
  flyerResultMessage,
  localToIso,
  readEventDraft,
  type EventContextSource,
  type EventCreateResult,
  type EventCreator,
  type FlyerMakeResult,
  type FlyerMaker,
} from "./calendar-event";
import { DISCORD_POSTS_PER_DAY, checkPostText, type DiscordSender } from "./discord-post";
import { NOTES_MAX, checkNoteText, isNoteTopic, tidyNote, type NoteStore } from "./notes";
import type { Proposal, ProposalStatus, ProposalStore } from "./proposals";
import { isProposalId } from "./proposals";
import type { Redactor } from "./redact";

/**
 * What a person does with a proposal: check its text, decline it, or approve
 * it. The conversation model cannot reach any of this. It can cause a
 * proposal to exist and nothing more.
 *
 * Approving a public post takes the owner's PIN at that moment, runs every
 * text check again on the final text, moves the proposal to "executing" in a
 * transaction so it can be sent only once, and then sends it.
 */

export const PROPOSAL_RATE_LIMIT = 20;
export const PROPOSAL_RATE_WINDOW_MS = 60_000;

export type PinCheck =
  | { ok: true; staffId: string }
  | { ok: false; code: "WRONG_PIN" | "LOCKED" | "NOT_SIGNED_IN" | "NOT_OWNER"; message: string };

export type ProposalActionOutcome =
  | "checked"
  | "declined"
  | "executed"
  | "failed"
  | "unknown"
  | "bad_request"
  | "not_owner"
  | "not_found"
  | "not_pending"
  | "expired"
  | "text_problems"
  | "not_connected"
  | "daily_limit"
  | "pin_refused"
  | "rate_limited"
  | "error";

/** One line per action. Never the post's text, never the PIN. */
export type ProposalAudit = {
  severity: "INFO" | "WARNING";
  event: "shop_agent_proposal";
  userId: string;
  staffId: string | null;
  storeId: string;
  proposalId: string | null;
  action: "check" | "decline" | "approve" | null;
  /** Whether the approved text differs from what the assistant drafted. */
  edited: boolean;
  outcome: ProposalActionOutcome;
  ms: number;
  ok: boolean;
};

export type ProposalActionInput = {
  proposalId: unknown;
  /** The parsed request body, untrusted: `{ action, text?, pin? }`. */
  body: unknown;
  /** From the signed-in session's store scope. Never from the body. */
  storeId: string;
  session: Pick<AdminSession, "userId" | "role">;
  /** The person signed in on this request, with the role from their own staff profile. */
  staff: { staffId: string; role?: string } | null;
};

export type ProposalActionDeps = {
  store: ProposalStore;
  /** Asks for the signed-in owner's own PIN, for this one proposal. Counts wrong tries and locks out. */
  verifyPin: (input: { storeId: string; proposalId: string; pin: unknown }) => Promise<PinCheck>;
  /** The store's customer and staff names as they are now. */
  redactor: (storeId: string) => Promise<Redactor>;
  allowedHosts: () => string[];
  /** Null when Discord is not connected. */
  sender: DiscordSender | null;
  now: () => Date;
  /** The shop's calendar day for `now`. */
  today: (now: Date) => string;
  allow: (key: string) => boolean;
  audit: (line: ProposalAudit) => void;
  dailyLimit?: number;
  /** Where an approved note is kept. Left out, a suggested note cannot be saved. */
  notes?: NoteStore;
  /** Puts an approved event on the store's public calendar. Null or left out, the calendar is not connected. */
  createEvent?: EventCreator | null;
  /** The store's time zone and event categories. Needed to check a calendar event. */
  eventContext?: EventContextSource;
  eventDailyLimit?: number;
  /** Makes and saves flyers for events already on the calendar. Null or left out, flyers cannot be made here. */
  makeFlyers?: FlyerMaker | null;
  /** The ids of the store's events as they are now, to check a flyer request against. */
  currentEvents?: (storeId: string) => Promise<Array<{ id: string }>>;
};

export const flyerDayKey = (day: string): string => `${day}-flyers`;

/** The day's count for calendar events is kept apart from the count of Discord posts. */
export const eventDayKey = (day: string): string => `${day}-events`;

export type ProposalView = Pick<Proposal, "id" | "kind" | "status" | "text" | "expiresAt" | "topic" | "event" | "flyers">;

export type ProposalActionResult =
  | { status: 200; body: { proposal: ProposalView; problems?: string[]; message?: string } }
  | { status: 400 | 403 | 404 | 409 | 422 | 429 | 500 | 502; body: { error: string; problems?: string[]; proposal?: ProposalView } };

const view = (proposal: Proposal): ProposalView => ({
  id: proposal.id,
  kind: proposal.kind,
  status: proposal.status,
  text: proposal.text,
  expiresAt: proposal.expiresAt,
  topic: proposal.topic,
  event: proposal.event,
  flyers: proposal.flyers,
});

const NOT_PENDING: Record<Exclude<ProposalStatus, "pending">, string> = {
  executing: "This post is already being sent.",
  executed: "This post has already gone out.",
  failed: "This could not be done earlier. Ask for a new one.",
  unknown: "This post may already have gone out. Check the channel. It will not be sent again.",
  declined: "This draft was declined.",
  expired: "This draft has expired. Ask for a new one.",
};

/** The same three states for a card that is not a post. */
const NOT_PENDING_OTHER: Record<"executing" | "executed" | "unknown", string> = {
  executing: "This is already being done.",
  executed: "This has already been done.",
  unknown: "This may already have been done. Check the Events tab. It will not run again.",
};

export async function handleProposalAction(input: ProposalActionInput, deps: ProposalActionDeps): Promise<ProposalActionResult> {
  const started = Date.now();
  let action: ProposalAudit["action"] = null;
  let edited = false;
  const proposalId = isProposalId(input.proposalId) ? input.proposalId : null;

  const done = (outcome: ProposalActionOutcome, result: ProposalActionResult): ProposalActionResult => {
    const ok = outcome !== "error";
    deps.audit({
      // An approved post that did not go out, or may not have, is something the owner needs to see.
      severity: ok && outcome !== "unknown" && outcome !== "failed" && outcome !== "pin_refused" ? "INFO" : "WARNING",
      event: "shop_agent_proposal",
      userId: input.session.userId,
      staffId: input.staff?.staffId ?? null,
      storeId: input.storeId,
      proposalId,
      action,
      edited,
      outcome,
      ms: Date.now() - started,
      ok,
    });
    return result;
  };

  /**
   * A suggested note. Saving it posts nothing and moves nothing, so the
   * owner's own sign-in is enough (no PIN). The checks run again here, on the
   * text as the owner left it, whatever the card showed.
   */
  const decideNote = async (proposal: Proposal, act: "check" | "approve", body: Record<string, unknown>): Promise<ProposalActionResult> => {
    const owner = input.staff!;
    const text = tidyNote(typeof body.text === "string" ? body.text : proposal.text);
    const topic = isNoteTopic(body.topic) ? body.topic : isNoteTopic(proposal.topic) ? proposal.topic : "always";
    edited = text !== proposal.draftText;
    const problems = checkNoteText(text, await deps.redactor(input.storeId));
    if (act === "check") return done("checked", { status: 200, body: { proposal: { ...view(proposal), text, topic }, problems } });
    if (problems.length) return done("text_problems", { status: 422, body: { error: "This note can't be saved as written.", problems } });
    if (!deps.notes) return done("error", { status: 500, body: { error: "Couldn't do that just now. Try again in a moment." } });

    const begun = await deps.store.begin({ storeId: input.storeId, id: proposal.id, staffId: owner.staffId, text, topic, day: deps.today(deps.now()), dailyLimit: 0, counts: false });
    if (!begun.ok) {
      if (begun.reason === "expired") return done("expired", { status: 409, body: { error: NOT_PENDING.expired } });
      return done("not_pending", { status: 409, body: { error: "This note was already dealt with." } });
    }
    const saved = await deps.notes.add({ storeId: input.storeId, staffId: owner.staffId, text, topic }).catch(() => null);
    const status = saved ? "executed" : "failed";
    const finished =
      (await deps.store.finish({ storeId: input.storeId, id: proposal.id, status, result: saved ? "ok" : "notes_full", day: deps.today(deps.now()) }).catch(() => null)) ??
      { ...begun.proposal, status };
    if (!saved) {
      return done("failed", {
        status: 409,
        body: { error: `The assistant already holds ${NOTES_MAX} notes, which is the most it can. Remove one in Settings, then ask again.`, proposal: view(finished) },
      });
    }
    return done("executed", { status: 200, body: { proposal: view(finished), message: "Saved. You can change or remove it in Settings." } });
  };

  /**
   * A drafted calendar event. The calendar is public, so this is the same bar as a post: every check
   * again on the fields as the owner left them, the owner's PIN, and "executing" in a transaction so
   * it can be created only once.
   */
  const decideEvent = async (proposal: Proposal, act: "check" | "approve", body: Record<string, unknown>): Promise<ProposalActionResult> => {
    if (!deps.eventContext) return done("error", { status: 500, body: { error: "Couldn't do that just now. Try again in a moment." } });
    const context = await deps.eventContext(input.storeId);
    const { draft } = readEventDraft(body.event && typeof body.event === "object" ? body.event : proposal.event);
    // Which event this changes is fixed when the card was made. The browser cannot point it at another.
    const stored = proposal.event;
    if (stored?.replacesId) {
      draft.replacesId = stored.replacesId;
      if (stored.series) draft.series = true;
      if (stored.remove) draft.remove = true;
      delete draft.weekly;
      delete draft.until;
      if (draft.cost == null && stored.cost != null) draft.cost = stored.cost;
    }
    const text = eventDraftSummary(draft, context.categories);
    edited = JSON.stringify(draft) !== JSON.stringify(proposal.event ?? null) || text !== proposal.draftText;
    const now = deps.now();
    const problems = checkEventDraft(draft, { redactor: await deps.redactor(input.storeId), allowedHosts: deps.allowedHosts(), now, timeZone: context.timeZone, categories: context.categories });
    if (act === "check") return done("checked", { status: 200, body: { proposal: { ...view(proposal), text, event: draft }, problems } });
    if (problems.length) return done("text_problems", { status: 422, body: { error: "This event can't go on the calendar as written.", problems } });
    if (!deps.createEvent) {
      return done("not_connected", { status: 409, body: { error: "The store's calendar isn't connected, so nothing can be added yet. Ask Cursor to set it up." } });
    }
    const startAt = localToIso(draft.date, draft.startTime, context.timeZone);
    const endAt = eventEndIso(draft.date, draft.startTime, draft.endTime, context.timeZone);
    if (!startAt || !endAt) return done("text_problems", { status: 422, body: { error: "This event can't go on the calendar as written.", problems: ["The date and time could not be worked out."] } });

    const day = eventDayKey(deps.today(now));
    const dailyLimit = deps.eventDailyLimit ?? CALENDAR_EVENTS_PER_DAY;
    const limitMessage = `${dailyLimit} events have already been added through the assistant today, which is the limit. Add this one from the Events tab, or try again tomorrow.`;
    // Asked before the PIN so a try is not used up on an event that could not be added anyway.
    if ((await deps.store.postsToday(input.storeId, day)) >= dailyLimit) return done("daily_limit", { status: 429, body: { error: limitMessage } });

    const pin = await deps.verifyPin({ storeId: input.storeId, proposalId: proposal.id, pin: body.pin });
    if (!pin.ok) return done("pin_refused", { status: pin.code === "LOCKED" ? 429 : 403, body: { error: pin.message } });

    const begun = await deps.store.begin({ storeId: input.storeId, id: proposal.id, staffId: pin.staffId, text, event: draft, day, dailyLimit });
    if (!begun.ok) {
      if (begun.reason === "daily_limit") return done("daily_limit", { status: 429, body: { error: limitMessage } });
      if (begun.reason === "expired") return done("expired", { status: 409, body: { error: NOT_PENDING.expired } });
      if (begun.reason === "not_found") return done("not_found", { status: 404, body: { error: "That draft isn't on file for this store." } });
      return done("not_pending", { status: 409, body: { error: "This event was approved a moment ago and is already being added." } });
    }

    // From here the proposal is "executing". Whatever happens, the event is never created a second time.
    let created: EventCreateResult;
    try {
      created = await deps.createEvent({ storeId: input.storeId, draft, startAt, endAt });
    } catch {
      created = { outcome: "unknown", code: "no_answer" };
    }
    const status = created.outcome === "ok" ? "executed" : created.outcome;
    const finished =
      (await deps.store.finish({ storeId: input.storeId, id: proposal.id, status, result: created.outcome === "ok" ? "ok" : created.code, day }).catch(() => null)) ??
      { ...begun.proposal, status };

    if (created.outcome === "ok") {
      const missing = created.flyersMissing;
      const requested = created.flyersRequested !== false;
      const flyers = !requested
        ? ""
        : missing.length === 0
          ? " Portrait and landscape flyers were made."
          : missing.length === 2
            ? " The flyers could not be made; make them from the Events tab."
            : ` The ${missing[0]} flyer could not be made; make it from the Events tab.`;
      const removed = created.changed;
      const lead = draft.remove
        ? draft.series
          ? removed && removed > 0
            ? `Removed ${removed} date${removed === 1 ? "" : "s"} from that weekly series.`
            : "Removed that weekly series from the store calendar."
          : "Removed that event from the store calendar."
        : draft.replacesId
          ? draft.series
            ? "Updated that weekly series on the store calendar. It shows on the Shopify page."
            : "Updated that event on the store calendar. It shows on the Shopify page."
          : draft.weekly
            ? "Added the weekly series to the store calendar. It shows on the Shopify page."
            : "Added to the store calendar. It shows on the Shopify page.";
      return done("executed", { status: 200, body: { proposal: view(finished), message: `${lead}${flyers}` } });
    }
    if (created.outcome === "failed") {
      const nothing = draft.remove ? "Nothing was removed." : draft.replacesId ? "Nothing was changed." : "Nothing was added.";
      return done("failed", { status: 502, body: { error: `The calendar refused the event. ${nothing} Ask for a new draft to try again.`, proposal: view(finished) } });
    }
    const unclear = draft.remove
      ? "The calendar didn't answer clearly, so the event may or may not have been removed. Check the Events tab. It will not be tried again."
      : draft.replacesId
        ? "The calendar didn't answer clearly, so the event may or may not have been changed. Check the Events tab. It will not be tried again."
        : "The calendar didn't answer clearly, so the event may or may not have been added. Check the Events tab. It will not be added again.";
    return done("unknown", {
      status: 200,
      body: { proposal: view(finished), message: unclear },
    });
  };

  /**
   * Flyers for events already on the calendar. The events were found by the server when the card was
   * drafted; nothing in the request can add one. Each flyer is a paid picture saved on a public
   * event, so this takes the owner's PIN and is done once.
   */
  const decideFlyers = async (proposal: Proposal, act: "check" | "approve"): Promise<ProposalActionResult> => {
    const request = proposal.flyers;
    if (!request || !deps.currentEvents) return done("error", { status: 500, body: { error: "Couldn't do that just now. Try again in a moment." } });
    const problems = checkFlyerRequest(request, await deps.currentEvents(input.storeId));
    if (act === "check") return done("checked", { status: 200, body: { proposal: view(proposal), problems } });
    if (problems.length) return done("text_problems", { status: 422, body: { error: "These flyers can't be made as asked.", problems } });
    if (!deps.makeFlyers) return done("not_connected", { status: 409, body: { error: "Flyers can't be made here yet. Ask Cursor to set it up, or make them from the Events tab." } });

    const day = flyerDayKey(deps.today(deps.now()));
    const dailyLimit = FLYER_BATCHES_PER_DAY;
    const limitMessage = `${dailyLimit} sets of flyers have already been made through the assistant today, which is the limit. Make these from the Events tab, or try again tomorrow.`;
    if ((await deps.store.postsToday(input.storeId, day)) >= dailyLimit) return done("daily_limit", { status: 429, body: { error: limitMessage } });

    const pin = await deps.verifyPin({ storeId: input.storeId, proposalId: proposal.id, pin: bodyPin });
    if (!pin.ok) return done("pin_refused", { status: pin.code === "LOCKED" ? 429 : 403, body: { error: pin.message } });

    const begun = await deps.store.begin({ storeId: input.storeId, id: proposal.id, staffId: pin.staffId, text: proposal.text, day, dailyLimit });
    if (!begun.ok) {
      if (begun.reason === "daily_limit") return done("daily_limit", { status: 429, body: { error: limitMessage } });
      if (begun.reason === "expired") return done("expired", { status: 409, body: { error: NOT_PENDING.expired } });
      if (begun.reason === "not_found") return done("not_found", { status: 404, body: { error: "That draft isn't on file for this store." } });
      return done("not_pending", { status: 409, body: { error: "These flyers were approved a moment ago and are already being made." } });
    }

    let made: FlyerMakeResult | null;
    try {
      made = await deps.makeFlyers({ storeId: input.storeId, request });
    } catch {
      made = null;
    }
    const status = made === null ? "unknown" : made.made > 0 ? "executed" : "failed";
    const result = made === null ? "no_answer" : made.failed.length ? `made_${made.made}_failed_${made.failed.length}` : "ok";
    const finished = (await deps.store.finish({ storeId: input.storeId, id: proposal.id, status, result, day }).catch(() => null)) ?? { ...begun.proposal, status };

    if (made === null) {
      return done("unknown", { status: 200, body: { proposal: view(finished), message: "Something went wrong part-way, so some flyers may have been made and some not. Check the Events tab. This card will not run again." } });
    }
    if (made.made === 0) {
      return done("failed", { status: 502, body: { error: "None of the flyers could be made. Nothing was saved. Try from the Events tab, or ask again later.", proposal: view(finished) } });
    }
    return done("executed", { status: 200, body: { proposal: view(finished), message: flyerResultMessage(made) } });
  };

  let bodyPin: unknown;
  try {
    const body = input.body && typeof input.body === "object" && !Array.isArray(input.body) ? (input.body as Record<string, unknown>) : {};
    bodyPin = body.pin;
    action = body.action === "check" || body.action === "decline" || body.action === "approve" ? body.action : null;
    if (!proposalId || !action) return done("bad_request", { status: 400, body: { error: "That request isn't one I understand." } });

    // A public post, a note, or flyers for events already on the calendar are the owner's.
    // A new calendar event is for anyone signed in at the store, with their own PIN.
    if (!input.staff) {
      return done("not_owner", { status: 403, body: { error: "Sign in with your PIN first." } });
    }
    if (!deps.allow(`shop-agent-proposal:${input.staff.staffId}`)) {
      return done("rate_limited", { status: 429, body: { error: "Too many tries at once. Wait a minute and try again." } });
    }

    const proposal = await deps.store.get(input.storeId, proposalId);
    if (!proposal) return done("not_found", { status: 404, body: { error: "That draft isn't on file for this store." } });
    if (proposal.kind !== "calendar_event" && input.staff.role !== "owner") {
      return done("not_owner", { status: 403, body: { error: "Only the owner can review this. Sign in with the owner's PIN." } });
    }
    if (proposal.status !== "pending") {
      const outcome = proposal.status === "expired" ? "expired" : "not_pending";
      const words = proposal.kind === "discord_post" || proposal.status === "declined" || proposal.status === "expired" || proposal.status === "failed" ? NOT_PENDING[proposal.status] : NOT_PENDING_OTHER[proposal.status];
      return done(outcome, { status: 409, body: { error: words, proposal: view(proposal) } });
    }

    if (action === "decline") {
      const declined = await deps.store.decline(input.storeId, proposalId, input.staff.staffId);
      if (!declined) return done("not_pending", { status: 409, body: { error: "This draft was already dealt with." } });
      return done("declined", { status: 200, body: { proposal: view(declined) } });
    }

    if (proposal.kind === "store_note") return await decideNote(proposal, action, body);
    if (proposal.kind === "calendar_event") return await decideEvent(proposal, action, body);
    if (proposal.kind === "event_flyers") return await decideFlyers(proposal, action);

    // The text a person sends is the text that is checked and, if approved, posted: byte for byte.
    const text = typeof body.text === "string" ? body.text.replace(/\r\n/g, "\n") : proposal.text;
    edited = text !== proposal.draftText;
    const problems = checkPostText(text, { redactor: await deps.redactor(input.storeId), allowedHosts: deps.allowedHosts() });

    if (action === "check") {
      return done("checked", { status: 200, body: { proposal: { ...view(proposal), text }, problems } });
    }

    if (problems.length) {
      return done("text_problems", { status: 422, body: { error: "This post can't go out as written.", problems } });
    }
    if (!deps.sender) {
      return done("not_connected", { status: 409, body: { error: "Discord isn't connected, so nothing can be posted yet. Ask Cursor to set it up." } });
    }
    const now = deps.now();
    const day = deps.today(now);
    const dailyLimit = deps.dailyLimit ?? DISCORD_POSTS_PER_DAY;
    const limitMessage = `${dailyLimit} posts have already gone out today, which is the limit. Try again tomorrow.`;
    // Asked before the PIN so a try is not used up on a post that could not go anyway. The transaction below is what holds the limit.
    if ((await deps.store.postsToday(input.storeId, day)) >= dailyLimit) {
      return done("daily_limit", { status: 429, body: { error: limitMessage } });
    }

    const pin = await deps.verifyPin({ storeId: input.storeId, proposalId, pin: body.pin });
    if (!pin.ok) {
      return done("pin_refused", { status: pin.code === "LOCKED" ? 429 : 403, body: { error: pin.message } });
    }

    const begun = await deps.store.begin({ storeId: input.storeId, id: proposalId, staffId: pin.staffId, text, day, dailyLimit });
    if (!begun.ok) {
      if (begun.reason === "daily_limit") return done("daily_limit", { status: 429, body: { error: limitMessage } });
      if (begun.reason === "expired") return done("expired", { status: 409, body: { error: NOT_PENDING.expired } });
      if (begun.reason === "not_found") return done("not_found", { status: 404, body: { error: "That draft isn't on file for this store." } });
      // Someone else approved it a moment ago. It is being sent once, by them.
      return done("not_pending", { status: 409, body: { error: "This post was approved a moment ago and is already going out." } });
    }

    // From here the proposal is "executing". Whatever happens, it is never sent a second time.
    let sent: Awaited<ReturnType<DiscordSender>>;
    try {
      sent = await deps.sender(begun.proposal.text);
    } catch {
      sent = { outcome: "unknown", code: "no_answer" };
    }
    const status = sent.outcome === "ok" ? "executed" : sent.outcome;
    const finished =
      (await deps.store
        .finish({ storeId: input.storeId, id: proposalId, status, result: sent.outcome === "ok" ? "ok" : sent.code, day })
        .catch(() => null)) ?? { ...begun.proposal, status };

    if (status === "executed") return done("executed", { status: 200, body: { proposal: view(finished), message: "Posted to Discord." } });
    if (status === "failed") {
      return done("failed", { status: 502, body: { error: "Discord refused the post. Nothing was posted. Ask for a new draft to try again.", proposal: view(finished) } });
    }
    return done("unknown", {
      status: 200,
      body: {
        proposal: view(finished),
        message: "Discord didn't answer, so the post may or may not have gone out. Check the channel. It will not be sent again.",
      },
    });
  } catch {
    return done("error", { status: 500, body: { error: "Couldn't do that just now. Try again in a moment." } });
  }
}
