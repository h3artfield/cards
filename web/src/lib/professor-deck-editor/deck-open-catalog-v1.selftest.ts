import assert from "node:assert/strict";
import { lookupGoldenByName } from "../../../scripts/lib/load-golden-catalog-index";
import {
  deckOpenCatalogKeysV1,
  indexDeckOpenCardsV1,
} from "./deck-open-catalog-v1";
import type { EditableDeckV1 } from "./types-v1";
import type { GoldenCatalogOracleCard } from "../deck-builder/golden-catalog/schemas";

const deck = {
  commander: { oracleId: "cmd", name: "Delney, Streetwise Lookout", colorIdentity: ["W"] },
  cards: [
    { name: "Plains", oracleId: null },
    { name: "Delney, Streetwise Lookout // Delney, Streetwise Lookout", oracleId: null },
  ],
} as unknown as EditableDeckV1;

const keys = deckOpenCatalogKeysV1(deck, ["Sol Ring"]);
assert.deepEqual(keys.oracleIds, ["cmd"]);
assert.ok(keys.names.includes("Plains"));
assert.ok(keys.names.includes("Sol Ring"));
assert.ok(keys.names.includes("Delney, Streetwise Lookout"));

const card = {
  id: "cmd",
  oracleId: "cmd",
  canonicalName: "Delney, Streetwise Lookout",
  normalizedName: "delneystreetwiselookout",
} as GoldenCatalogOracleCard;
const catalog = indexDeckOpenCardsV1([card]);
assert.equal(lookupGoldenByName(catalog, "Delney, Streetwise Lookout")?.oracleId, "cmd");
assert.equal(catalog.cardCount, 1);

console.log("deck-open-catalog-v1 selftest ok");
