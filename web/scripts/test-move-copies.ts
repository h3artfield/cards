import { cardLinkKeyV1 } from "../src/lib/inventory/card-link-key";
import { ManualAddError } from "../src/lib/inventory/manual-add";
import { catalogSearchName, planCopyMove, priceForMovedPrinting, rowConditionEstimate, type CopyMoveInput } from "../src/lib/inventory/move-copies";
import { describeShelfChange } from "../src/lib/inventory/shelf-row-edit";
import { inventoryEffectiveQuantity, inventoryOnlineQuantity } from "../src/lib/inventory/status";
import type { InventoryItem } from "../src/lib/types";

let passed = 0;
let failed = 0;

function assert(cond: boolean, msg: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ ${msg}`);
  }
}

function throwsField(fn: () => unknown, field: string, msg: string) {
  try {
    fn();
    assert(false, msg);
  } catch (err) {
    assert(err instanceof ManualAddError && err.field === field, `${msg} (${err instanceof Error ? err.message : err})`);
  }
}

const NOW = "2026-11-18T20:00:00.000Z";

function row(over: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: "row-bolt-m10",
    storeId: "store-a",
    source: "manual",
    displayName: "Lightning Bolt",
    productName: "Lightning Bolt",
    category: "magic",
    setName: "Magic 2010",
    cardNumber: "146",
    tcgplayerProductId: "11111",
    cardLinkKey: cardLinkKeyV1("11111", "Near Mint")!,
    condition: "NM",
    tcgplayerCondition: "Near Mint",
    quantity: 6,
    quantityOnHand: 6,
    quantityAvailable: 6,
    listPrice: 2.5,
    purchasePrice: 1,
    shelfLocation: "Case 3",
    status: "on_hand",
    ...over,
  } as InventoryItem;
}

const ALPHA = { name: "Lightning Bolt", setName: "Limited Edition Alpha", cardNumber: "161", finish: "nonfoil" as const, tcgplayerProductId: "22222", scryfallId: "sf-alpha" };

function input(over: Partial<CopyMoveInput> = {}): CopyMoveInput {
  const source = over.source ?? row();
  return { source, inventory: [source], quantity: 1, printing: ALPHA, condition: "NM", id: "new-row", now: NOW, movedBy: "clerk@example.com", ...over };
}

console.log("one of six copies is really another printing");
{
  const plan = planCopyMove(input());
  assert(inventoryEffectiveQuantity(plan.source) === 5, "the line keeps 5");
  assert(!plan.merged && plan.target.id === "new-row", "no line for the right card yet: a new one");
  assert(inventoryEffectiveQuantity(plan.target) === 1, "it holds the 1 copy moved");
  assert(plan.target.setName === "Limited Edition Alpha" && plan.target.cardNumber === "161", "with the right set and number");
  assert(plan.target.cardLinkKey === cardLinkKeyV1("22222", "Near Mint"), "and the right card's QR code");
  assert(plan.target.listPrice === 2.5 && plan.target.purchasePrice === 1, "the copy keeps its price and cost");
  assert(plan.target.shelfLocation === "Case 3", "and stays where it sits on the shelf");
  const srcLog = plan.source.changeLog ?? [];
  assert(srcLog.some((c) => c.field === "quantity" && c.from === "6" && c.to === "5"), "the line's history shows Qty 6 → 5");
  assert(srcLog.some((c) => c.field === "moved" && describeShelfChange(c) === "1 moved to Lightning Bolt (Limited Edition Alpha #161)"), "and where the copy went");
  assert((plan.target.changeLog ?? []).some((c) => describeShelfChange(c) === "1 moved in from Lightning Bolt (Magic 2010 #146)"), "the new line says where it came from");
  assert(plan.warning === undefined, "no TCGplayer warning for a hand-added line");
}

console.log("the right card is already stocked");
{
  const existing = row({ id: "row-bolt-alpha", setName: "Limited Edition Alpha", cardNumber: "161", tcgplayerProductId: "22222", cardLinkKey: cardLinkKeyV1("22222", "Near Mint")!, quantity: 2, quantityOnHand: 2, quantityAvailable: 2, listPrice: 900, shelfLocation: "Case 1" });
  const source = row();
  const plan = planCopyMove(input({ source, inventory: [source, existing], quantity: 2 }));
  assert(plan.merged && plan.target.id === "row-bolt-alpha", "the copies join that line");
  assert(inventoryEffectiveQuantity(plan.target) === 4 && inventoryEffectiveQuantity(plan.source) === 4, "it has 4, the old line 4");
  assert(plan.target.listPrice === 900 && plan.target.shelfLocation === "Case 1", "it keeps its own price and location");
  assert((plan.target.changeLog ?? []).some((c) => c.field === "quantity" && c.from === "2" && c.to === "4"), "its history shows Qty 2 → 4");
}

console.log("refusals");
throwsField(() => planCopyMove(input({ printing: { ...ALPHA, tcgplayerProductId: "11111" } })), "printing", "the card the line already is");
throwsField(() => planCopyMove(input({ quantity: 7 })), "quantity", "more copies than the line has");
throwsField(() => planCopyMove(input({ quantity: 0 })), "quantity", "no copies");
throwsField(() => planCopyMove(input({ source: row({ source: "buyback" as never, quantity: undefined, quantityOnHand: undefined, quantityAvailable: undefined }) })), "source", "a one-off buyback single");
{
  const plan = planCopyMove(input({ printing: { ...ALPHA, tcgplayerProductId: "11111" }, condition: "LP" }));
  assert(plan.target.tcgplayerCondition === "Lightly Played", "the same printing in another condition is a different line, so it's allowed");
}

console.log("moving every copy");
{
  const plan = planCopyMove(input({ quantity: 6 }));
  assert(inventoryEffectiveQuantity(plan.source) === 0 && inventoryEffectiveQuantity(plan.target) === 6, "the old line goes to 0, the new one has all 6");
}

console.log("a line split between in store and online");
{
  const source = row({ quantityInStore: 4, quantityOnline: 2 });
  const plan = planCopyMove(input({ source }));
  assert(inventoryOnlineQuantity(plan.source) === 2 && plan.source.quantityInStore === 3, "the copy comes off in store, where it sits");
}

console.log("a line from TCGplayer");
{
  const plan = planCopyMove(input({ source: row({ source: "tcgplayer_import" }) }));
  assert(Boolean(plan.warning?.includes("next TCGplayer import")), "says to fix it on TCGplayer too");
}

console.log("condition of the line");
assert(rowConditionEstimate(row({ condition: undefined, tcgplayerCondition: "Lightly Played Foil" })) === "LP", "Lightly Played Foil reads as LP");
assert(rowConditionEstimate(row({ condition: undefined, tcgplayerCondition: "Odd wording" })) === "NM", "unknown wording falls back to NM");

console.log("searching the card database for the line's name");
assert(catalogSearchName("Aang and Katara (Borderless)") === "Aang and Katara", "drops TCGplayer's (Borderless)");
assert(catalogSearchName("Sol Ring [Foil Etched] (Showcase)") === "Sol Ring", "drops brackets and several tags");
assert(catalogSearchName("Lightning Bolt") === "Lightning Bolt", "a plain name stays the same");
assert(catalogSearchName("(Borderless)") === "(Borderless)", "never searches for nothing");

console.log("price follows the new printing");
assert(priceForMovedPrinting({ sourcePrice: 2.5, typedPrice: 2.5, quotedShelfPrice: 9 }) === 9, "the old line's price is replaced by the new printing's price");
assert(priceForMovedPrinting({ sourcePrice: 2.5, typedPrice: undefined, quotedShelfPrice: 9 }) === 9, "no typed price uses the quote");
assert(priceForMovedPrinting({ sourcePrice: 2.5, typedPrice: 4, quotedShelfPrice: 9 }) === 4, "a price typed by hand is kept");
assert(priceForMovedPrinting({ sourcePrice: 2.5, typedPrice: 2.5, quotedShelfPrice: null }) === 2.5, "no quote leaves the old price");

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
