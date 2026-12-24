import assert from "node:assert/strict";
import index from "../src/lib/inventory/sld-products.json";
import { buildSldIndex, enrichSld } from "../src/lib/inventory/sld-rainbow";
import {
  buildManualInventoryItem,
  manualListingChoices,
  manualListingLabel,
  resolveManualPrinting,
  inventoryPrintingName,
} from "../src/lib/inventory/manual-add";
import { inferInventoryFinish } from "../src/lib/inventory/inventory-finish-v1";
import {
  decideNewInventoryMatch,
  stockRowFromInventory,
} from "../src/lib/collectible-variant/match-new-stock";
import { nearestJustTcgVariantV1 } from "../src/lib/pricing/justtcg-client";

async function test() {
  let split = 0,
    single = 0;
  for (const [collectorNumber, [normal, rainbow]] of Object.entries(index)) {
    const hit = await enrichSld({
      setCode: "sld",
      collectorNumber,
      tcgplayerId: normal || rainbow,
      finishes: ["nonfoil", "foil"] as ("foil" | "nonfoil")[],
    });
    const choices = manualListingChoices(hit);
    if (!rainbow) {
      assert.equal(choices.length, 1);
      assert.equal(resolveManualPrinting("foil", hit).tcgplayerProductId, normal);
      continue;
    }
    assert.equal(choices.length, normal ? 2 : 1);
    const foil = resolveManualPrinting("foil", hit);
    assert.equal(foil.tcgplayerProductId, rainbow);
    assert.equal(manualListingLabel(hit, "foil"), "Rainbow Foil");
    if (normal) {
      assert.equal(resolveManualPrinting("nonfoil", hit).tcgplayerProductId, normal);
      assert.notEqual(normal, rainbow);
      split++;
    } else {
      assert.throws(() => resolveManualPrinting("nonfoil", hit));
      single++;
    }
  }
  assert(split >= 644 && single >= 94);
  const hit = await enrichSld({ setCode: "SLD", collectorNumber: "2195", tcgplayerId: "655509" });
  const rows = (["nonfoil", "foil"] as const).map((finish) => {
    const product = resolveManualPrinting(finish, hit);
    return buildManualInventoryItem({
      storeId: "fixture",
      displayName: inventoryPrintingName("Academy Manufactor", product.rainbow),
      setName: "Secret Lair Drop",
      cardNumber: "2195",
      condition: "NM",
      finish,
      quantity: 1,
      price: 1,
      tcgplayerProductId: product.tcgplayerProductId,
    });
  });
  const [base, foil] = rows;
  assert.equal(base.cardLinkKey, "655509-nm");
  assert.equal(foil.cardLinkKey, "655510-nm-f");
  assert.equal(foil.tcgplayerCondition, "Near Mint Foil");
  assert.equal(inferInventoryFinish(foil), "rainbow_foil");
  const incoming = {
    ...stockRowFromInventory(foil),
    storeId: "fixture",
    cardLinkKey: foil.cardLinkKey!,
  };
  assert.equal(
    decideNewInventoryMatch({ ...incoming, rows: [stockRowFromInventory(base)] }).action,
    "create"
  );
  assert.equal(
    decideNewInventoryMatch({ ...incoming, rows: rows.map(stockRowFromInventory) }).action,
    "increase"
  );
  const priced = {
    id: "foil",
    game: "magic",
    name: foil.displayName,
    variants: [{ id: "test", printing: "Foil", condition: "Near Mint", price: 15.75 }],
  };
  assert.equal(nearestJustTcgVariantV1(priced, foil.tcgplayerCondition!)?.price, 15.75);
  const other = { setCode: "abc", collectorNumber: "2195", tcgplayerId: "655509" };
  assert.equal(await enrichSld(other), other);
  const sample = (productId: number, name: string) => ({
    productId,
    name,
    groupId: 2576,
    extendedData: [{ name: "Number", value: "2195" }],
  });
  assert.deepEqual(buildSldIndex([sample(8, "A"), sample(9, "B (Rainbow Foil)")]), {});
  assert.deepEqual(buildSldIndex([sample(8, "A"), sample(29, "A (Rainbow Foil)")]), {
    "2195": ["8", "29"],
  });
  console.log(
    split +
      " split products and " +
      single +
      " standalone Rainbow Foils passed with distinct keys, matching and pricing."
  );
}
test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
