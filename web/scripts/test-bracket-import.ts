import assert from "node:assert/strict";
import { bracketImport } from "../src/lib/professor-deck-editor/bracket-import";
import { POST } from "../src/app/api/store/[slug]/professor/bracket/route";
import { NextRequest } from "next/server";

const original = "[Commander]\n1 Fynn, the Fangbearer\n[Main]\n1x Sol Ring (CMM) 396\n98 Forest\nSB: 1 Armageddon\nSideboard\n1 Ancient Tomb";
const deck = bracketImport(original);
assert.equal(deck.commander, "Fynn, the Fangbearer");
assert.deepEqual(deck.cards, [{ name: "Sol Ring", copies: 1 }, { name: "Forest", copies: 98 }]);
assert.equal(deck.count, 100);
assert.equal(deck.error, "");
assert.deepEqual(bracketImport(deck.decklist), deck);
assert.deepEqual(bracketImport("1 Fynn, the Fangbearer\n1 Sol Ring\n98 Forest", deck.commander), { ...deck, fromList: false });
assert.deepEqual(bracketImport("1 Fynn, the Fangbearer *CMDR*\n1 Sol Ring\n98 Forest", "Other"), deck);
assert.ok(bracketImport("2 Fynn, the Fangbearer\n98 Forest", deck.commander).error);
assert.ok(bracketImport("99 Forest").error);
assert.ok(bracketImport("100 Forest", deck.commander).error);
assert.ok(bracketImport("<xml />", deck.commander).error);
const pair = bracketImport("Commanders\nTymna the Weaver\nKraum, Ludevic's Opus\nDeck\n98 Island");
assert.equal(pair.count, 100);
assert.equal(pair.partner, "Kraum, Ludevic's Opus");
assert.deepEqual(bracketImport(pair.decklist), pair);
async function check(input: ReturnType<typeof bracketImport>) {
  const req = new NextRequest("http://example.test/api/store/demo/professor/bracket", {
    method: "POST", body: JSON.stringify(input),
  });
  const res = await POST(req, { params: Promise.resolve({ slug: "demo" }) });
  assert.equal(res.status, 200);
  return res.json();
}
async function run() {
  const full = await check(deck);
  assert.equal(full.bracket.assignedBracket, 2);
  assert.deepEqual(full.unresolved, []);
  const partner = await check(pair);
  assert.deepEqual(partner.unresolved, []);
  const partial = await check(bracketImport("1 Ancient Tomb\n1 Imaginary Bear of Testing", deck.commander));
  assert.equal(partial.provisional, true);
  assert.deepEqual(partial.unresolved, ["Imaginary Bear of Testing"]);
  assert.equal(partial.bracket.assignedBracket, 4);
  console.log("PASS standalone bracket import, commander, partner, sections, copies, provisional report and fast mana");
}
run().catch((e) => { console.error(e); process.exitCode = 1; });
