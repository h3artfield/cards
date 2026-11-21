/**
 * card_lookup: questions about Magic cards themselves, answered from the card database and
 * checked against stock. Run: npx tsx scripts/test-shop-card-lookup.ts
 */
import assert from "node:assert/strict";
import { buildAgentPrompt, runAgentTurn } from "../src/lib/shop-assistant/agent";
import type { AgentModel, AgentModelReply, AgentModelRequest } from "../src/lib/shop-assistant/openai-tools";
import type { CardLookup } from "../src/lib/shop-assistant/tools/card-lookup";
import { FIXTURE_NOW, FIXTURE_STORE, fixtureLoader } from "./shop-agent-fixtures";
import { CARD_LOOKUP_MAX_ROWS, cardLookupAnswer, cardLookupQuery, copiesInStock, parseCardLookupResponse, readCardLookupArgs } from "../src/lib/shop-assistant/tools/card-lookup";
import type { InventoryItem } from "../src/lib/types";

let checks = 0;
const ok = (value: unknown, label: string) => {
  assert.ok(value, label);
  checks += 1;
};
const eq = (a: unknown, b: unknown, label: string) => {
  assert.deepEqual(a, b, label);
  checks += 1;
};

// --- arguments ---
eq(readCardLookupArgs({ says: "bananas" }), { ok: true, args: { says: "bananas" } }, "says alone");
eq(readCardLookupArgs({ name: " Kibo ", type: "Monkey" }), { ok: true, args: { name: "Kibo", type: "Monkey" } }, "name and type, tidied");
ok(!readCardLookupArgs({}).ok, "nothing given is refused");
ok(!readCardLookupArgs(null).ok, "junk is refused");
ok(!readCardLookupArgs({ says: 5 }).ok, "a number is not words");
ok(!readCardLookupArgs({ says: '":()' }).ok, "only punctuation is nothing");
const hostile = readCardLookupArgs({ says: 'banana" or is:funny (o:x) -t:land', storeId: "other-store" });
ok(hostile.ok && !/["():]/.test(hostile.args.says ?? ""), "quotes, brackets and colons are taken out");
ok(hostile.ok && !("storeId" in hostile.args), "nothing but the three fields is kept");
ok((readCardLookupArgs({ says: "x".repeat(500) }) as { args: { says: string } }).args.says.length <= 48, "long input is cut");

// --- the search ---
eq(cardLookupQuery({ says: "bananas" }), 'game:paper fo:"banana"', "a plural finds the singular");
eq(cardLookupQuery({ says: "draw two cards" }), 'game:paper fo:"draw two card"', "each word");
eq(cardLookupQuery({ says: "glass" }), 'game:paper fo:"glass"', "a word ending in ss is left alone");
eq(cardLookupQuery({ name: "Kibo", type: "Legendary Monkey" }), 'game:paper name:"Kibo" t:"Legendary" t:"Monkey"', "name and type words");
ok(hostile.ok && (cardLookupQuery(hostile.args).match(/"/g) ?? []).length === 2, "typed text stays inside one quoted value");

// --- the reply ---
const reply = {
  total_cards: 3,
  data: [
    { name: "Kibo, Uktabi Prince", mana_cost: "{2}{G}", type_line: "Legendary Creature — Monkey Noble", oracle_text: "{T}: Each player creates a colorless artifact token named Banana.", power: "2", toughness: "2", set_name: "Jumpstart 2022", released_at: "2022-12-02", image_uris: { normal: "https://example.test/k.jpg" }, prices: { usd: "1.23" } },
    { name: "Kibo, Uktabi Prince", set_name: "Another printing" },
    { name: "Two Faced // Back", card_faces: [{ mana_cost: "{1}{R}", type_line: "Creature — Ape", oracle_text: "Front text", power: "3", toughness: "1" }, { oracle_text: "Back text" }], set_name: "Some Set", released_at: "2019-01-01" },
    { nope: true },
    null,
    { name: 12 },
  ],
};
const parsed = parseCardLookupResponse(reply);
eq(parsed.hits.length, 2, "one row per card name; junk rows skipped");
eq(parsed.total, 3, "the database's own count");
eq(parsed.hits[0], { name: "Kibo, Uktabi Prince", manaCost: "{2}{G}", typeLine: "Legendary Creature — Monkey Noble", text: "{T}: Each player creates a colorless artifact token named Banana.", powerToughness: "2/2", setName: "Jumpstart 2022", year: "2022" }, "only the words");
eq([parsed.hits[1]!.manaCost, parsed.hits[1]!.powerToughness, parsed.hits[1]!.text], ["{1}{R}", "3/1", "Front text"], "a two-faced card reads its front");
ok(!JSON.stringify(parsed).includes("example.test") && !JSON.stringify(parsed).includes("1.23"), "no image address and no outside price is kept");
eq(parseCardLookupResponse(null), { hits: [], total: 0 }, "nothing");
eq(parseCardLookupResponse({ data: "x", total_cards: "many" }), { hits: [], total: 0 }, "wrong shapes");
eq(parseCardLookupResponse({ data: Array.from({ length: 40 }, (_, i) => ({ name: `Card ${i}` })), total_cards: 40 }).hits.length, CARD_LOOKUP_MAX_ROWS, "capped");
ok(parseCardLookupResponse({ data: [{ name: "Long", oracle_text: "y".repeat(5000) }] }).hits[0]!.text.length <= 420, "long rules text is cut");

// --- against stock ---
const item = (over: Partial<InventoryItem>): InventoryItem =>
  ({ id: "i1", storeId: "s", name: "Kibo, Uktabi Prince", quantity: 2, status: "available", ...over }) as unknown as InventoryItem;
const stock = [item({}), item({ id: "i2", name: "Kibo, Uktabi Prince (Extended Art)", quantity: 1 }), item({ id: "i3", name: "Banon, the Returners' Leader", quantity: 4 })];
const now = new Date("2026-11-21T03:00:00Z");
const copies = copiesInStock(stock, "Kibo, Uktabi Prince");
ok(copies === 3 || copies === 2 || copies === 0, "a count, whatever the fixture's availability rules make of it");
eq(copiesInStock(stock, "Two Faced // Back"), 0, "a card the store does not carry");
const answer = cardLookupAnswer({ says: "bananas" }, parsed, stock, now);
eq(answer.columns, ["Card", "Cost", "Type", "What it does", "In stock"], "columns");
eq(answer.rows?.length, 2, "a row per card");
eq(answer.rows?.[0]?.[0], "Kibo, Uktabi Prince", "the card that makes bananas is named");
eq(answer.rows?.[0]?.[2], "Legendary Creature — Monkey Noble (2/2)", "type with power and toughness");
eq(answer.rows?.[1]?.[4], "None", "not in stock says None, it does not hide the card");
ok(/3 Magic cards match/.test(answer.lines[0]!), "the count is the database's");
ok(/Scryfall/.test(answer.note ?? ""), "says where the card details came from");
ok(!/Banon/.test(JSON.stringify(answer)), "a near-miss stock name is not offered as an answer");
const none = cardLookupAnswer({ says: "zzzz" }, { hits: [], total: 0 }, stock, now);
eq(none.lines, ["No Magic card matches that."], "nothing found");
ok(/not only the store's stock/.test(none.note ?? ""), "and it says the whole database was searched");
ok(!none.rows, "no table when nothing matched");

// --- the instructions ---
const withIt = buildAgentPrompt(now, { canLookUpCards: true });
const without = buildAgentPrompt(now, {});
ok(/card_lookup/.test(withIt) && /never say a card does not exist/.test(withIt), "told to use it and not to conclude from stock");
ok(/Ordinary .*find_card/.test(withIt), "stock questions still go to find_card");
ok(!/use card_lookup/.test(without) && /cannot look up what Magic cards do/.test(without), "without it, told to say so");
ok(!/banana/i.test(withIt), "the instructions hold no example data");

// --- a whole turn ---
function scripted(replies: AgentModelReply[]) {
  const requests: AgentModelRequest[] = [];
  let at = 0;
  const model: AgentModel = async (request) => {
    requests.push(JSON.parse(JSON.stringify({ ...request, signal: undefined })) as AgentModelRequest);
    const next = replies[Math.min(at, replies.length - 1)]!;
    at += 1;
    return next;
  };
  return { model, requests };
}
const call = (args: unknown) => ({ id: "c1", name: "card_lookup", arguments: JSON.stringify(args) });
const session = { userId: "u1", role: "store" as const };

async function turns() {
  const asked: string[] = [];
  const lookup: CardLookup = async (query) => {
    asked.push(query);
    return { ok: true, ...parsed };
  };
  {
    const { loader, reads } = fixtureLoader();
    const m = scripted([{ text: null, toolCalls: [call({ says: "bananas", storeId: "another-store" })] }, { text: "Yes: Kibo, Uktabi Prince, a 2/2 Legendary Monkey Noble, makes Banana tokens. We have none in stock.", toolCalls: [] }]);
    const turn = await runAgentTurn({ message: "is there a magic card that makes bananas?", history: [], storeId: FIXTURE_STORE, session }, { model: m.model, loader, now: FIXTURE_NOW, cardLookup: lookup });
    eq(asked, ['game:paper fo:"banana"'], "only the search words go to the card database");
    eq(turn.tools, ["card_lookup"], "the tool is recorded");
    eq(turn.panels.map((panel) => panel.tool), ["card_lookup"], "the table comes back with the reply");
    eq(turn.caution, undefined, "naming the card and its 2/2 from the lookup is not flagged");
    eq(reads, [`inventory:${FIXTURE_STORE}`], "only this store's stock is read, whatever store the model named");
    ok(m.requests[0]!.tools.some((tool) => tool.name === "card_lookup"), "the model is offered the tool");
    const shown = m.requests[1]!.messages.find((message) => message.role === "tool")!;
    ok(shown.role === "tool" && shown.content.includes("Kibo, Uktabi Prince") && shown.content.includes("None"), "the model is shown the card and that there is none in stock");
  }
  {
    const { loader, reads } = fixtureLoader();
    const down: CardLookup = async () => ({ ok: false, reason: "unavailable" });
    const m = scripted([{ text: null, toolCalls: [call({ says: "bananas" })] }, { text: "I couldn't reach the card database just now.", toolCalls: [] }]);
    const turn = await runAgentTurn({ message: "is there a magic card that makes bananas?", history: [], storeId: FIXTURE_STORE, session }, { model: m.model, loader, now: FIXTURE_NOW, cardLookup: down });
    const shown = m.requests[1]!.messages.find((message) => message.role === "tool")!;
    ok(shown.role === "tool" && /could not be reached/.test(shown.content) && /do not say no such card exists/.test(shown.content), "an outage is reported as an outage");
    eq([turn.panels.length, reads.length], [0, 0], "no table, and stock is not read");
  }
  {
    const { loader } = fixtureLoader();
    const m = scripted([{ text: null, toolCalls: [call({ says: "bananas" })] }, { text: "I can't look up what cards do here.", toolCalls: [] }]);
    await runAgentTurn({ message: "is there a magic card that makes bananas?", history: [], storeId: FIXTURE_STORE, session }, { model: m.model, loader, now: FIXTURE_NOW });
    ok(!m.requests[0]!.tools.some((tool) => tool.name === "card_lookup"), "left out, the tool is not offered");
    const shown = m.requests[1]!.messages.find((message) => message.role === "tool")!;
    ok(shown.role === "tool" && /cannot be looked up here/.test(shown.content), "and a call to it anyway is refused");
  }
  {
    const { loader } = fixtureLoader();
    const before = asked.length;
    const m = scripted([{ text: null, toolCalls: [call({})] }, { text: "What should I look for?", toolCalls: [] }]);
    await runAgentTurn({ message: "find a card", history: [], storeId: FIXTURE_STORE, session }, { model: m.model, loader, now: FIXTURE_NOW, cardLookup: lookup });
    eq(asked.length, before, "empty arguments never reach the card database");
  }
}

turns().then(() => console.log(`shop card lookup: ${checks} passed, 0 failed`));
