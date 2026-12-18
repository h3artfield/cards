import type { DeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import type { SolDirectedBuildJobViewV111 } from "../deck-synthesis/professor-sol-directed-build-types-v1-1-1";
import { resolveEditorCardFromCatalogV1 } from "./catalog-lookup-v1";
import { applyDeckEditOpsV1, type DeckEditOpV1 } from "./ops-v1";
import {
  isBasicLandNameV1,
  normalizeDeckCardNameV1,
  type EditableDeckV1,
  type DeckProfessorReviewV1,
} from "./types-v1";

export type ReviewProgress = DeckProfessorReviewV1 & { appliedSwapIndices?: number[] };
type Request = { buildId: string; revision: number; reviewRevision: number; cut: string; add: string };
const key = (name: string) => normalizeDeckCardNameV1(name).split(" // ")[0];
function inventory(cards: Array<{ name: string; copies: number }>) {
  const counts = new Map<string, number>();
  for (const c of cards) counts.set(key(c.name), (counts.get(key(c.name)) ?? 0) + c.copies);
  return counts;
}
function sameCounts(a: Map<string, number>, b: Map<string, number>) {
  return a.size === b.size && [...a].every(([name, n]) => b.get(name) === n);
}
function change(counts: Map<string, number>, cut: string, add: string) {
  const n = counts.get(key(cut));
  if (!n || key(cut) === key(add)) return false;
  if (n === 1) counts.delete(key(cut));
  else counts.set(key(cut), n - 1);
  counts.set(key(add), (counts.get(key(add)) ?? 0) + 1);
  return true;
}

export function prepareReviewSwap(
  deck: EditableDeckV1,
  view: SolDirectedBuildJobViewV111 | null,
  request: Request,
  catalog: DeckResolutionCatalog,
) {
  const stale = {
    error: "This deck or review changed. Refresh the deck and request a new review if needed.",
    status: 409,
  } as const;
  const stamp: ReviewProgress | null | undefined = deck.professorReview;
  if (
    !view?.result ||
    !stamp ||
    stamp.status !== "complete" ||
    stamp.buildId !== request.buildId ||
    stamp.atRevision !== request.reviewRevision ||
    deck.revision !== request.revision ||
    deck.partner
  )
    return stale;
  const { job, result } = view;
  if (
    job.userId !== deck.customerId ||
    job.storeId !== deck.storeId ||
    job.storeSlug !== deck.storeSlug ||
    job.userInputs.sourceDeckId !== deck.deckId ||
    job.userInputs.mode !== "review" ||
    job.commanderOracleId !== deck.commander.oracleId ||
    job.status !== "COMPLETE" ||
    result.status !== "COMPLETE" ||
    result.buildId !== stamp.buildId ||
    job.buildId !== stamp.buildId ||
    !job.userInputs.importedCards?.length
  )
    return stale;
  const swaps = result.suggestedSwaps ?? [];
  const prior = stamp.appliedSwapIndices ?? [];
  const index = swaps.findIndex((s) => s.cut.trim() === request.cut && s.add.trim() === request.add);
  if (index < 0) return { error: "Choose a swap from the saved Professor review.", status: 422 } as const;
  if (
    prior.includes(index) ||
    new Set(prior).size !== prior.length ||
    stamp.atRevision + prior.length !== deck.revision
  )
    return stale;
  // Reproduce only changes this owner applied from this review, in selection order.
  const expected = inventory(job.userInputs.importedCards);
  for (const i of prior) {
    const s = swaps[i];
    if (!s || !change(expected, s.cut, s.add)) return stale;
  }
  const main = (d: EditableDeckV1) => d.cards.filter((c) => c.board === "mainboard");
  if (!sameCounts(expected, inventory(main(deck))) || !change(expected, request.cut, request.add))
    return stale;
  const cuts = main(deck).filter((c) => key(c.name) === key(request.cut));
  if (cuts.length !== 1) return stale;
  const cut = cuts[0];
  const add = resolveEditorCardFromCatalogV1({ catalog, name: request.add });
  const row = add?.oracleId ? catalog.byOracleId.get(add.oracleId) : undefined;
  if (
    !add ||
    !row ||
    !add.commanderLegal ||
    !catalog.paperByOracleId.get(row.oracleId)?.paperEligible ||
    ["token", "emblem", "art_series", "double_faced_token"].includes(row.layout ?? "") ||
    !/\b(?:artifact|battle|creature|enchantment|instant|land|planeswalker|sorcery)\b/i.test(
      row.typeLine?.split(/—|\/\//)[0] ?? "",
    ) ||
    row.oracleId === deck.commander.oracleId ||
    key(add.name) === key(deck.commander.name) ||
    add.colorIdentity.some((c) => !deck.commander.colorIdentity.includes(c))
  )
    return {
      error: "The suggested addition is unavailable or illegal in this Commander deck.",
      status: 422,
    } as const;
  const matches = deck.cards.filter((c) => c.oracleId === row.oracleId || key(c.name) === key(add.name));
  const existing = matches[0];
  if (
    matches.length > 1 ||
    (existing?.oracleId && existing.oracleId !== row.oracleId) ||
    (existing?.board === "mainboard" && !isBasicLandNameV1(add.name)) ||
    (existing && existing.board !== "mainboard" && existing.copies !== 1)
  )
    return stale;
  const ops: DeckEditOpV1[] = [
    cut.copies > 1
      ? { op: "setCopies", cardKey: cut.cardKey, copies: cut.copies - 1 }
      : { op: "moveCard", cardKey: cut.cardKey, board: "cut" },
    !existing
      ? { op: "addCard", name: add.name, oracleId: add.oracleId, isLand: add.isLand, board: "mainboard" }
      : existing.board === "mainboard"
        ? { op: "setCopies", cardKey: existing.cardKey, copies: existing.copies + 1 }
        : { op: "moveCard", cardKey: existing.cardKey, board: "mainboard" },
  ];
  const dry = applyDeckEditOpsV1({ deck, ops, now: new Date().toISOString() });
  if (dry.rejected.length || dry.applied !== 2 || !sameCounts(expected, inventory(main(dry.deck))))
    return stale;
  return {
    ops,
    reviewSwap: {
      buildId: stamp.buildId,
      atRevision: stamp.atRevision,
      index,
      storeId: deck.storeId,
      storeSlug: deck.storeSlug,
    },
  };
}
