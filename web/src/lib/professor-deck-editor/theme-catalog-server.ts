import {
  getCommanderSearchCatalogRuntime,
  isPaperEligibleCommanderNameFast,
} from "@/lib/deck-synthesis/professor-commander-search-catalog-v1";
import { isPlayableInCommanderFormat } from "@/lib/deck-builder/commander-format-legality-snapshot-v1";
import { paperMetaForOracle } from "../../../scripts/lib/load-deck-resolution-catalog";
import { popular } from "@/lib/professor-deck-editor/affinity-server";

import { getDeckResolutionCatalogRuntime } from "@/lib/deck-synthesis/professor-brew-catalog-runtime-v1";
import type { ThemeCard } from "./retheme";
// Key only on the two public catalog instances. Account and store data
// must never enter this cache. A refreshed catalog produces a fresh pool.
let cached: {catalog:object;commanders:object;rows:ThemeCard[]} | undefined;
export async function themeCatalog() {
  const [catalog, commanders] = await Promise.all([
    getDeckResolutionCatalogRuntime(),
    getCommanderSearchCatalogRuntime(),
  ]);
  if(cached?.catalog===catalog&&cached.commanders===commanders)return cached.rows.slice();
  const rows: ThemeCard[] = [];
  for (const c of catalog.byOracleId.values()) {
    if (
      !c.typeLine ||
      !isPlayableInCommanderFormat(c) ||
      !paperMetaForOracle(catalog, c.oracleId).paperEligible
    )
      continue;
    rows.push({
      id: c.oracleId,
      name: c.canonicalName,
      types: c.typeLine.split(" //")[0],
      text: c.cardFaces?.[0]?.oracleText ?? c.oracleText ?? "",
      mv: c.manaValue ?? c.cmc,
      ci: c.colorIdentity,
      produces: c.producedMana,
      cost: c.cardFaces?.[0]?.manaCost || c.manaCost,
      ...(c.layout==="modal_dfc"&&/\bLand\b/.test(c.cardFaces?.[1]?.typeLine??"")?
        {landType:c.cardFaces?.[1]?.typeLine,landText:c.cardFaces?.[1]?.oracleText}:{}),
      power: c.cardFaces?.[0]?.power ?? c.power,
      toughness: c.cardFaces?.[0]?.toughness ?? c.toughness,
      pop: popular(c.oracleId),
      canLead: isPaperEligibleCommanderNameFast(commanders, c.canonicalName),
    });
  }
  cached={catalog,commanders,rows};
  return rows.slice();
}
