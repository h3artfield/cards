import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { parseOracleCardFromBulk } from "./golden-catalog/parse-oracle-card";
import type { GoldenCatalogOracleCard } from "./golden-catalog/schemas";
import type { DeckResolutionCatalog, PaperIdentityMeta } from "../../../scripts/lib/load-deck-resolution-catalog";
import { goldenOracleTextHash } from "../../../scripts/lib/load-golden-catalog-index";
import { registerCatalogNameAliases } from "../commander-strategy/resolve-catalog-card-by-name";

type Population = {
  version: string;
  query: string;
  paper: Set<string>;
  commanders: Map<string, GoldenCatalogOracleCard>;
  supplemental: Map<string, GoldenCatalogOracleCard>;
};
let cached: Population | undefined;

/** Frozen public Scryfall results, refreshed with scripts/refresh-paper-commanders.mjs.
 * Each Oracle ID needs only one paper printing. Pair-only Backgrounds are in
 * is:commander and remain available for pairing, never as a standalone leader. */
export function paperCatalog(): Population {
  if (cached) return cached;
  const path = "data/milestones/catalog-shadow/professor-v2-paper.gz";
  const file = existsSync(resolve(path)) ? resolve(path) : resolve("web", path);
  const { version, query, paper, cards, extra } = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as {
    version: string; query: string; paper: string[]; cards: Record<string, unknown>[];
    extra: Record<string, unknown>[];
  };
  const parse = (rows: Record<string, unknown>[]) => new Map(rows.map(row => {
    const card = parseOracleCardFromBulk(row, { bulkUpdatedAt: version });
    if (!card || card.legalities.commander !== "legal" || !card.games?.includes("paper"))
      throw Error("Invalid paper snapshot row");
    card.updatedAt = version;
    card.printingIds = [String(row.id)];
    return [card.oracleId, card] as const;
  }));
  return cached = { version, query, paper: new Set(paper), commanders: parse(cards), supplemental: parse(extra) };
}

export function commanderPaperMeta(): PaperIdentityMeta {
  return { paperEligible: true, hasPaperPrinting: true, paperPopulationFrame: "PAPER" };
}

/** Supplement the Professor's working index only. Historical audits retain the
 * raw index. This never writes to Firestore or replaces printing ownership. */
export function reconcileProfessorCommanders(catalog: DeckResolutionCatalog) {
  const {commanders,supplemental,version} = paperCatalog();
  for (const [id, card] of [...commanders, ...supplemental]) {
    const existing = catalog.byOracleId.get(id);
    if (!existing) {
      catalog.byOracleId.set(id, card);
      const hash = goldenOracleTextHash(card.oracleText);
      catalog.byOracleTextHash.set(hash,[...(catalog.byOracleTextHash.get(hash) ?? []),card]);
      registerCatalogNameAliases(card, catalog.byNormalizedName);
    } else if ((existing.evidence?.bulkUpdatedAt ?? "") <= version) {
      existing.commanderClassification = card.commanderClassification;
      existing.commanderEligibility = card.commanderEligibility;
      existing.commanderEligibilityVersion = card.commanderEligibilityVersion;
      existing.legalities = {...existing.legalities, commander: card.legalities.commander};
      existing.cardFaces ??= card.cardFaces;
      existing.power ??= card.cardFaces?.[0]?.power;
      existing.toughness ??= card.cardFaces?.[0]?.toughness;
    }
    const meta = catalog.paperByOracleId.get(id);
    if (!meta?.paperEligible) catalog.paperByOracleId.set(id, commanderPaperMeta());
  }
  catalog.cardCount = catalog.byOracleId.size;
  return catalog;
}
