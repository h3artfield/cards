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
import {fitPrintIndex} from "./fit-print-index";
import {visualReview} from "./visual-library";
import { deckFit,selectedSets,withVision,type Brief } from "./deck-fit";
import { workshopPiece } from "./workshop-piece";
import { repairDeckIdentities,isDigitalOnly } from "./repair-identities-server";

type Card = GoldenCatalogOracleCard;

async function calculate(deck: EditableDeckV1, rows: DeckRosterCardV1[], brief?:Brief|null) {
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
  const report=diagnose(pieces,(brief?.table??deck.bracket??3) as Target,null);
  // The shelf checks alternatives for unassigned printings. An explicit set is already
  // on the saved printing. Never initiate external lookups from a header.
  const index=deck.fitBrief&&(deck.fitBrief.art||deck.fitBrief.sets||deck.fitBrief.mode==="artist")?
    await fitPrintIndex(deck.fitBrief,new Set(pieces.map(c=>c.name))):undefined;
  const visual=brief&&(brief.art||brief.mode==="palette"||brief.mode==="style")?
    visualReview([deck.commander,...(deck.partner?[deck.partner]:[]),...deck.cards.filter(c=>c.board==="mainboard")].map(c=>({
      name:c.name,oracleId:c.oracleId||undefined,id:c.printing?.scryfallId,set:c.printing?.setCode,number:c.printing?.collectorNumber})),brief):undefined;
  return {score:report.score,fit:deckFit(pieces,brief,selectedSets(deck,withVision(index,visual,brief??null)),report,deck.fitSuggestion)};
}

// Cache the scores by deck revision and active theme. Coalesce simultaneous requests while
// allowing edits, including partner/quantity changes, to bypass old scores.
const scores = new Map<string, { expires: number; result: ReturnType<typeof calculate> }>();
export async function structureScore(deck: EditableDeckV1){
  return (await deckScores(deck))?.score??null;
}
export async function deckScores(deck: EditableDeckV1, brief?:Brief|null) {
  if (!deck.commander?.name) return null;
  deck=repairDeckIdentities(deck).deck;
  if(deck.fitBrief!==undefined)brief=deck.fitBrief;
  const rows = rosterFromEditableDeck(deck);
  if (
    rows.some((r) => !r.name || isDigitalOnly(r.oracleId) || !Number.isInteger(r.copies) || (r.copies ?? 0) < 1) ||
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
        brief??null,
        deckCommandersV1(deck),
        deck.cards.filter(c=>c.board==="mainboard").map(c=>c.printing?.scryfallId),
        rows,
      ]),
    )
    .digest("hex");
  const existing = scores.get(key);
  if (existing && existing.expires > Date.now()) return existing.result;
  if (scores.size >= 512) scores.delete(scores.keys().next().value!);
  const result = calculate(deck, rows,brief);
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
