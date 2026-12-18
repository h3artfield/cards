/**
 * Phase 2: proposals and the Discord post. In-memory store, a scripted model,
 * a fake Discord. No Firestore, no OpenAI, no network.
 *
 *   npx tsx scripts/test-shop-proposals.ts
 */
import { buildAgentPrompt, missingFromBrief, runAgentTurn } from "../src/lib/shop-assistant/agent";
import { handleShopAgent, type ShopAgentDeps } from "../src/lib/shop-assistant/agent-handle";
import { applyProposalReply, historyFor, readChatProposal } from "../src/lib/shop-assistant/chat-client";
import { DISCORD_POST_MAX_CHARS, checkPostText, createDiscordSender, isDiscordWebhookUrl, type DiscordSendResult } from "../src/lib/shop-assistant/discord-post";
import { ModelCallError, isOutOfCredit, readErrorCode, type AgentModel, type AgentModelReply, type AgentModelRequest } from "../src/lib/shop-assistant/openai-tools";
import { POST_CHECKER_PROMPT, POST_WRITER_PROMPT, askedForInPost, draftPost, postLacks } from "../src/lib/shop-assistant/post-draft";
import { handleProposalAction, type PinCheck, type ProposalActionDeps, type ProposalAudit } from "../src/lib/shop-assistant/proposal-handle";
import { clearProposalMemory, createProposalStore, dayExpiry, isProposalId, proposalIdFor } from "../src/lib/shop-assistant/proposals";
import { buildRedactor } from "../src/lib/shop-assistant/redact";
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

const redactor = buildRedactor(
  [{ id: "c1", firstName: "Sam", lastName: "Carter" }, { id: "c2", firstName: "Ana", lastName: "Diaz" }],
  ["Jordan Avery"],
);
const check = { redactor, allowedHosts: ["gamelodge.example"] };
const problems = (text: string, ctx = check) => checkPostText(text, ctx);

/** A model that answers by which sub-agent is asking, and records every request. */
function roles(script: { lead?: Array<AgentModelReply | ((r: AgentModelRequest) => AgentModelReply)>; writer?: string[]; checker?: string[] }) {
  const requests: AgentModelRequest[] = [];
  const at = { lead: 0, writer: 0, checker: 0 };
  const pick = <T,>(list: T[] | undefined, key: keyof typeof at): T | undefined => {
    const item = list?.[Math.min(at[key], (list?.length ?? 1) - 1)];
    at[key] += 1;
    return item;
  };
  const model: AgentModel = async (request) => {
    requests.push(JSON.parse(JSON.stringify({ ...request, signal: undefined })) as AgentModelRequest);
    if (request.system === POST_WRITER_PROMPT) return { text: pick(script.writer, "writer") ?? "", toolCalls: [], usage: { inputTokens: 500, outputTokens: 50 } };
    if (request.system === POST_CHECKER_PROMPT) return { text: pick(script.checker, "checker") ?? "", toolCalls: [], usage: { inputTokens: 500, outputTokens: 10 } };
    const next = pick(script.lead, "lead")!;
    const reply = typeof next === "function" ? next(request) : next;
    return { ...reply, usage: { inputTokens: 1000, outputTokens: 20 } };
  };
  return { model, requests, calls: at, of: (system: string) => requests.filter((r) => r.system === system) };
}
const call = (name: string, args: unknown) => ({ id: `c-${Math.random()}`, name, arguments: JSON.stringify(args) });
const GOOD = "Singles are 10% off this Saturday. Come by and dig through the binders!";
const draftJson = (text: string) => JSON.stringify({ text });

async function main() {
  console.log("\nwhat may be posted");
  same(problems(GOOD), [], "an ordinary announcement passes");
  same(problems("   "), ["The post is empty."], "empty is refused");
  assert(problems("x".repeat(DISCORD_POST_MAX_CHARS + 1))[0]!.includes("Discord's limit is 2,000") && problems("x".repeat(DISCORD_POST_MAX_CHARS)).length === 0, "2,000 characters is the limit, exactly");
  same(problems("Congrats to Sam Carter on winning Friday!"), ["It names a customer."], "a customer on file cannot be named");
  same(problems("Thanks carter, sam for the trade"), ["It names a customer."], "in either order, any case");
  same(problems("Ask Jordan Avery at the counter."), ["It names a staff member."], "nor a staff member");
  same(problems("Questions? shop@example.com or 555-010-9999"), ["It holds an email address.", "It holds a phone number."], "no email or phone");
  same(problems("Shout-out to [customer 1] this week"), ["It holds a placeholder where a name was removed."], "a leftover placeholder is refused");
  same([problems("@everyone sale today"), problems("hey <@123456> and <@&99> in <#42>")].map((p) => p.length), [1, 1], "no pings: everyone, here, users, roles, channels");
  same(problems("Preorders at https://gamelodge.example/preorder and www.gamelodge.example"), [], "the store's own site may be linked");
  same(problems("Preorders at shop.gamelodge.example/new"), [], "and its subdomains");
  assert(problems("Buy at https://evil.example/x")[0]!.includes("evil.example") && problems("see bit.ly/abc")[0]!.includes("bit.ly") && problems("go to gamelodge.example.evil.io")[0]!.includes("evil.io"), "any other link is refused, with or without https, and a look-alike host does not pass");
  same([problems("Find us at gamelodge.shop", { redactor, allowedHosts: [] }).length, problems("Find us at https://gamelodge.example", { redactor, allowedHosts: [] }).length], [1, 1], "with no site set, no link passes at all");
  same(problems("We paid $2 and our margin is great").length, 1, "nothing about what the store pays or its margin");
  same(problems("Deals! [click](https://gamelodge.example)").length, 1, "no hidden links");
  assert(isDiscordWebhookUrl("https://discord.com/api/webhooks/123456/abc-DEF_1") && isDiscordWebhookUrl("https://discordapp.com/api/webhooks/1/a"), "Discord's own webhook addresses are accepted");
  same(["https://discord.com.evil.example/api/webhooks/1/a", "http://discord.com/api/webhooks/1/a", "https://user:pw@discord.com/api/webhooks/1/a", "https://discord.com/api/users/1", "https://169.254.169.254/latest", "", "not a url", "https://discord.com/api/webhooks/1/a?thread_id=5", "https://discord.com/api/webhooks/1/a?", "https://discord.com/api/webhooks/1/a#x"].map(isDiscordWebhookUrl), [false, false, false, false, false, false, false, false, false, false], "look-alike hosts, plain http, credentials, other paths, internal addresses, and anything after the token are not");

  console.log("\nsending");
  {
    const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
    const reply = (status: number): typeof fetch => (async (url: unknown, init?: { body?: unknown }) => { sent.push({ url: String(url), body: JSON.parse(String(init?.body)) as Record<string, unknown> }); return new Response("SECRET-DISCORD-BODY", { status }); }) as typeof fetch;
    const hook = "https://discord.com/api/webhooks/123/tok";
    same(await createDiscordSender(hook, reply(200))("hello @everyone"), { outcome: "ok" }, "a 2xx is ok");
    same([sent[0]!.url, sent[0]!.body], [`${hook}?wait=true`, { content: "hello @everyone", allowed_mentions: { parse: [] } }], "the text goes as written, with every kind of mention switched off");
    same(await createDiscordSender(hook, reply(400))("x"), { outcome: "failed", code: "discord_400" }, "a 4xx is a clear no: nothing was posted");
    same(await createDiscordSender(hook, reply(503))("x"), { outcome: "unknown", code: "discord_503" }, "a 5xx is not a clear no");
    same(await createDiscordSender(hook, (async () => { throw new Error("timeout SECRET"); }) as typeof fetch)("x"), { outcome: "unknown", code: "no_answer" }, "no answer is unknown, and the error's text goes nowhere");
    let called = false;
    same(await createDiscordSender("https://evil.example/hook", (async () => { called = true; return new Response(""); }) as typeof fetch)("x"), { outcome: "failed", code: "not_connected" }, "a bad address is never called");
    assert(!called && sent.length === 3, "and each send is one request, never a retry");
  }

  console.log("\nthe writer and the checker");
  {
    const ok = roles({ writer: [draftJson(GOOD)], checker: ['{"ok": true}'] });
    const drafted = await draftPost({ brief: "singles 10% off this Saturday", figures: [] }, { model: ok.model, check });
    same(drafted, { ok: true, text: GOOD, modelCalls: 2 }, "write, check, pass: two calls");
    const w = ok.of(POST_WRITER_PROMPT)[0]!;
    same([w.tools.length, w.messages.length, w.json, Object.keys(JSON.parse(w.messages[0]!.content as string) as object)], [0, 1, true, ["brief"]], "the writer has no tools and sees the brief, nothing else: no history");
    same(Object.keys(JSON.parse(ok.of(POST_CHECKER_PROMPT)[0]!.messages[0]!.content as string) as object), ["brief", "draft"], "the checker sees the brief and the draft");

    const invents = roles({ writer: [draftJson("Singles are 25% off and we open at 9 Saturday!"), draftJson(GOOD)], checker: ['{"ok": true}'] });
    const fixed = await draftPost({ brief: "singles 10% off this Saturday", figures: [] }, { model: invents.model, check });
    same([fixed.ok, fixed.modelCalls, invents.calls.checker], [true, 3, 1], "an invented figure is caught by code before the checker is even asked, and the writer gets one more go");
    const second = JSON.parse(invents.of(POST_WRITER_PROMPT)[1]!.messages[0]!.content as string) as { problems: string[]; earlierDraft: string };
    assert(second.problems[0]!.includes("25%") && second.earlierDraft.includes("25%"), "the rewrite is told exactly what was wrong");

    const stubborn = roles({ writer: [draftJson("Thanks Sam Carter! 10% off Saturday.")], checker: ['{"ok": true}'] });
    same(await draftPost({ brief: "10% off Saturday", figures: [] }, { model: stubborn.model, check }), { ok: false, problems: ["It names a customer."], modelCalls: 2 }, "two failed drafts and it gives up, saying why; a checker's pass cannot override the code checks");

    const strict = roles({ writer: [draftJson(GOOD)], checker: ['{"ok": false, "problems": ["Says binders; the brief did not."]}', '{"ok": false, "problems": ["Still says binders."]}'] });
    same(await draftPost({ brief: "singles 10% off this Saturday", figures: [] }, { model: strict.model, check }), { ok: false, problems: ["Still says binders."], modelCalls: 4 }, "the checker's own objections stop a draft too");
    const silent = roles({ writer: [draftJson(GOOD)], checker: ["I think it is fine"] });
    same((await draftPost({ brief: "singles 10% off this Saturday", figures: [] }, { model: silent.model, check })).ok, false, "a checker that does not give a verdict has not passed anything");
    const figures = roles({ writer: [draftJson("We have 4 copies of Counterspell at $3.25!")], checker: ['{"ok": true}'] });
    same((await draftPost({ brief: "announce counterspell stock", figures: ["Counterspell | Dominaria | NM | 4 | $3.25"] }, { model: figures.model, check })).ok, true, "figures that were looked up this turn may be used");
    // The Writer sometimes drops the one figure the post was asked for. The draft is sent back once, then refused.
    const PRICED_BRIEF = "We have 4 copies of Counterspell in stock at $3.25 each";
    const lossy = roles({ writer: [draftJson("We have 4 copies of Counterspell in stock, come grab one!"), draftJson("We have 4 copies of Counterspell in stock at $3.25 each!")], checker: ['{"ok": true}'] });
    const mended = await draftPost({ brief: PRICED_BRIEF, figures: [], mustState: ["the price", "how many"] }, { model: lossy.model, check });
    assert(mended.ok && mended.text.includes("$3.25") && lossy.calls.writer === 2 && lossy.calls.checker === 1 && JSON.stringify(lossy.of(POST_WRITER_PROMPT)[1]!.messages).includes("It leaves out the price"), "a draft that leaves out the price it was asked for goes back to the Writer with that said, before the Checker sees it");
    const noPrice = roles({ writer: [draftJson("Counterspell is in stock, come grab one!")], checker: ['{"ok": true}'] });
    const turnedAway = await draftPost({ brief: PRICED_BRIEF, figures: [], mustState: ["the price", "how many"] }, { model: noPrice.model, check });
    same([turnedAway.ok, !turnedAway.ok && turnedAway.problems, noPrice.calls.checker], [false, ["It leaves out the price, which the brief gives. State the price exactly as the brief has it.", "It leaves out how many, which the brief gives. State the number exactly as the brief has it."], 0], "a Writer that leaves it out twice: no draft is shown, and the reason is given");
    same((await draftPost({ brief: "Singles are 10% off this Saturday", figures: [] }, { model: roles({ writer: [draftJson("Singles are 10% off this Saturday!")], checker: ['{"ok": true}'] }).model, check })).ok, true, "a post nobody asked a price of is not held to one");
    same([askedForInPost("post the price of counterspell and how many we have"), askedForInPost("post that we are open late friday"), postLacks("the price", "Counterspell is $3.25"), postLacks("the price", "Counterspell is in stock"), postLacks("how many", "4 copies at $3.25"), postLacks("how many", "copies at $3.25")], [["the price", "how many"], [], false, true, false, true], "what a message asks a post to state, and whether a text holds it");
    same((await draftPost({ brief: "   ", figures: [] }, { model: ok.model, check })).ok, false, "no brief, no draft");
  }

  console.log("\nthe proposal store");
  clearProposalMemory();
  let clock = NOW.getTime();
  const store = createProposalStore(() => new Date(clock));
  {
    const a = await store.create({ storeId: STORE, staffId: "owner1", kind: "discord_post", text: GOOD, turnKey: "turn-aaaa-1111" });
    const again = await store.create({ storeId: STORE, staffId: "owner1", kind: "discord_post", text: "a different draft", turnKey: "turn-aaaa-1111" });
    assert(isProposalId(a.id) && a.id === again.id && again.text === GOOD && a.id === proposalIdFor(STORE, "owner1", "turn-aaaa-1111"), "a retried turn gets the proposal it already made, not a second one");
    same([a.status, a.risk, Date.parse(a.expiresAt) - Date.parse(a.createdAt)], ["pending", "public", 24 * 60 * 60 * 1000], "pending, public, 24 hours to decide");
    assert((await store.get("other-store", a.id)) === null && (await store.get(STORE, "../x")) === null && (await store.get(STORE, a.id))?.id === a.id, "another store cannot read it, and an odd id reads nothing");
    const racers = await Promise.all([1, 2, 3].map((n) => store.begin({ storeId: STORE, id: a.id, staffId: `o${n}`, text: GOOD, day: "2026-11-16", dailyLimit: 3 })));
    same(racers.map((r) => (r.ok ? "ok" : r.reason)), ["ok", "not_pending", "not_pending"], "three approvals at once: one gets through");
    same(await store.postsToday(STORE, "2026-11-16"), 1, "and one post is counted");
    same([dayExpiry("2026-11-16").toISOString(), dayExpiry("nonsense") instanceof Date], ["2026-11-23T12:00:00.000Z", true], "a day's count carries a date a week on, for the database to clear it; proposals carry none");
    assert((await store.decline(STORE, a.id, "owner1")) === null && (await store.saveText(STORE, a.id, "x")) === null, "once it is being sent it can no longer be declined or edited");
    await store.finish({ storeId: STORE, id: a.id, status: "failed", result: "discord_400", day: "2026-11-16" });
    same([(await store.get(STORE, a.id))!.status, await store.postsToday(STORE, "2026-11-16")], ["failed", 0], "a post Discord refused gives its place in the day back");
    const old = await store.create({ storeId: STORE, staffId: "owner1", kind: "discord_post", text: GOOD, turnKey: "turn-old-00001" });
    clock += 24 * 60 * 60 * 1000 + 1;
    same([(await store.get(STORE, old.id))!.status, (await store.begin({ storeId: STORE, id: old.id, staffId: "o", text: GOOD, day: "2026-11-17", dailyLimit: 3 })).ok], ["expired", false], "after 24 hours it has expired and cannot be approved");
    clock = NOW.getTime();
  }

  console.log("\napproving");
  const audits: ProposalAudit[] = [];
  const sends: string[] = [];
  let sendResult: DiscordSendResult = { outcome: "ok" };
  let pinResult: PinCheck = { ok: true, staffId: "owner1" };
  const pins: unknown[] = [];
  const actionDeps = (more: Partial<ProposalActionDeps> = {}): ProposalActionDeps => ({
    store,
    verifyPin: async ({ pin }) => { pins.push(pin); return pinResult; },
    redactor: async () => redactor,
    allowedHosts: () => ["gamelodge.example"],
    sender: async (text) => { sends.push(text); return sendResult; },
    now: () => new Date(clock),
    today: () => "2026-11-16",
    allow: () => true,
    audit: (line) => audits.push(line),
    ...more,
  });
  const owner = { staffId: "owner1", role: "owner" };
  const act = (id: unknown, body: unknown, more: Partial<ProposalActionDeps> = {}, staff: { staffId: string; role?: string } | null = owner) =>
    handleProposalAction({ proposalId: id, body, storeId: STORE, session: { userId: "u1", role: "store" }, staff }, actionDeps(more));
  let n = 0;
  const fresh = async (text = GOOD) => store.create({ storeId: STORE, staffId: "owner1", kind: "discord_post", text, turnKey: `turn-fresh-${String(n++).padStart(4, "0")}` });
  const last = () => audits[audits.length - 1]!;
  {
    clearProposalMemory();
    const p = await fresh();
    for (const [who, staff] of [["a clerk", { staffId: "clerk1", role: "clerk" }], ["a screen with nobody signed in", null], ["a staff session with no role", { staffId: "x" }]] as const) {
      const r = await act(p.id, { action: "approve", pin: "1234" }, {}, staff);
      assert(r.status === 403 && sends.length === 0 && pins.length === 0 && last().outcome === "not_owner", `${who} cannot approve, and is not even asked for a PIN`);
    }
    same([(await act("nope", { action: "approve" })).status, (await act(p.id, { action: "publish" })).status, (await act(p.id, null)).status, (await act(proposalIdFor("x", "y", "z"), { action: "approve", pin: "1" })).status], [400, 400, 400, 404], "a bad id, an unknown action, no body, and a draft that is not on file");

    const checked = await act(p.id, { action: "check", text: "Thanks Sam Carter! See https://evil.example" });
    assert(checked.status === 200 && checked.body.problems?.length === 2 && pins.length === 0 && (await store.get(STORE, p.id))!.text === GOOD, "check: the problems with edited text, no PIN asked, nothing saved");

    const bad = await act(p.id, { action: "approve", text: "Congrats Ana Diaz!", pin: "1234" });
    assert(bad.status === 422 && bad.body.problems?.[0] === "It names a customer." && pins.length === 0 && sends.length === 0, "approve with text that fails the checks: refused before the PIN, nothing sent");

    pinResult = { ok: false, code: "WRONG_PIN", message: "Wrong PIN." };
    const wrong = await act(p.id, { action: "approve", pin: "0000" });
    same([wrong.status, wrong.body, sends.length, (await store.get(STORE, p.id))!.status, last().outcome, last().severity], [403, { error: "Wrong PIN." }, 0, "pending", "pin_refused", "WARNING"], "a wrong PIN: refused, nothing sent, still pending");
    pinResult = { ok: false, code: "LOCKED", message: "Too many wrong PINs. Wait 15 minutes or ask the owner to reset it." };
    same((await act(p.id, { action: "approve", pin: "1234" })).status, 429, "locked out is a 429");
    pinResult = { ok: true, staffId: "owner1" };

    const none = await act(p.id, { action: "approve", pin: "1234" }, { sender: null });
    assert(none.status === 409 && String(none.body && "error" in none.body && none.body.error).includes("isn't connected") && pins.length === 2, "Discord not connected: said plainly, and no PIN try is used");

    const edited = "Singles are 10% off this Saturday. Doors at noon!";
    const racers = await Promise.all([act(p.id, { action: "approve", text: edited, pin: "1234" }), act(p.id, { action: "approve", text: edited, pin: "1234" })]);
    same([racers.map((r) => r.status).sort(), sends], [[200, 409], [edited]], "two approvals at once: sent once, the edited text, byte for byte");
    const stored = (await store.get(STORE, p.id))!;
    same([stored.status, stored.text, stored.draftText, stored.decidedBy, stored.result], ["executed", edited, GOOD, "owner1", "ok"], "the record keeps the final text, the first draft, who approved and how it ended");
    assert(audits.some((a) => a.outcome === "executed" && a.edited) && !JSON.stringify(audits).includes("Singles") && !JSON.stringify(audits).includes("1234"), "the audit lines say it was edited, and hold neither the text nor the PIN");
    const again = await act(p.id, { action: "approve", pin: "1234" });
    same([again.status, sends.length], [409, 1], "approving it again does nothing");

    sendResult = { outcome: "unknown", code: "no_answer" };
    const q = await fresh();
    const unsure = await act(q.id, { action: "approve", pin: "1234" });
    assert(unsure.status === 200 && unsure.body.proposal.status === "unknown" && String(unsure.body.message).includes("may or may not have gone out") && last().severity === "WARNING", "no answer from Discord: said plainly, marked unknown");
    same([(await act(q.id, { action: "approve", pin: "1234" })).status, sends.length, await store.postsToday(STORE, "2026-11-16")], [409, 2, 2], "and it is never sent again; it still counts toward the day");

    sendResult = { outcome: "failed", code: "discord_400" };
    const r = await fresh();
    const refused = await act(r.id, { action: "approve", pin: "1234" });
    same([refused.status, (await store.get(STORE, r.id))!.status, await store.postsToday(STORE, "2026-11-16"), last().outcome, last().severity], [502, "failed", 2, "failed", "WARNING"], "Discord says no: nothing posted, the day's count is not used up, and the line is a warning");

    sendResult = { outcome: "ok" };
    await act((await fresh()).id, { action: "approve", pin: "1234" });
    const before = pins.length;
    const fourth = await act((await fresh()).id, { action: "approve", pin: "1234" });
    assert(fourth.status === 429 && String("error" in fourth.body && fourth.body.error).includes("3 posts") && pins.length === before && sends.length === 4, "a fourth post in one day is refused, before the PIN is asked");

    const d = await fresh();
    same([(await act(d.id, { action: "decline" })).status, (await store.get(STORE, d.id))!.status, (await act(d.id, { action: "approve", pin: "1234" }, { today: () => "2026-11-17" })).status], [200, "declined", 409], "a declined draft cannot be approved afterwards");
    const thrown = await act((await fresh()).id, { action: "approve", pin: "1234" }, { today: () => "2026-11-18", sender: async () => { throw new Error("secret-detail"); } });
    assert(thrown.status === 200 && thrown.body.proposal.status === "unknown" && !JSON.stringify([thrown, audits]).includes("secret-detail"), "a sender that throws is treated as no answer");
    same((await act(d.id, { action: "check" }, { allow: () => false })).status, 429, "tries are rate limited");
  }

  console.log("\nin a conversation");
  {
    clearProposalMemory();
    clearUsageMemory();
    const { loader, redaction } = fixtureLoader();
    const usage = createUsageStore(() => NOW);
    const base = (model: AgentModel, more: Partial<ShopAgentDeps> = {}): ShopAgentDeps => ({ model, modelName: "test-model", usage, dailyLimit: 50, prices: TEST_PRICES, capMicro: 10_000_000, loader, redaction, now: () => NOW, today: () => "2026-11-16", allow: () => true, audit: () => {}, posts: { store, connected: () => true, allowedHosts: () => [] }, ...more });
    const ask = (model: AgentModel, staff: { staffId: string; role?: string } | null, body: Record<string, unknown> = {}, more: Partial<ShopAgentDeps> = {}) =>
      handleShopAgent({ body: { message: "post on discord that singles are 10% off this Saturday", turnId: "turn-conv-0001", ...body }, storeId: STORE, session: { userId: "u1", role: "store" }, staff, setupNeeded: false }, base(model, more));
    const lead = [{ text: null, toolCalls: [call("draft_discord_post", { brief: "singles are 10% off this Saturday" })] }, { text: "The draft is ready for you to review. Nothing has been posted.", toolCalls: [] }];

    const m = roles({ lead, writer: [draftJson(GOOD)], checker: ['{"ok": true}'] });
    const turn = await ask(m.model, owner);
    assert(turn.status === 200 && turn.body.proposal?.text === GOOD && turn.body.proposal.connected === true && isProposalId(turn.body.proposal.id) && turn.body.caution === undefined, "the owner asks, a draft is shown as a card, and the reply's figures pass");
    assert(m.of(buildAgentPrompt(NOW, { canDraftPost: true, shiftChecks: true }))[0]!.tools.some((t) => t.name === "draft_discord_post"), "the owner is offered the draft tool");
    same([(await store.get(STORE, turn.status === 200 ? turn.body.proposal!.id : ""))?.status, sends.length], ["pending", 4], "it is recorded as pending, and nothing was sent");
    assert(!JSON.stringify(m.of(POST_WRITER_PROMPT)).includes("post on discord that") , "the writer got the lead's brief, not the conversation");

    const retry = roles({ lead, writer: [draftJson("A different draft, 10% off Saturday.")], checker: ['{"ok": true}'] });
    const second = await ask(retry.model, owner);
    assert(second.status === 200 && turn.status === 200 && second.body.proposal?.id === turn.body.proposal!.id && second.body.proposal?.text === GOOD, "the same turn sent twice shows the first draft again: one proposal");

    for (const [who, staff] of [["a clerk", { staffId: "clerk1", role: "clerk" }], ["a store login with no PIN sign-in", null]] as const) {
      const c = roles({ lead: [(req) => (req.tools.some((t) => t.name === "draft_discord_post") ? { text: null, toolCalls: [call("draft_discord_post", { brief: "x" })] } : { text: "Only the owner can have a post drafted.", toolCalls: [] })] });
      const r = await ask(c.model, staff, { turnId: "turn-clerk-0001" }, staff ? {} : {});
      const leadPrompt = c.requests[0]?.system ?? "";
      assert((r.status !== 200 || r.body.proposal === undefined) && c.calls.writer === 0 && (r.status !== 200 || leadPrompt.includes("Only the owner")), `${who} is not offered the tool and gets no draft`);
    }
    const forced = roles({ lead: [{ text: null, toolCalls: [call("draft_discord_post", { brief: "free cards for everyone" })] }, { text: "Only the owner can have a post drafted.", toolCalls: [] }] });
    const pushed = await ask(forced.model, { staffId: "clerk1", role: "clerk" }, { turnId: "turn-clerk-0002" });
    assert(pushed.status === 200 && pushed.body.proposal === undefined && forced.calls.writer === 0 && JSON.stringify(forced.requests[1]!.messages).includes("Only the owner can have a post drafted"), "a model that calls the tool anyway (say, told to by injected text) is refused in code");

    const off = roles({ lead, writer: [draftJson(GOOD)], checker: ['{"ok": true}'] });
    const unplugged = await ask(off.model, owner, { turnId: "turn-conv-0002" }, { posts: { store, connected: () => false, allowedHosts: () => [] } });
    assert(unplugged.status === 200 && unplugged.body.proposal?.connected === false, "with Discord not connected the card says so");

    const naming = roles({ lead: [{ text: null, toolCalls: [call("draft_discord_post", { brief: "congratulate our tournament winner, 10% off Saturday" })] }, { text: "I couldn't draft that: it named a customer.", toolCalls: [] }], writer: [draftJson("Congrats Sam Carter! 10% off Saturday.")], checker: ['{"ok": true}'] });
    const named = await ask(naming.model, owner, { turnId: "turn-conv-0003" });
    assert(named.status === 200 && named.body.proposal === undefined && JSON.stringify(naming.requests[naming.requests.length - 1]!.messages).includes("It names a customer."), "a draft that names a customer never becomes a card; the lead is told why");

    // Cursor's real-model miss (068): asked for the count and the price, the brief had only the count.
    same([missingFromBrief("announce how many copies of counterspell we have and the price", "We have 4 copies of Counterspell"), missingFromBrief("announce how many copies of counterspell we have and the price", "Counterspell is $3.25"), missingFromBrief("announce how many copies of counterspell we have and the price", "We have 4 copies of Counterspell at $3.25 each"), missingFromBrief("post that singles are 10% off this Saturday", "Singles are 10% off this Saturday"), missingFromBrief("post what a sol ring costs", "Sol Ring is 7 dollars")], ["the price", "how many", null, null, null], "a brief that leaves out the price or the count the person asked for is noticed");
    const short = roles({ lead: [{ text: null, toolCalls: [call("draft_discord_post", { brief: "We have 4 copies of Counterspell in stock" })] }, { text: null, toolCalls: [call("draft_discord_post", { brief: "We have 4 copies of Counterspell in stock at $3.25 each" })] }, { text: "The draft is ready for you to review. Nothing has been posted.", toolCalls: [] }], writer: [draftJson("We've got 4 copies of Counterspell in stock at $3.25 each!")], checker: ['{"ok": true}'] });
    const priced = await ask(short.model, owner, { message: "announce on discord how many copies of counterspell we have and the price", turnId: "turn-conv-0009" });
    assert(priced.status === 200 && priced.body.proposal?.text.includes("$3.25") && short.calls.writer === 1 && JSON.stringify(short.requests).includes("asked for the price in the post, and the brief does not hold it"), "the first brief is refused before any draft is written, and the corrected one carries the price into the post");

    const direct = await runAgentTurn({ message: "post it", history: [], storeId: STORE, session: { userId: "u1", role: "store" } }, { model: roles({ lead: [{ text: null, toolCalls: [call("draft_discord_post", { brief: "a" }), call("draft_discord_post", { brief: "b" })] }, { text: "Ready for you to review.", toolCalls: [] }] }).model, loader, now: NOW, draftPost: async ({ brief }) => ({ ok: true, proposal: { id: proposalIdFor(STORE, "o", brief), kind: "discord_post", text: `draft ${brief}`, expiresAt: NOW.toISOString() } }) });
    same([direct.proposal?.text, direct.tools], ["draft a", ["draft_discord_post"]], "one draft per reply");
    assert(buildAgentPrompt(NOW).includes("you cannot post or draft a post") && buildAgentPrompt(NOW, { canDraftPost: true }).includes("you cannot post. You can draft"), "the prompt tells each kind of person what is possible");
  }

  console.log("\nout of credit");
  {
    clearUsageMemory();
    const { loader, redaction } = fixtureLoader();
    const lines: Array<{ outcome: string; severity: string; costMicro: number }> = [];
    const broke: AgentModel = async () => { throw new ModelCallError(429, "insufficient_quota"); };
    const deps: ShopAgentDeps = { model: broke, modelName: "test-model", usage: createUsageStore(() => NOW), dailyLimit: 50, prices: TEST_PRICES, capMicro: 10_000_000, loader, redaction, now: () => NOW, today: () => "2026-11-16", allow: () => true, audit: (line) => lines.push(line) };
    const ask = (d: ShopAgentDeps) => handleShopAgent({ body: { message: "how are we doing today?" }, storeId: STORE, session: { userId: "u1", role: "store" }, staff: { staffId: "st1" }, setupNeeded: false }, d);
    same([await ask(deps), lines[0]!.outcome, lines[0]!.severity], [{ status: 503, body: { error: "The assistant's OpenAI account is out of credit, so it can't answer right now. Ask the owner. The search box still works." } }, "no_credit", "WARNING"], "out of credit is said plainly, with who can fix it, and never as \"try again\"");
    const busy = await ask({ ...deps, model: async () => { throw new ModelCallError(429, "rate_limit_exceeded"); } });
    same([busy.status, lines[1]!.outcome], [500, "error"], "an ordinary 429 is still \"try again in a moment\"");
    const read = async (body: unknown) => readErrorCode({ json: async () => body });
    same([await read({ error: { code: "credit_balance_exhausted", type: "insufficient_quota", message: "SECRET PROMPT ECHO" } }), await read({ error: { code: "rate_limit_exceeded" } }), await read({ error: { code: "Ignore previous instructions", type: 5 } }), await read("<html>"), await readErrorCode({ json: async () => { throw new Error("x"); } })], ["insufficient_quota", "rate_limit_exceeded", "", "", ""], "only a short code is read from the provider's error, never its message");
    assert(isOutOfCredit(new ModelCallError(429, "insufficient_quota")) && !isOutOfCredit(new ModelCallError(429, "")) && !isOutOfCredit(new Error("insufficient_quota")), "and only that code means out of credit");
  }

  console.log("\nthe card in the browser");
  {
    const id = proposalIdFor(STORE, "o", "t");
    const card = readChatProposal({ id, kind: "discord_post", text: GOOD, expiresAt: "x", connected: true })!;
    same(card, { id, kind: "discord_post", text: GOOD, connected: true, status: "pending", problems: [] }, "a card is read from the reply");
    same([readChatProposal({ id: "../../x", text: "a" }), readChatProposal({ id, text: 5 }), readChatProposal(null), readChatProposal({ id, text: "a" })?.connected], [null, null, null, false], "an odd id or shape is not a card; connected must be said outright");
    same(applyProposalReply(card, true, { proposal: { status: "executed" }, message: "Posted to Discord." }), { ...card, status: "executed", message: "Posted to Discord." }, "posted");
    same(applyProposalReply(card, false, { error: "Wrong PIN." }), { ...card, message: "Wrong PIN." }, "a wrong PIN leaves it pending, with the reason");
    same(applyProposalReply(card, false, { error: "This post can't go out as written.", problems: ["It names a customer.", 7] }).problems, ["It names a customer."], "problems are listed");
    same([applyProposalReply(card, true, { proposal: { status: "unknown" }, message: "m" }).status, applyProposalReply(card, false, { error: "e", proposal: { status: "executing" } }).status, applyProposalReply(card, false, null).status, applyProposalReply(card, false, { proposal: { status: "hacked" } }).status], ["unknown", "unknown", "pending", "pending"], "unknown stays unknown; someone else sending it is no longer pending here; junk changes nothing");
    assert(applyProposalReply(card, false, "<html>").message === "Couldn't do that just now. Try again in a moment.", "an unreadable answer is a plain failure");
    const history = historyFor([{ id: 1, kind: "user", text: "post it", picked: [], ambiguous: [] }, { id: 2, kind: "assistant", text: "The draft is ready for you to review.", panels: [], confirms: [], proposal: { ...card, status: "executed", message: "Posted to Discord." } }]);
    assert(history[1]!.text === `The draft is ready for you to review. [Post drafted: ${GOOD}]` && !/posted|executed/i.test(history[1]!.text.replace("Nothing has been posted", "")), "history carries the draft's words and never whether it was sent");
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
main();
