/**
 * The event calendar: the read-only lookup, drafting a new event, offering flyers for events already
 * on the calendar, and what the owner's approval does. In-memory proposal store, a scripted model,
 * fake calendar and picture services. No Firestore, no OpenAI, no Calee, no network.
 *
 *   npx tsx scripts/test-shop-calendar.ts
 */
import { buildAgentPrompt } from "../src/lib/shop-assistant/agent";
import { handleShopAgent, type ShopAgentDeps } from "../src/lib/shop-assistant/agent-handle";
import {
  CALENDAR_EVENTS_PER_DAY,
  FLYER_BATCHES_PER_DAY,
  FLYER_MAX_EVENTS,
  checkEventDraft,
  checkFlyerRequest,
  defaultEndTime,
  eventDraftSummary,
  eventEndIso,
  flyerRequestSummary,
  flyerResultMessage,
  localToIso,
  readClockTime,
  readEventDraft,
  readFlyerOrientations,
  type EventCreateResult,
  type EventDraft,
  type FlyerMakeResult,
  type FlyerRequest,
} from "../src/lib/shop-assistant/calendar-event";
import { proposalDigest, readChatProposal } from "../src/lib/shop-assistant/chat-client";
import { calendarEventRow } from "../src/lib/shop-assistant/load";
import type { AgentModel, AgentModelReply, AgentModelRequest } from "../src/lib/shop-assistant/openai-tools";
import { eventDayKey, flyerDayKey, handleProposalAction, type PinCheck, type ProposalActionDeps, type ProposalAudit } from "../src/lib/shop-assistant/proposal-handle";
import { clearProposalMemory, createProposalStore, isProposalId } from "../src/lib/shop-assistant/proposals";
import { buildRedactor } from "../src/lib/shop-assistant/redact";
import { getShopTool, listChooserTools, runShopTool } from "../src/lib/shop-assistant/registry";
import { calendarDayOf, calendarEventsAnswer, clockOf, draftCalendarChange, filterCalendarEvents, pickCalendarEvent, readCalendarArgs, seriesTargets } from "../src/lib/shop-assistant/tools/calendar-events";
import type { ShopCalendarEvent } from "../src/lib/shop-assistant/types";
import { clearUsageMemory, createUsageStore } from "../src/lib/shop-assistant/usage-store";
import { FIXTURE_NOW as NOW, FIXTURE_STORE as STORE, TEST_PRICES, fixtureLoader, fixtureStoreEvents } from "./shop-agent-fixtures";

let passed = 0;
let failed = 0;
function assert(cond: boolean, msg: string) {
  if (cond) { passed++; console.log(`  ✓ ${msg}`); }
  else { failed++; console.error(`  ✗ ${msg}`); }
}
function same(got: unknown, want: unknown, msg: string) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  assert(ok, msg);
  if (!ok) console.error(`      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`);
}

const TZ = "America/Chicago";
const CATEGORIES = [{ id: "pokemon", label: "Pokemon" }, { id: "commander", label: "Commander" }, { id: "other", label: "Other" }];
const redactor = buildRedactor([{ id: "c1", firstName: "Sam", lastName: "Carter" }], ["Jordan Avery"]);
const ctx = { redactor, allowedHosts: ["gamelodge.example"], now: NOW, timeZone: TZ, categories: CATEGORIES };
const GOOD: EventDraft = { title: "Commander Night", date: "2026-11-27", startTime: "18:00", endTime: "21:00", category: "commander" };
const call = (name: string, args: unknown) => ({ id: `c-${Math.random()}`, name, arguments: JSON.stringify(args) });

function scripted(replies: Array<AgentModelReply | ((r: AgentModelRequest) => AgentModelReply)>) {
  const requests: AgentModelRequest[] = [];
  let at = 0;
  const model: AgentModel = async (request) => {
    requests.push(JSON.parse(JSON.stringify({ ...request, signal: undefined })) as AgentModelRequest);
    const next = replies[Math.min(at, replies.length - 1)]!;
    at += 1;
    return { ...(typeof next === "function" ? next(request) : next), usage: { inputTokens: 1000, outputTokens: 20 } };
  };
  return { model, requests };
}

async function main() {
  console.log("reading times and dates");
  {
    same(["6pm", "6:30 PM", "18:00", "noon", "midnight", "12am", "12 pm", "9 a.m.", "06:05"].map(readClockTime), ["18:00", "18:30", "18:00", "12:00", "00:00", "00:00", "12:00", "09:00", "06:05"], "the ways a time is said");
    same(["6", "25:00", "13pm", "0pm", "soon", "", 6, null, "6:7"].map(readClockTime), ["", "", "", "", "", "", "", "", ""], "a bare hour, an impossible time and anything else are not a time");
    same([defaultEndTime("18:00"), defaultEndTime("22:30"), defaultEndTime("nope")], ["21:00", "23:59", ""], "no end given: three hours on, never past the end of the day");
    same(localToIso("2026-11-27", "18:00", TZ), "2026-11-28T00:00:00.000Z", "winter: Chicago is six hours behind");
    same(localToIso("2026-07-10", "18:00", TZ), "2026-07-10T23:00:00.000Z", "summer: five hours behind");
    same([localToIso("2026-02-30", "18:00", TZ), localToIso("2026-11-27", "25:00", TZ), localToIso("2026-11-27", "18:00", "Not/AZone")], [null, null, null], "an impossible date, time or zone gives nothing");
    const read = readEventDraft({ title: "  Commander   Night ", date: "2026-11-27", start_time: "6pm", category: "Commander", storeId: "other-store", id: "x" });
    same(read, { draft: { title: "Commander Night", date: "2026-11-27", startTime: "18:00", endTime: "21:00", category: "commander" }, endAssumed: true, untilAssumed: false }, "a draft is tidied; a missing end is assumed and said to be; a store or an id handed in is ignored");
    same(readEventDraft({ title: "X", date: "2026-11-27", startTime: "18:00", endTime: "20:00" }).endAssumed, false, "a given end is not an assumed one");
    same(readEventDraft(null).draft, { title: "", date: "", startTime: "", endTime: "" }, "nothing in, an empty draft out, never a crash");
    same(eventDraftSummary(GOOD, CATEGORIES), "Commander Night: Fri, Nov 27, 2026, 6:00 PM to 9:00 PM (Commander)", "the one-line summary");
  }

  console.log("\nwhat may go on the calendar");
  {
    same(checkEventDraft(GOOD, ctx), [], "an ordinary event passes");
    const weekly = readEventDraft({ title: "Friday Night", date: "2026-11-27", start_time: "18:00", end_time: "22:00", repeat: "weekly", make_flyers: true });
    assert(weekly.draft.weekly === true && weekly.draft.makeFlyers === true && weekly.untilAssumed === true && weekly.draft.until === "2027-11-26", "every week with no last day runs for a year and can carry an image");
    same(checkEventDraft(weekly.draft, ctx), [], "a weekly series a year long passes");
    same(checkEventDraft({ ...GOOD, title: "" }, ctx), ["It has no title."], "a title is required");
    assert(checkEventDraft({ ...GOOD, title: "x".repeat(81) }, ctx)[0]!.includes("keep it to 80"), "a title has a length");
    assert(checkEventDraft({ ...GOOD, description: "x".repeat(601) }, ctx)[0]!.includes("keep it to 600"), "so does a description");
    same(checkEventDraft({ ...GOOD, date: "2026-02-30" }, ctx).length, 1, "the date has to be a real day");
    same(checkEventDraft({ ...GOOD, startTime: "" }, ctx), ["It has no start time."], "a start time is required");
    same(checkEventDraft({ ...GOOD, endTime: "17:00" }, ctx), ["It ends before it starts. An event has to end later the same day."], "it ends after it starts");
    const untilMidnight = readEventDraft({ title: "Friday Night Magic", date: "2026-11-27", start_time: "7pm", end_time: "midnight", repeat: "weekly", category: "commander", description: "$10 to play. Two booster packs included, and a pack for each win." });
    same(checkEventDraft(untilMidnight.draft, ctx), [], "7pm until midnight is the next midnight, and it can repeat");
    same(eventDraftSummary(untilMidnight.draft, CATEGORIES), "Friday Night Magic: every Friday from Fri, Nov 27, 2026 through Fri, Nov 26, 2027, 7:00 PM to midnight (Commander)", "the summary says midnight");
    same(eventEndIso("2026-11-27", "19:00", "00:00", TZ), "2026-11-28T06:00:00.000Z", "midnight in Chicago winter is 6am UTC the next day");
    same(checkEventDraft({ ...GOOD, date: "2026-11-16", startTime: "09:00", endTime: "10:00" }, ctx), ["It starts in the past."], "not in the past");
    same(checkEventDraft({ ...GOOD, date: "2028-01-10" }, ctx), ["It is more than a year away."], "not more than a year off");
    same(checkEventDraft({ ...GOOD, category: "karaoke" }, ctx), ['"karaoke" isn\'t one of the store\'s event categories.'], "the category is one the store has");
    same(checkEventDraft({ ...GOOD, title: "Sam Carter's birthday draft" }, ctx), ["It names a customer."], "a customer cannot be named: the calendar is public");
    same(checkEventDraft({ ...GOOD, description: "Ask Jordan Avery. Call 555-010-9999." }, ctx), ["It names a staff member.", "It holds a phone number."], "nor staff, nor a phone number");
    assert(checkEventDraft({ ...GOOD, description: "Sign up at https://evil.example/x" }, ctx)[0]!.includes("evil.example"), "no link off the store's own sites");
    same(checkEventDraft({ ...GOOD, description: "Details at https://gamelodge.example/events" }, ctx), [], "the store's own site may be linked");
    same(checkEventDraft({ ...GOOD, description: "We paid $2 a pack, our margin is great" }, ctx).length, 1, "nothing about what the store pays");
  }

  console.log("\nwhat the lookup may read of an event");
  const rows = fixtureStoreEvents().map(calendarEventRow).filter((row): row is ShopCalendarEvent => row !== null);
  {
    same(rows.map((row) => row.id), ["calee-101", "calee-102", "calee-103", "calee-104", "calee-106", "calee-107", "fnm-11am", "fnm-1pm", "fnm-1pm-next", "fnm-1pm-past"], "published events only: the unpublished draft is left out");
    same(Object.keys(rows[0]!).sort(), ["allDay", "category", "endAt", "hasLandscapeFlyer", "hasPortraitFlyer", "id", "onShopify", "startAt", "syncedAt", "title"], "the public facts and whether it has flyers, nothing else");
    assert(!/PRIVATE-NOTE|bring cash|"cost"|capacity|img\.example/.test(JSON.stringify(rows)), "no description, price, capacity or picture address");
    same([rows[0]!.hasPortraitFlyer, rows[0]!.hasLandscapeFlyer, rows[1]!.hasPortraitFlyer, rows[2]!.hasPortraitFlyer, rows[2]!.hasLandscapeFlyer], [true, true, false, true, false], "flyers: both, none, and an older record's single flyer counts as portrait");
    for (const bad of [{ title: "x", startAt: "2026-11-24T00:00:00Z" }, { id: "a", startAt: "2026-11-24T00:00:00Z" }, { id: "a", title: "x" }, { id: "a", title: "x", startAt: "soon" }]) assert(calendarEventRow(bad) === null, "no id, title or readable start: no row");
  }

  console.log("\nfinding events");
  {
    same(readCalendarArgs({ from: "2026-11-23", to: "2026-11-29", category: "Pokémon", storeId: "x" }), { ok: true, args: { from: "2026-11-23", to: "2026-11-29", category: "pokemon" } }, "dates and a category; a store handed in is ignored");
    same(readCalendarArgs({ from: "2026-11-23" }), { ok: true, args: { from: "2026-11-23", to: "2026-11-23" } }, "one day");
    same([readCalendarArgs({}).ok, readCalendarArgs({ from: "2026-13-01", to: "2026-13-02" }).ok, readCalendarArgs({ from: "2026-11-29", to: "2026-11-23" }).ok, readCalendarArgs({ from: "2026-01-01", to: "2026-12-31" }).ok], [false, false, false, false], "no dates, impossible dates, backwards, or more than 62 days: refused");
    same(calendarDayOf("2026-11-24T00:00:00.000Z", TZ), "2026-11-23", "an event at 6pm Monday in the shop is Monday's, though it is Tuesday in UTC");
    same(filterCalendarEvents(rows, { from: "2026-11-23", to: "2026-11-29", category: "pokemon" }, TZ).map((e) => e.title), ["Pokemon League", "Pokemon Trade Night"], "next week's Pokemon events, soonest first");
    same(filterCalendarEvents(rows, { from: "2026-11-23", to: "2026-11-29" }, TZ).map((e) => e.title), ["Pokemon League", "Commander Night", "Pokemon Trade Night"], "all of next week");
    same(filterCalendarEvents(rows, { from: "2026-11-23", to: "2026-11-23" }, TZ).map((e) => e.title), ["Pokemon League"], "the day is the shop's day");
    same(filterCalendarEvents(rows, { from: "2026-11-20", to: "2026-11-20", category: "magic" }, TZ).map((e) => e.title), ["Friday Night Magic/Prize Supported Commander"], "magic matches FNM even when the stored category is commander");
    same(filterCalendarEvents(rows, { from: "2026-11-20", to: "2026-11-20", category: "commander" }, TZ).map((e) => e.title), ["Friday Night Magic/Prize Supported Commander"], "the stored category still matches");
    same(clockOf("2026-12-11T19:00:00.000Z", TZ), "13:00", "1pm Chicago is 19:00 UTC in winter");
    const friday = rows.filter((event) => calendarDayOf(event.startAt, TZ) === "2026-12-11");
    const ambiguous = pickCalendarEvent(friday, { date: "2026-12-11", timeZone: TZ });
    assert(!ambiguous.ok && /More than one event/.test(ambiguous.ok ? "" : ambiguous.problems[0] ?? ""), "two events that day: ask which start time");
    const picked = draftCalendarChange(
      { date: "2026-12-11", match_start_time: "1pm", title: "FNM: Organized Play Commander", start_time: "7pm", end_time: "midnight", description: "Come at 7. $10 entry.", entry_fee: 10, category: "commander", scope: "series", replaces_id: "not-this-one" },
      rows,
      TZ,
      "edit",
    );
    assert(picked.ok && picked.draft.replacesId === "fnm-1pm" && picked.draft.series === true && picked.draft.startTime === "19:00" && picked.draft.endTime === "00:00" && picked.draft.cost === 10 && picked.draft.weekly !== true, "the 1pm Friday event is the one that changes, with the later dates of its series, and an id the model named is ignored");
    const onlyThatDay = draftCalendarChange({ date: "2026-12-11", match_start_time: "13:00", scope: "this_day", title: "FNM" }, rows, TZ, "edit");
    assert(onlyThatDay.ok && onlyThatDay.draft.replacesId === "fnm-1pm" && onlyThatDay.draft.series !== true && onlyThatDay.draft.endTime === "18:00", "this day only: the current end stays, and the rest of the series is left alone");
    const removed = draftCalendarChange({ date: "2026-12-11", match_start_time: "13:00" }, rows, TZ, "remove");
    assert(removed.ok && removed.draft.remove === true && removed.draft.replacesId === "fnm-1pm" && removed.draft.series === true && /Removes /.test(eventDraftSummary(removed.draft)), "removing the weekly event names that event and the later dates");
    const separate = [
      { id: "fri-11", title: "Friday Night Magic: Organized Play Commander", startAt: "2026-12-11T19:00:00.000Z", endAt: "2026-12-12T00:00:00.000Z", seriesId: "calee-series-11" },
      { id: "fri-18", title: "Friday Night Magic: Organized Play Commander", startAt: "2026-12-18T19:00:00.000Z", endAt: "2026-12-19T00:00:00.000Z", seriesId: "calee-series-18" },
      { id: "fri-25", title: "Friday Night Magic: Organized Play Commander", startAt: "2026-12-25T19:00:00.000Z", endAt: "2026-12-26T00:00:00.000Z", seriesId: "calee-series-25" },
      { id: "fri-4", title: "Friday Night Magic: Organized Play Commander", startAt: "2026-12-04T19:00:00.000Z", endAt: "2026-12-05T00:00:00.000Z", seriesId: "calee-series-4" },
      { id: "other", title: "Friday Night Magic/Prize Supported Commander", startAt: "2026-12-18T17:00:00.000Z", endAt: "2026-12-19T04:00:00.000Z", seriesId: "calee-series-other" },
    ];
    same(seriesTargets(separate[0]!, separate, TZ, "2026-12-11", true).map((event) => event.id), ["fri-11", "fri-18", "fri-25"], "each Friday is its own row: the later 1pm dates still come off, and the 11am event stays");
    const separateDraft = draftCalendarChange({ date: "2026-12-11", match_start_time: "13:00", scope: "series" }, separate, TZ, "remove");
    assert(separateDraft.ok && separateDraft.draft.series === true && separateDraft.draft.replacesId === "fri-11", "the card says it is the weekly series when the later Fridays match by name and hours");
    const afterFirstWeek = separate.filter((event) => event.id !== "fri-11");
    const stillThere = draftCalendarChange(
      { date: "2026-12-11", match_start_time: "1pm", match_end_time: "6pm", title: "FNM", scope: "series" },
      [{ id: "fri-11-am", title: "Friday Night Magic/Prize Supported Commander", startAt: "2026-12-11T17:00:00.000Z", endAt: "2026-12-12T04:00:00.000Z", seriesId: "am" }, ...afterFirstWeek],
      TZ,
      "remove",
    );
    assert(stillThere.ok && stillThere.draft.replacesId === "fri-18" && stillThere.draft.series === true && stillThere.draft.startTime === "13:00" && stillThere.draft.endTime === "18:00", "Dec 11 only has the 11am event: the 1pm to 6pm Fridays that are still listed are the ones removed");

    const answer = calendarEventsAnswer(rows, { from: "2026-11-23", to: "2026-11-29", category: "pokemon" }, NOW, TZ);
    same(answer.lines, ["2 pokemon events on the calendar for Nov 23, 2026 to Nov 29, 2026."], "the count and the range");
    same(answer.rows, [["Mon, Nov 23, 2026", "6:00 PM to 9:00 PM", "Pokemon League", "pokemon", "Portrait and landscape"], ["Sat, Nov 28, 2026", "1:00 PM to 4:00 PM", "Pokemon Trade Night", "pokemon", "None"]], "day, time in the shop's zone, name, category, flyers");
    assert(/does not show how many people signed up/.test(answer.note ?? "") && /As of Mon, Nov 16, 2026 at 9:00 AM/.test(answer.note ?? ""), "it says it knows no sign-ups, and how current the list is");
    same([answer.href, answer.hrefLabel], ["/admin/calendar", "Open Events"], "a link to the Events tab");
    const none = calendarEventsAnswer(rows, { from: "2026-12-07", to: "2026-12-13", category: "lorcana" }, NOW, TZ);
    same([none.lines, none.rows], [["No lorcana events are on the calendar for Dec 7, 2026 to Dec 13, 2026."], undefined], "nothing found: says so, no table");

    const tool = getShopTool("calendar_events")!;
    same([tool.sensitive, tool.chatOnly, tool.needs], [false, true, ["events"]], "not sensitive, conversation only, reads only events");
    assert(!listChooserTools().some((t) => t.id === "calendar_events"), "the search box does not pick it");
    const { loader, reads } = fixtureLoader();
    const run = runShopTool("calendar_events", { from: "2026-11-23", to: "2026-11-29" }, await loader.load(STORE, tool.needs), { now: NOW });
    assert(run.ok && run.answer.rows?.length === 3, "runs through the registry on loaded data");
    same(reads, [`events:${STORE}`], "and reads nothing else");
  }

  console.log("\nflyer requests");
  const REQUEST: FlyerRequest = { events: [{ id: "calee-101", title: "Pokemon League", startAt: "2026-11-24T00:00:00.000Z" }, { id: "calee-102", title: "Pokemon Trade Night", startAt: "2026-11-28T19:00:00.000Z" }], orientations: ["portrait", "landscape"] };
  {
    same([readFlyerOrientations(undefined), readFlyerOrientations(["Landscape"]), readFlyerOrientations(["square"]), readFlyerOrientations(["landscape", "portrait"])], [["portrait", "landscape"], ["landscape"], ["portrait", "landscape"], ["portrait", "landscape"]], "both unless one is asked for; an unknown shape is not a shape");
    same(flyerRequestSummary(REQUEST, TZ), "Portrait and landscape flyers for 2 events: Pokemon League (Mon, Nov 23); Pokemon Trade Night (Sat, Nov 28)", "the summary");
    same(checkFlyerRequest(REQUEST, rows), [], "events that are on the calendar pass");
    assert(checkFlyerRequest({ ...REQUEST, events: [] }, rows)[0]!.includes("no events"), "nothing to make flyers for");
    assert(checkFlyerRequest({ ...REQUEST, events: Array.from({ length: FLYER_MAX_EVENTS + 1 }, (_, i) => ({ ...REQUEST.events[0]!, id: "calee-101", title: `E${i}` })) }, rows)[0]!.includes(`${FLYER_MAX_EVENTS} at a time`), "more than six at once is refused");
    assert(checkFlyerRequest(REQUEST, rows.filter((row) => row.id !== "calee-102"))[0]!.includes('"Pokemon Trade Night" is no longer on the calendar'), "an event that has since gone is caught");
    same(flyerResultMessage({ made: 4, failed: [] }), "4 flyers were made and saved on the events. They are on the Events tab.", "all made");
    same(flyerResultMessage({ made: 3, failed: [{ title: "Pokemon Trade Night", orientation: "landscape" }] }), "3 of 4 flyers were made and saved; they are on the Events tab. Could not be made: Pokemon Trade Night (landscape). Try those again from the Events tab.", "some failed: which ones");
  }

  /* ------------------------------------------------------------------ in a conversation */
  console.log("\nin a conversation");
  clearProposalMemory();
  clearUsageMemory();
  const store = createProposalStore(() => NOW);
  const { loader, redaction } = fixtureLoader();
  const usage = createUsageStore(() => NOW);
  let connected = true;
  let pictures = true;
  const base = (model: AgentModel, more: Partial<ShopAgentDeps> = {}): ShopAgentDeps => ({
    model, modelName: "test-model", usage, dailyLimit: 50, prices: TEST_PRICES, capMicro: 10_000_000, loader, redaction, now: () => NOW, today: () => "2026-11-16", allow: () => true, audit: () => {},
    calendar: { proposals: store, context: async () => ({ timeZone: TZ, categories: CATEGORIES }), allowedHosts: () => ["gamelodge.example"], connected: async () => connected, flyersReady: () => pictures },
    ...more,
  });
  const owner = { staffId: "owner1", role: "owner" };
  const clerk = { staffId: "clerk1", role: "clerk" };
  const ask = (model: AgentModel, staff: { staffId: string; role?: string } | null, message: string, turnId: string, more: Partial<ShopAgentDeps> = {}, history: unknown[] = []) =>
    handleShopAgent({ body: { message, turnId, history }, storeId: STORE, session: { userId: "u1", role: "store" }, staff, setupNeeded: false }, base(model, more));
  const eventArgs = { title: "Commander Night", date: "2026-11-27", start_time: "18:00", end_time: "21:00", category: "commander" };
  const READY = "The event is ready for you to review. It goes on the calendar only when you approve it with your PIN.";
  let eventId = "";
  {
    const m = scripted([{ text: null, toolCalls: [call("draft_calendar_event", eventArgs)] }, { text: READY, toolCalls: [] }]);
    const turn = await ask(m.model, owner, "add commander night to the calendar next friday 6pm to 9pm", "turn-event-0001");
    assert(turn.status === 200 && turn.body.proposal?.kind === "calendar_event" && isProposalId(turn.body.proposal.id) && turn.body.proposal.connected === true, "the owner asks, and an event card is shown");
    eventId = turn.status === 200 ? turn.body.proposal!.id : "";
    same(turn.status === 200 && [turn.body.proposal!.text, turn.body.proposal!.event], ["Commander Night: Fri, Nov 27, 2026, 6:00 PM to 9:00 PM (Commander)", GOOD], "the card carries the summary and the fields");
    same((await store.get(STORE, eventId))?.status, "pending", "it is recorded as pending: nothing is on the calendar");
    assert(turn.status === 200 && turn.body.caution === undefined, "the reply's figures pass the number check");
    const offered = m.requests[0]!.tools.map((t) => t.name);
    assert(offered.includes("draft_calendar_event") && offered.includes("draft_event_flyers") && offered.includes("calendar_events"), "the owner is offered both drafts and the lookup");
    assert(m.requests[0]!.system === buildAgentPrompt(NOW, { canDraftEvent: true, canDraftFlyers: true, customers: m.requests[0]!.system.includes("customer_credit") ? "figures" : undefined }) || /draft_calendar_event/.test(m.requests[0]!.system), "and the prompt tells it how");
    const toolResult = JSON.stringify(m.requests[1]!.messages);
    assert(/Nothing is on the calendar yet/.test(toolResult) && /Do not say it has been added/.test(toolResult), "the model is told nothing was added");

    const again = await ask(scripted([{ text: null, toolCalls: [call("draft_calendar_event", { ...eventArgs, title: "Different" })] }, { text: READY, toolCalls: [] }]).model, owner, "add commander night to the calendar next friday 6pm to 9pm", "turn-event-0001");
    assert(again.status === 200 && again.body.proposal?.id === eventId && again.body.proposal.event?.title === "Commander Night", "the same turn sent twice shows the first draft again: one proposal");

    {
      const c = scripted([{ text: "Sign in to add an event.", toolCalls: [] }]);
      const r = await ask(c.model, null, "add commander night friday 6pm", "turn-nosign-0001");
      assert(r.status === 403 && r.body.proposal === undefined && c.requests.length === 0, "nobody signed in is asked to sign in before an event can be drafted");
    }
    {
      const c = scripted([{ text: null, toolCalls: [call("draft_calendar_event", eventArgs)] }, { text: READY, toolCalls: [] }]);
      const r = await ask(c.model, clerk, "add commander night friday 6pm", "turn-clerk-event-0001");
      const tools = c.requests[0]!.tools.map((t) => t.name);
      assert(r.status === 200 && r.body.proposal?.kind === "calendar_event" && tools.includes("draft_calendar_event") && tools.includes("edit_calendar_event") && tools.includes("remove_calendar_event") && !tools.includes("draft_event_flyers") && tools.includes("calendar_events"), "a clerk signed in can have an event drafted, and is not offered flyer drafts");
    }
    {
      const editArgs = { date: "2026-12-11", match_start_time: "1pm", title: "FNM: Organized Play Commander", start_time: "7pm", end_time: "midnight", description: "Come at 7. $10 entry. Two packs included.", entry_fee: 10, category: "commander", scope: "series", replaces_id: "other-event" };
      const c = scripted([{ text: null, toolCalls: [call("edit_calendar_event", editArgs)] }, { text: "The card in this chat changes it.", toolCalls: [] }]);
      const r = await ask(c.model, clerk, "change the 1pm one on December 11 to 7pm until midnight", "turn-edit-0001");
      const event = r.status === 200 ? r.body.proposal?.event : undefined;
      assert(r.status === 200 && event?.replacesId === "fnm-1pm" && event.series === true && event.startTime === "19:00" && event.endTime === "00:00" && event.cost === 10 && event.weekly !== true, "a clerk can draft a change to the 1pm event and its later Fridays, not a new event");
      assert(r.status === 200 && /Changes the event already on the calendar/.test(r.body.proposal?.text ?? "") && /does not add a second event/.test(JSON.stringify(c.requests[1]!.messages)), "the card and the model are told this changes the event already there");
      const which = scripted([{ text: null, toolCalls: [call("edit_calendar_event", { date: "2026-12-11", title: "FNM", start_time: "19:00", end_time: "00:00" })] }, { text: "Which one?", toolCalls: [] }]);
      const askedWhich = await ask(which.model, owner, "change the event on December 11 to 7pm", "turn-edit-0002");
      assert(askedWhich.status === 200 && askedWhich.body.proposal === undefined && /More than one event/.test(JSON.stringify(which.requests[1]!.messages)), "two events that day and no start time: no card, the model is told to ask");
    }

    const noTime = scripted([{ text: null, toolCalls: [call("draft_calendar_event", eventArgs)] }, { text: "What time does it start?", toolCalls: [] }]);
    const asked = await ask(noTime.model, owner, "add commander night to the calendar next friday", "turn-notime-0001");
    assert(asked.status === 200 && asked.body.proposal === undefined && /has not said what time/.test(JSON.stringify(noTime.requests[1]!.messages)), "no time in the person's words: no draft, the model is told to ask");
    const earlier = await ask(scripted([{ text: null, toolCalls: [call("draft_calendar_event", eventArgs)] }, { text: READY, toolCalls: [] }]).model, owner, "yes, put it on the calendar", "turn-earlier-0001", {}, [{ role: "user", text: "commander night next friday at 6pm" }, { role: "assistant", text: "Want me to draft it?" }]);
    assert(earlier.status === 200 && earlier.body.proposal?.kind === "calendar_event", "a time given earlier in the conversation counts");

    const assumed = scripted([{ text: null, toolCalls: [call("draft_calendar_event", { title: "Pokemon League", date: "2026-11-30", start_time: "17:30" })] }, { text: READY, toolCalls: [] }]);
    const a = await ask(assumed.model, owner, "add pokemon league on nov 30 at 5:30pm", "turn-assumed-0001");
    assert(a.status === 200 && a.body.proposal?.event?.endTime === "20:30" && /end_time_assumed/.test(JSON.stringify(assumed.requests[1]!.messages)), "no end given: the card shows an assumed end and the model is told to say so");

    const named = scripted([{ text: null, toolCalls: [call("draft_calendar_event", { ...eventArgs, title: "Sam Carter's birthday" })] }, { text: "I can't put a customer's name on the calendar.", toolCalls: [] }]);
    const n = await ask(named.model, owner, "add an event friday 6pm", "turn-named-0001");
    assert(n.status === 200 && n.body.proposal === undefined && /It names a customer/.test(JSON.stringify(named.requests[1]!.messages)), "an event naming a customer is not drafted");
    const past = scripted([{ text: null, toolCalls: [call("draft_calendar_event", { ...eventArgs, date: "2026-11-10" })] }, { text: "That day has passed.", toolCalls: [] }]);
    const p = await ask(past.model, owner, "add commander night nov 10 6pm", "turn-past-0001");
    assert(p.status === 200 && p.body.proposal === undefined && /starts in the past/.test(JSON.stringify(past.requests[1]!.messages)), "nor one in the past");

    connected = false;
    const off = await ask(scripted([{ text: null, toolCalls: [call("draft_calendar_event", eventArgs)] }, { text: READY, toolCalls: [] }]).model, owner, "add commander night friday 6pm", "turn-off-0001");
    assert(off.status === 200 && off.body.proposal?.connected === false, "Shopify not connected: the card is shown, and says it cannot be added");
    connected = true;
  }

  let flyersId = "";
  {
    const READY_F = "The flyers are ready for you to approve.";
    const m = scripted([{ text: null, toolCalls: [call("draft_event_flyers", { from: "2026-11-23", to: "2026-11-29", category: "pokemon", event_ids: ["calee-999"], storeId: "other" })] }, { text: READY_F, toolCalls: [] }]);
    const turn = await ask(m.model, owner, "make flyers for the pokemon events on the calendar next week and add them", "turn-flyers-0001");
    assert(turn.status === 200 && turn.body.proposal?.kind === "event_flyers" && turn.body.proposal.connected === true, "the owner asks for flyers, and a card is shown");
    flyersId = turn.status === 200 ? turn.body.proposal!.id : "";
    same(turn.status === 200 && turn.body.proposal!.flyers, { events: [{ id: "calee-101", title: "Pokemon League", startAt: "2026-11-24T00:00:00.000Z" }, { id: "calee-102", title: "Pokemon Trade Night", startAt: "2026-11-28T19:00:00.000Z" }], orientations: ["portrait", "landscape"] }, "the server found the events by date and category; an id or a store the model handed in is ignored");
    assert(/No flyer has been made/.test(JSON.stringify(m.requests[1]!.messages)) && /Never say a flyer was made/.test(JSON.stringify(m.requests[1]!.messages)), "the model is told nothing was made");
    same((await store.get(STORE, flyersId))?.status, "pending", "pending: no picture has been made");

    const one = await ask(scripted([{ text: null, toolCalls: [call("draft_event_flyers", { from: "2026-11-23", to: "2026-11-29", category: "commander", orientations: ["landscape"] })] }, { text: READY_F, toolCalls: [] }]).model, owner, "landscape flyer for commander night next week", "turn-flyers-0002");
    same(one.status === 200 && one.body.proposal?.flyers?.orientations, ["landscape"], "one shape when one is asked for");
    const empty = scripted([{ text: null, toolCalls: [call("draft_event_flyers", { from: "2026-12-07", to: "2026-12-13", category: "lorcana" })] }, { text: "There are no Lorcana events that week.", toolCalls: [] }]);
    const e = await ask(empty.model, owner, "flyers for lorcana the week of dec 7", "turn-flyers-0003");
    assert(e.status === 200 && e.body.proposal === undefined && /No upcoming .*events on the calendar match/.test(JSON.stringify(empty.requests[1]!.messages)), "no matching events: no card");
    const gone = scripted([{ text: null, toolCalls: [call("draft_event_flyers", { from: "2026-11-16", to: "2026-11-16" })] }, { text: "Nothing upcoming today.", toolCalls: [] }]);
    const g = await ask(gone.model, owner, "flyers for today's events", "turn-flyers-0004");
    assert(g.status === 200 && g.body.proposal === undefined, "an event that has already finished gets no flyer");
    const c = scripted([{ text: null, toolCalls: [call("draft_event_flyers", { from: "2026-11-23", to: "2026-11-29" })] }, { text: "Only the owner can.", toolCalls: [] }]);
    const r = await ask(c.model, clerk, "make flyers for next week", "turn-flyers-0005");
    assert(r.status === 200 && r.body.proposal === undefined && /Only the owner can have flyers made/.test(JSON.stringify(c.requests[1]!.messages)), "a clerk cannot have flyers drafted");
    pictures = false;
    const off = await ask(scripted([{ text: null, toolCalls: [call("draft_event_flyers", { from: "2026-11-23", to: "2026-11-29", category: "pokemon" })] }, { text: READY_F, toolCalls: [] }]).model, owner, "flyers for pokemon next week", "turn-flyers-0006");
    assert(off.status === 200 && off.body.proposal?.connected === false, "no picture service: the card says flyers cannot be made here");
    pictures = true;
  }

  /* ------------------------------------------------------------------ approving */
  console.log("\napproving an event");
  const audits: ProposalAudit[] = [];
  const created: Array<{ draft: EventDraft; startAt: string; endAt: string; storeId: string }> = [];
  let createResult: EventCreateResult = { outcome: "ok", flyersMissing: [] };
  const madeFor: FlyerRequest[] = [];
  let makeResult: FlyerMakeResult = { made: 4, failed: [] };
  let pinResult: PinCheck = { ok: true, staffId: "owner1" };
  const pins: unknown[] = [];
  let day = "2026-11-16";
  const actionDeps = (more: Partial<ProposalActionDeps> = {}): ProposalActionDeps => ({
    store,
    verifyPin: async ({ pin }) => { pins.push(pin); return pinResult; },
    redactor: async () => redactor,
    allowedHosts: () => ["gamelodge.example"],
    sender: null,
    now: () => NOW,
    today: () => day,
    allow: () => true,
    audit: (line) => audits.push(line),
    createEvent: async (input) => { created.push(input); return createResult; },
    eventContext: async () => ({ timeZone: TZ, categories: CATEGORIES }),
    makeFlyers: async ({ request }) => { madeFor.push(request); return makeResult; },
    currentEvents: async () => rows.map((row) => ({ id: row.id })),
    ...more,
  });
  const act = (id: unknown, body: unknown, more: Partial<ProposalActionDeps> = {}, staff: { staffId: string; role?: string } | null = owner) =>
    handleProposalAction({ proposalId: id, body, storeId: STORE, session: { userId: "u1", role: "store" }, staff }, actionDeps(more));
  let n = 0;
  const freshEvent = (draft: EventDraft = GOOD) => store.create({ storeId: STORE, staffId: "owner1", kind: "calendar_event", text: eventDraftSummary(draft, CATEGORIES), event: draft, turnKey: `event:turn-fresh-${String(n++).padStart(4, "0")}` });
  const freshFlyers = (request: FlyerRequest = REQUEST) => store.create({ storeId: STORE, staffId: "owner1", kind: "event_flyers", text: flyerRequestSummary(request, TZ), flyers: request, turnKey: `flyers:turn-fresh-${String(n++).padStart(4, "0")}` });
  const errorOf = (r: Awaited<ReturnType<typeof act>>) => ("error" in r.body ? r.body.error : "");
  {
    same([(await act(eventId, { action: "approve", pin: "1234" }, {}, null)).status, created.length], [403, 0], "nobody signed in cannot approve it");
    const clerkEvent = await freshEvent();
    const clerkApproved = await act(clerkEvent.id, { action: "approve", pin: "1234" }, {}, clerk);
    same([clerkApproved.status, created.length], [200, 1], "a clerk signed in can approve an event with their PIN");
    created.length = 0;
    pins.length = 0;
    const wrongStore = await handleProposalAction({ proposalId: eventId, body: { action: "approve", pin: "1234" }, storeId: "another-store", session: { userId: "u1", role: "store" }, staff: owner }, actionDeps());
    same([wrongStore.status, created.length], [404, 0], "another store's owner cannot see or approve it");

    const checked = await act(eventId, { action: "check", event: { ...GOOD, title: "Sam Carter Invitational" } });
    same([checked.status, checked.status === 200 && checked.body.problems], [200, ["It names a customer."]], "check runs the rules on the fields as edited, and adds nothing");
    same([(await act(eventId, { action: "approve", pin: "1234", event: { ...GOOD, endTime: "17:00" } })).status, created.length, pins.length], [422, 0, 0], "an edit that breaks a rule is refused before the PIN is asked");

    pinResult = { ok: false, code: "WRONG_PIN", message: "Wrong PIN." };
    same([(await act(eventId, { action: "approve", pin: "0000" })).status, created.length, (await store.get(STORE, eventId))?.status], [403, 0, "pending"], "a wrong PIN adds nothing and the card stays pending");
    pinResult = { ok: true, staffId: "owner1" };

    const edited = { ...GOOD, title: "Commander Night: Bracket 3", endTime: "22:00", description: "Bring a deck." };
    const ok = await act(eventId, { action: "approve", pin: "1234", event: { ...edited, storeId: "other", id: "calee-1" } });
    same([ok.status, ok.status === 200 && ok.body.message], [200, "Added to the store calendar. It shows on the Shopify page. Portrait and landscape flyers were made."], "approved with the PIN: added, and it says the flyers were made");
    same(created, [{ storeId: STORE, draft: edited, startAt: "2026-11-28T00:00:00.000Z", endAt: "2026-11-28T04:00:00.000Z" }], "the calendar got the fields as the owner left them, the moments worked out in the shop's zone, and this store");
    const saved = await store.get(STORE, eventId);
    same([saved?.status, saved?.result, saved?.event?.title, saved?.text, saved?.draftText], ["executed", "ok", "Commander Night: Bracket 3", "Commander Night: Bracket 3: Fri, Nov 27, 2026, 6:00 PM to 10:00 PM (Commander)", "Commander Night: Fri, Nov 27, 2026, 6:00 PM to 9:00 PM (Commander)"], "the record holds what was approved, and what was first drafted");
    const line = audits[audits.length - 1]!;
    same([line.outcome, line.edited, line.action], ["executed", true, "approve"], "the audit line says it was approved after an edit");
    assert(!/Bracket 3|Bring a deck|1234/.test(JSON.stringify(audits)), "and holds no event text and no PIN");
    same([(await act(eventId, { action: "approve", pin: "1234" })).status, created.length], [409, 1], "approving it again does nothing: it is created once");

    {
      const before = created.length;
      const held = createResult;
      createResult = { outcome: "ok", flyersMissing: [], flyersRequested: false };
      const change = await freshEvent({ ...GOOD, date: "2026-12-11", startTime: "19:00", endTime: "00:00", replacesId: "fnm-1pm", series: true, description: "Come at 7.", cost: 10 });
      const approved = await act(change.id, { action: "approve", pin: "1234", event: { title: "FNM: Organized Play Commander", date: "2026-12-11", startTime: "19:00", endTime: "00:00", description: "Come at 7.", replacesId: "not-this", weekly: true, until: "2027-12-11" } });
      same(approved.status === 200 && approved.body.message, "Updated that weekly series on the store calendar. It shows on the Shopify page.", "approving a change updates the series and does not claim a new one or new flyers");
      const sent = created[created.length - 1];
      same([sent?.draft.replacesId, sent?.draft.series, sent?.draft.weekly, sent?.draft.cost, sent?.startAt, sent?.endAt], ["fnm-1pm", true, undefined, 10, "2026-12-12T01:00:00.000Z", "2026-12-12T06:00:00.000Z"], "the stored event is the one updated, 7pm to midnight Chicago, and a weekly flag from the browser is dropped");
      created.length = before;
      createResult = held;
    }

    createResult = { outcome: "ok", flyersMissing: ["landscape"] };
    const partial = await act((await freshEvent()).id, { action: "approve", pin: "1234" });
    assert(partial.status === 200 && /The landscape flyer could not be made; make it from the Events tab\./.test(partial.body.message ?? ""), "a flyer that failed is said, never claimed");
    createResult = { outcome: "ok", flyersMissing: ["portrait", "landscape"] };
    const noFlyers = await act((await freshEvent()).id, { action: "approve", pin: "1234" });
    assert(noFlyers.status === 200 && /The flyers could not be made/.test(noFlyers.body.message ?? ""), "both failed: said plainly");

    createResult = { outcome: "unknown", code: "calendar_no_confirm" };
    const unsure = await freshEvent();
    const u = await act(unsure.id, { action: "approve", pin: "1234" });
    same([u.status, u.status === 200 && u.body.proposal.status, (await act(unsure.id, { action: "approve", pin: "1234" })).status], [200, "unknown", 409], "no clear answer from the calendar: said so, and never tried again");
    const thrown = await freshEvent();
    const t = await act(thrown.id, { action: "approve", pin: "1234" }, { createEvent: async () => { throw new Error("secret-calee-detail"); } });
    assert(t.status === 200 && t.body.proposal.status === "unknown" && !JSON.stringify([t, audits]).includes("secret-calee-detail"), "a calendar call that throws is no answer, and its text goes nowhere");

    createResult = { outcome: "failed", code: "refused" };
    const before = await store.postsToday(STORE, eventDayKey(day));
    const f = await act((await freshEvent()).id, { action: "approve", pin: "1234" });
    same([f.status, await store.postsToday(STORE, eventDayKey(day))], [502, before], "a refusal is said, and gives its place in the day's count back");
    createResult = { outcome: "ok", flyersMissing: [] };

    same((await act((await freshEvent()).id, { action: "approve", pin: "1234" }, { createEvent: null })).status, 409, "calendar not connected: nothing is tried");
    const d = await freshEvent();
    same([(await act(d.id, { action: "decline" })).status, (await store.get(STORE, d.id))?.status, (await act(d.id, { action: "approve", pin: "1234" })).status], [200, "declined", 409], "a declined event cannot be approved afterwards");

    day = "2026-11-17";
    for (let i = 0; i < CALENDAR_EVENTS_PER_DAY; i += 1) await act((await freshEvent()).id, { action: "approve", pin: "1234" });
    const pinsBefore = pins.length;
    const over = await act((await freshEvent()).id, { action: "approve", pin: "1234" });
    assert(over.status === 429 && errorOf(over).includes(`${CALENDAR_EVENTS_PER_DAY} events`) && pins.length === pinsBefore, "the day's limit on events is held, before the PIN is asked");
    same(await store.postsToday(STORE, "2026-11-17"), 0, "events do not use up the day's Discord posts");
    day = "2026-11-16";
  }

  console.log("\napproving flyers");
  {
    same([(await act(flyersId, { action: "approve", pin: "1234" }, {}, clerk)).status, madeFor.length], [403, 0], "a clerk cannot approve flyers");
    const checked = await act(flyersId, { action: "check" });
    same([checked.status, checked.status === 200 && checked.body.problems], [200, []], "check: the events are still there");
    pinResult = { ok: false, code: "WRONG_PIN", message: "Wrong PIN." };
    same([(await act(flyersId, { action: "approve", pin: "0000" })).status, madeFor.length], [403, 0], "a wrong PIN makes nothing");
    pinResult = { ok: true, staffId: "owner1" };

    const ok = await act(flyersId, { action: "approve", pin: "1234", flyers: { events: [{ id: "calee-103", title: "x", startAt: "2026-11-28T00:00:00.000Z" }], orientations: ["portrait"] }, event: GOOD });
    same([ok.status, ok.status === 200 && ok.body.message], [200, "4 flyers were made and saved on the events. They are on the Events tab."], "approved: made, and it says how many");
    same(madeFor, [REQUEST], "the flyers made are the ones on the card; events sent with the approval are ignored");
    same([(await act(flyersId, { action: "approve", pin: "1234" })).status, madeFor.length], [409, 1], "approving again makes nothing more");

    makeResult = { made: 3, failed: [{ title: "Pokemon Trade Night", orientation: "landscape" }] };
    const partial = await act((await freshFlyers()).id, { action: "approve", pin: "1234" });
    assert(partial.status === 200 && /3 of 4 flyers were made/.test(partial.body.message ?? "") && /Pokemon Trade Night \(landscape\)/.test(partial.body.message ?? ""), "some failed: which succeeded and which did not");
    makeResult = { made: 0, failed: [{ title: "Pokemon League", orientation: "portrait" }] };
    const none = await act((await freshFlyers()).id, { action: "approve", pin: "1234" });
    same([none.status, /None of the flyers could be made/.test(errorOf(none))], [502, true], "none made: said, and nothing claimed");
    makeResult = { made: 4, failed: [] };
    const thrown = await act((await freshFlyers()).id, { action: "approve", pin: "1234" }, { makeFlyers: async () => { throw new Error("secret-image-detail"); } });
    assert(thrown.status === 200 && thrown.body.proposal.status === "unknown" && !JSON.stringify([thrown, audits]).includes("secret-image-detail"), "a picture service that throws: may be partly done, and its text goes nowhere");

    const stale = await act((await freshFlyers()).id, { action: "approve", pin: "1234" }, { currentEvents: async () => [{ id: "calee-101" }] });
    same([stale.status, madeFor.length], [422, 3], "an event that has left the calendar since the card was shown stops the whole card");
    same((await act((await freshFlyers()).id, { action: "approve", pin: "1234" }, { makeFlyers: null })).status, 409, "no picture service: nothing is tried");

    day = "2026-11-18";
    for (let i = 0; i < FLYER_BATCHES_PER_DAY; i += 1) await act((await freshFlyers()).id, { action: "approve", pin: "1234" });
    const over = await act((await freshFlyers()).id, { action: "approve", pin: "1234" });
    assert(over.status === 429 && errorOf(over).includes(`${FLYER_BATCHES_PER_DAY} sets of flyers`), "the day's limit on flyer batches is held");
    same([await store.postsToday(STORE, flyerDayKey("2026-11-18")), await store.postsToday(STORE, eventDayKey("2026-11-18")), await store.postsToday(STORE, "2026-11-18")], [FLYER_BATCHES_PER_DAY, 0, 0], "flyers, events and posts are counted apart");
    day = "2026-11-16";
  }

  console.log("\nin the browser");
  {
    const id = "a".repeat(32);
    const card = readChatProposal({ id, kind: "calendar_event", text: "Commander Night: Fri", connected: true, event: { ...GOOD, storeId: "x" } });
    same(card?.event, { title: "Commander Night", date: "2026-11-27", startTime: "18:00", endTime: "21:00", category: "commander", description: "" }, "an event card is read with its fields, and nothing else");
    same(readChatProposal({ id, kind: "calendar_event", text: "x", connected: true }), null, "an event card with no fields is not a card");
    const flyers = readChatProposal({ id, kind: "event_flyers", text: "Flyers", connected: true, flyers: REQUEST });
    same(flyers?.flyers, { events: [{ title: "Pokemon League", startAt: "2026-11-24T00:00:00.000Z" }, { title: "Pokemon Trade Night", startAt: "2026-11-28T19:00:00.000Z" }], orientations: ["portrait", "landscape"] }, "a flyer card lists titles and times; event ids are not kept in the browser");
    same(readChatProposal({ id, kind: "event_flyers", text: "x", connected: true, flyers: { events: [] } }), null, "a flyer card with no events is not a card");
    same([proposalDigest({ kind: "calendar_event", text: "Commander Night: Fri" }), proposalDigest({ kind: "event_flyers", text: "Flyers for 2 events" })], ["[Event drafted: Commander Night: Fri]", "[Flyers offered: Flyers for 2 events]"], "history says a card was drafted or offered, never that it was approved");
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
main();
