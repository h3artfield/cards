/** Remix an existing card: its words on our card. Run: npx tsx scripts/test-token-remix.ts */
import assert from "node:assert/strict";
import { sanitizeTokenCardV1 } from "../src/lib/token-creator/design-v1";
import { remixArtPromptV1, remixCardFromSourceV1, TOKEN_REMIX_CHANGE_MAX_CHARS } from "../src/lib/token-creator/remix-card-v1";
import { defaultTokenCardV1 } from "../src/lib/token-creator/templates-v1";

const base = { ...defaultTokenCardV1("creature", "dragon_hoard"), subtitle: "Old Line" };
const bear = remixCardFromSourceV1(base, {
  name: "Grizzly Bears", mana_cost: "{1}{G}", type_line: "Creature — Bear", oracle_text: "", flavor_text: "Don't try to outrun one.", power: "2", toughness: "2", colors: ["G"],
  image_uris: { normal: "https://example.test/x.jpg" },
} as never)!;
assert.deepEqual([bear.name, bear.manaCost, bear.typeLine, bear.power, bear.toughness, bear.colors], ["Grizzly Bears", "{1}{G}", "Creature — Bear", "2", "2", ["G"]]);
assert.equal(bear.frame.style, base.frame.style, "the customer's look is kept");
assert.equal(bear.familyId, "dragon_hoard");
assert.ok(bear.pt.show);
assert.ok(!("subtitle" in bear), "an old second name line does not carry over");
assert.ok(!JSON.stringify(bear).includes("example.test"), "no image address is taken from the source");
assert.equal(sanitizeTokenCardV1(JSON.parse(JSON.stringify(bear)), bear).manaCost, "{1}{G}");

const bolt = remixCardFromSourceV1(bear, { name: "Lightning Bolt", mana_cost: "{R}", type_line: "Instant", oracle_text: "Lightning Bolt deals 3 damage to any target.", colors: ["R"] })!;
assert.deepEqual([bolt.name, bolt.manaCost, bolt.power, bolt.toughness, bolt.pt.show], ["Lightning Bolt", "{R}", "", "", false]);
const land = remixCardFromSourceV1(bolt, { name: "Forest", type_line: "Basic Land — Forest", oracle_text: "({T}: Add {G}.)" })!;
assert.ok(!("manaCost" in land), "a card with no cost has none");
const walker = remixCardFromSourceV1(base, { name: "Test Walker", type_line: "Legendary Planeswalker", loyalty: "4", colors: ["U", "Q", 7 as never] })!;
assert.deepEqual([walker.power, walker.pt.show, walker.colors], ["4", true, ["U"]]);
const twoFaced = remixCardFromSourceV1(base, { name: "Front // Back", card_faces: [{ name: "Front", mana_cost: "{2}{W}", type_line: "Creature — Human", power: "2", toughness: "3", colors: ["W"] }, { name: "Back" }] })!;
assert.deepEqual([twoFaced.name, twoFaced.manaCost, twoFaced.toughness], ["Front", "{2}{W}", "3"]);
assert.equal(remixCardFromSourceV1(base, null), null);
assert.equal(remixCardFromSourceV1(base, {}), null);
assert.equal(remixCardFromSourceV1(base, { name: 5 as never }), null);
const long = remixCardFromSourceV1(base, { name: "N".repeat(500), oracle_text: "x".repeat(5000) })!;
assert.ok(long.name.length <= 60 && long.rulesText.length <= 700);

assert.equal(remixArtPromptV1(bear, ""), "A new illustration of Grizzly Bears, Creature — Bear.");
assert.equal(remixArtPromptV1(bear, "  as a zombie\n monkey "), "A new illustration of Grizzly Bears, Creature — Bear, reimagined: as a zombie monkey");
assert.ok(remixArtPromptV1(bear, "z".repeat(5000)).length < TOKEN_REMIX_CHANGE_MAX_CHARS + 120);
console.log("token remix: all assertions passed");
