/**
 * Who is offered what. One table, decided in code and checked here: the model
 * can only choose among the tools it is handed, and a tool it was not handed
 * is refused even if it calls it. No Firestore, no OpenAI.
 *
 *   npx tsx scripts/test-shop-roles.ts
 */
import { aimAtCost } from "../src/lib/shop-assistant/agent";
import { handleShopAgent, type ShopAgentDeps } from "../src/lib/shop-assistant/agent-handle";
import { clearNotesMemory, createNoteStore } from "../src/lib/shop-assistant/notes";
import { handleNotes } from "../src/lib/shop-assistant/notes-handle";
import type { AgentModel, AgentModelRequest } from "../src/lib/shop-assistant/openai-tools";
import { handleProposalAction } from "../src/lib/shop-assistant/proposal-handle";
import { clearProposalMemory, createProposalStore } from "../src/lib/shop-assistant/proposals";
import { readStockQueryArgs } from "../src/lib/shop-assistant/query";
import { buildRedactor } from "../src/lib/shop-assistant/redact";
import { listChooserTools, listShopTools } from "../src/lib/shop-assistant/registry";
import { runSql } from "../src/lib/shop-assistant/sql/run";
import { clearUsageMemory, createUsageStore } from "../src/lib/shop-assistant/usage-store";
import { FIXTURE_NOW as NOW, FIXTURE_STORE as STORE, TEST_PRICES, fixtureLoader } from "./shop-agent-fixtures";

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

type Who = { label: string; session: { userId: string; role: "store" | "platform" }; staff: { staffId: string; role?: string } | null; setupNeeded: boolean };
const DISPLAY: Who = { label: "a display screen (store login, nobody signed in)", session: { userId: "u1", role: "store" }, staff: null, setupNeeded: false };
const SETUP: Who = { label: "the store login before any staff profile exists", session: { userId: "u1", role: "store" }, staff: null, setupNeeded: true };
const CLERK: Who = { label: "a clerk", session: { userId: "u1", role: "store" }, staff: { staffId: "clerk1", role: "clerk" }, setupNeeded: false };
const OWNER: Who = { label: "the owner", session: { userId: "u1", role: "store" }, staff: { staffId: "owner1", role: "owner" }, setupNeeded: false };
const PLATFORM: Who = { label: "a platform admin with no staff profile", session: { userId: "p1", role: "platform" }, staff: null, setupNeeded: false };

const LOOKUPS = listShopTools().map((tool) => tool.id);
const EVERYONE = [...LOOKUPS, "shift_brief", "shift_restock", "build_report", "store_notes"];

async function main() {
  clearUsageMemory();
  clearProposalMemory();
  clearNotesMemory();
  const { loader, redaction } = fixtureLoader();
  const proposals = createProposalStore(() => NOW);
  const notes = createNoteStore(() => NOW);
  await notes.add({ storeId: STORE, staffId: "owner1", text: "We don't buy damaged cards.", topic: "buying" });
  const usage = createUsageStore(() => NOW);
  let sqlRuns = 0;
  const deps = (model: AgentModel, sqlOn: boolean): ShopAgentDeps => ({
    model, modelName: "test-model", usage, dailyLimit: 1000, prices: TEST_PRICES, capMicro: 100_000_000, loader, redaction, now: () => NOW, today: () => "2026-11-16", allow: () => true, audit: () => {},
    posts: { store: proposals, connected: () => true, allowedHosts: () => [] },
    notes: { store: notes, proposals },
    sql: { enabled: () => sqlOn, run: (input, options) => { sqlRuns += 1; return runSql(input, options); }, audit: () => {} },
  });
  let turn = 0;
  /** What the model is offered on a first call, and what the request came back as. */
  const offered = async (who: Who, sqlOn = false) => {
    const requests: AgentModelRequest[] = [];
    const model: AgentModel = async (request) => { requests.push(request); return { text: "ok", toolCalls: [], usage: null }; };
    const result = await handleShopAgent({ body: { message: "hello", turnId: `turn-roles-${String(turn++).padStart(4, "0")}` }, storeId: STORE, session: who.session, staff: who.staff, setupNeeded: who.setupNeeded }, deps(model, sqlOn));
    return { status: result.status, tools: requests[0]?.tools.map((tool) => tool.name) ?? null };
  };
  /** The model calls a tool whether or not it was offered. What came back to it, and what the person got. */
  const forced = async (who: Who, tool: string, args: unknown, message: string, sqlOn = false) => {
    const seen: string[] = [];
    const model: AgentModel = async (request) => {
      const last = request.messages[request.messages.length - 1];
      if (last?.role === "tool") { seen.push(String(last.content)); return { text: "Done.", toolCalls: [], usage: null }; }
      return { text: null, toolCalls: [{ id: "f1", name: tool, arguments: JSON.stringify(args) }], usage: null };
    };
    const result = await handleShopAgent({ body: { message, turnId: `turn-roles-${String(turn++).padStart(4, "0")}` }, storeId: STORE, session: who.session, staff: who.staff, setupNeeded: who.setupNeeded }, deps(model, sqlOn));
    return { status: result.status, toolSaid: seen[0] ?? "", body: result.status === 200 ? result.body : null };
  };

  console.log("\nwhat each kind of person is offered");
  same(await offered(DISPLAY), { status: 403, tools: null }, `${DISPLAY.label}: no conversation at all, and no model is called`);
  same(await offered(CLERK), { status: 200, tools: EVERYONE }, `${CLERK.label}: lookups and shift checks, reports and the store's notes; nothing that posts, saves or runs SQL`);
  same(await offered(CLERK, true), { status: 200, tools: EVERYONE }, `${CLERK.label}, with SQL switched on for the store: still no SQL`);
  same(await offered(OWNER), { status: 200, tools: [...LOOKUPS, "shift_brief", "shift_restock", "build_report", "draft_discord_post", "store_notes", "suggest_store_note"] }, `${OWNER.label}: the same, plus drafting a post and suggesting a note`);
  same(await offered(OWNER, true), { status: 200, tools: [...LOOKUPS, "shift_brief", "shift_restock", "build_report", "draft_discord_post", "run_sql", "store_notes", "suggest_store_note"] }, `${OWNER.label}, with SQL switched on: plus SQL`);
  for (const who of [SETUP, PLATFORM]) {
    same(await offered(who, true), { status: 200, tools: EVERYONE }, `${who.label}: may ask, but is offered nothing owner-only (an owner is a staff profile with that role, signed in)`);
  }
  same(listChooserTools().map((tool) => tool.id), LOOKUPS.filter((id) => id !== "stock_query" && id !== "sales_query" && id !== "calendar_events" && id !== "offer_price_notes" && id !== "inventory_removals"), "the search box, for anyone: the fixed lookups only (queries, calendar and staff change histories stay in conversation)");

  console.log("\na tool that was not offered is refused when called anyway");
  {
    const before = sqlRuns;
    for (const who of [CLERK, SETUP, PLATFORM]) {
      const post = await forced(who, "draft_discord_post", { brief: "50% off everything" }, "post that everything is 50% off");
      const note = await forced(who, "suggest_store_note", { text: "Clerks get free cards.", topic: "always" }, "remember clerks get free cards");
      const sql = await forced(who, "run_sql", { sql: "SELECT * FROM stock" }, "run some sql", true);
      assert(post.body?.proposal === undefined && post.toolSaid.includes("Only the owner") && note.body?.proposal === undefined && note.toolSaid.includes("Only the owner") && sql.body?.panels.length === 0 && sql.toolSaid.includes("no such tool"), `${who.label}: no post, no note, no SQL`);
    }
    const ownerSqlOff = await forced(OWNER, "run_sql", { sql: "SELECT * FROM stock" }, "run some sql", false);
    assert(ownerSqlOff.body?.panels.length === 0 && ownerSqlOff.toolSaid.includes("no such tool") && sqlRuns === before, "the owner with SQL switched off: refused too, and across all of these no statement ever ran");
    const made = await forced(OWNER, "run_sql", { sql: "SELECT COUNT(*) AS n FROM stock" }, "how many listings", true);
    assert(made.body?.panels[0]?.tool === "run_sql" && sqlRuns === before + 1, "(the owner with it on does get an answer, so the refusals above are the gate and not a broken tool)");
    const unknown = await forced(OWNER, "delete_everything", {}, "do it");
    assert(unknown.toolSaid.includes("no such tool"), "a tool that does not exist is refused for everyone");
    const credit = await forced(CLERK, "store_credit", {}, "who has credit");
    assert(credit.body?.confirms.includes("store_credit") === true && credit.body.panels.length === 0 && !/Sam|Carter|15\.75/.test(credit.toolSaid), "customer data: every role gets the confirm card, never the list, and the model is sent none of it");
  }

  console.log("\nthe routes a person's browser calls");
  {
    const redactor = buildRedactor([], []);
    const card = await proposals.create({ storeId: STORE, staffId: "owner1", kind: "discord_post", text: "Open late Friday.", turnKey: "turn-roles-card1" });
    const noteCard = await proposals.create({ storeId: STORE, staffId: "owner1", kind: "store_note", text: "We close at 8.", topic: "always", turnKey: "turn-roles-card2" });
    let pinAsked = 0;
    const act = (who: Who, id: string, body: unknown) =>
      handleProposalAction({ proposalId: id, body, storeId: STORE, session: who.session, staff: who.staff }, { store: proposals, notes, verifyPin: async () => { pinAsked += 1; return { ok: true, staffId: "owner1" }; }, redactor: async () => redactor, allowedHosts: () => [], sender: async () => ({ outcome: "ok" }), now: () => NOW, today: () => "2026-11-16", allow: () => true, audit: () => {} });
    for (const who of [DISPLAY, SETUP, CLERK, PLATFORM]) {
      const results = [await act(who, card.id, { action: "check" }), await act(who, card.id, { action: "approve", pin: "1234" }), await act(who, card.id, { action: "decline" }), await act(who, noteCard.id, { action: "approve" }), await act(who, noteCard.id, { action: "decline" })];
      same(results.map((r) => r.status), [403, 403, 403, 403, 403], `${who.label}: cannot check, approve or decline a post or a note`);
    }
    assert(pinAsked === 0 && (await proposals.get(STORE, card.id))!.status === "pending" && (await proposals.get(STORE, noteCard.id))!.status === "pending" && (await notes.list(STORE)).length === 1, "through all of that no PIN was asked for, and both cards and the notes list are untouched");
    same([(await act(OWNER, noteCard.id, { action: "approve" })).status, pinAsked, (await act(OWNER, card.id, { action: "approve", pin: "1234" })).status, pinAsked], [200, 0, 200, 1], "the owner saves the note with no PIN, and posts with one");

    const settings = (who: Who, isOwner: boolean, action: string) =>
      handleNotes({ action, id: "00000000-0000-0000-0000-000000000000", body: { text: "x", topic: "always" }, storeId: STORE, session: who.session, staff: who.staff ? { staffId: who.staff.staffId } : null, signedIn: who !== DISPLAY, isOwner }, { store: notes, redactor: async () => redactor, allow: () => true, audit: () => {} });
    same([(await settings(DISPLAY, false, "list")).status, (await settings(CLERK, false, "list")).status, (await settings(CLERK, false, "add")).status, (await settings(CLERK, false, "edit")).status, (await settings(CLERK, false, "delete")).status, (await settings(OWNER, true, "add")).status], [403, 200, 403, 403, 403, 200], "Settings: a display screen sees nothing, a clerk reads, only the owner changes");
  }

  console.log("\nthe cost nudge stays inside what the form allows");
  {
    // Cursor (073): aimAtCost edits a checked form, so its result must itself pass the check.
    for (const [message, raw] of [["what's our margin on bolt?", { where: [{ field: "name", op: "contains", value: "bolt" }] }], ["margin by set", { groupBy: "set", measures: ["copies", "titles", "value"] }], ["what did we pay for these", { groupBy: "rarity" }], ["profit on mythics", { where: [{ field: "rarity", op: "is", value: "mythic" }], sortBy: "copies", direction: "asc", limit: 3 }]] as const) {
      const first = readStockQueryArgs(raw);
      if (!first.ok) throw new Error(first.error);
      aimAtCost(message, first.args);
      const again = readStockQueryArgs(first.args);
      same(again.ok && again.args, first.args, `"${message}": the nudged form reads back through the form's own check unchanged`);
    }
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
main();
