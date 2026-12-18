import { createHash } from "node:crypto";
import {
  combinedGoldenOracleText,
  type GoldenCatalogOracleCard,
} from "../../../scripts/lib/load-golden-catalog-index";
import { resolveCatalogRows } from "../deck-builder/resolve-catalog-rows";
import { isPlayableInCommanderFormat } from "../deck-builder/commander-format-legality-snapshot-v1";
import {
  getSemanticMapPoint,
  semanticMapArtifactsAvailable,
} from "../semantic-visualization/artifact-loader";
import { commanderPairProblemV1 } from "./commander-pair-v1";
import { checkEditableDeckLegalityV1 } from "./legality-v1";
import { rosterFromEditableDeck, type DeckRosterCardV1 } from "./deck-list-v1";
import { deckCommandersV1, type EditableDeckV1 } from "./types-v1";
import { diagnose, type Target } from "./workshop";
import { workshopPiece } from "./workshop-piece";

type Card = GoldenCatalogOracleCard;

async function calculate(deck: EditableDeckV1, rows: DeckRosterCardV1[]) {
  const lookup = await resolveCatalogRows(rows);
  if (!lookup || rows.some((r) => !lookup(r))) return null;
  const leaders = deckCommandersV1(deck).map((r) => lookup(r)!);
  const leaderFacts = (c: Card) => ({
    name: c.canonicalName,
    typeLine: c.typeLine,
    oracleText: combinedGoldenOracleText(c),
  });
  if (leaders.some((c) => !isPlayableInCommanderFormat(c))) return null;
  const legality = checkEditableDeckLegalityV1({
    deck,
    pairProblem:
      leaders.length === 2 ? commanderPairProblemV1(leaderFacts(leaders[0]), leaderFacts(leaders[1])) : null,
    lookup: (r) => {
      const c = lookup(r);
      return c
        ? {
            oracleId: c.oracleId,
            name: c.canonicalName,
            colorIdentity: c.colorIdentity ?? [],
            commanderLegal: isPlayableInCommanderFormat(c),
            isLand: /\bLand\b/.test(c.typeLine),
          }
        : null;
    },
  });
  if (!legality.commanderLegal) return null;
  let mapped = semanticMapArtifactsAvailable();
  const pieces = rows.map((row, i) => {
    const c = lookup(row)!;
    let roles: string[] = [];
    if (mapped)
      try {
        roles = getSemanticMapPoint(c.oracleId)?.derivedRoles ?? [];
      } catch {
        mapped = false;
      }
    return workshopPiece(c, row.name, row.cardKey, row.copies ?? 1, i < leaders.length, false, roles);
  });
  // Pair coverage and target change bracket warnings only, never Structure.
  return diagnose(pieces, (deck.bracket ?? 3) as Target, null).score;
}

// Hold only a digest and a number. Coalesce simultaneous requests while
// allowing edits, including partner/quantity changes, to bypass old scores.
const scores = new Map<string, { expires: number; result: Promise<number | null> }>();
export async function structureScore(deck: EditableDeckV1) {
  if (!deck.commander?.name) return null;
  const rows = rosterFromEditableDeck(deck);
  if (
    rows.some((r) => !r.name || !Number.isInteger(r.copies) || (r.copies ?? 0) < 1) ||
    rows.reduce((n, r) => n + (r.copies ?? 0), 0) !== 100
  )
    return null;
  const key = createHash("sha256")
    .update(
      JSON.stringify([
        deck.storeId,
        deck.storeSlug,
        deck.customerId,
        deck.deckId,
        deck.revision,
        deckCommandersV1(deck),
        rows,
      ]),
    )
    .digest("hex");
  const existing = scores.get(key);
  if (existing && existing.expires > Date.now()) return existing.result;
  if (scores.size >= 512) scores.delete(scores.keys().next().value!);
  const result = calculate(deck, rows);
  scores.set(key, { expires: Date.now() + 5 * 60_000, result });
  try {
    const score = await result;
    if (score === null && scores.get(key)?.result === result) scores.delete(key);
    return score;
  } catch (error) {
    if (scores.get(key)?.result === result) scores.delete(key);
    throw error;
  }
}
