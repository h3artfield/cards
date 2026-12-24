/**
 * Remove duplicate nonbasics and backfill slots from the candidate pool.
 */
import { evaluateSingletonPool, isBasicLandName } from "./professor-commander-legality-v4-9-v1";
import { normalizeCardNameForMatch } from "./professor-card-name-match-client-v4-15-1-v1";
import type {
  CanonicalCardFactsV11,
  LandPoolV11,
  RetrievalContractV11,
  SolDirectedConstructedDeckV11,
  SolDirectedSelectedNonlandV11,
} from "./professor-sol-directed-types-v1-1";
import { repairSolDirectedConstructedDeckCountsV111 } from "./professor-sol-directed-deck-count-repair-v1-1-1";
import { commanderDemands, returnsCreatures } from "./professor-engine-evidence";

export const PROFESSOR_SOL_DIRECTED_DECK_SINGLETON_REPAIR_V1_1_1_VERSION =
  "professor-sol-directed-deck-singleton-repair-v1-1-1";

function mergeLandRows(
  lands: SolDirectedConstructedDeckV11["lands"],
): SolDirectedConstructedDeckV11["lands"] {
  const merged = new Map<string, { name: string; copies: number }>();
  for (const land of lands) {
    const key = normalizeCardNameForMatch(land.name);
    const existing = merged.get(key);
    if (existing) existing.copies += land.copies;
    else merged.set(key, { name: land.name.trim(), copies: land.copies });
  }
  return [...merged.values()];
}

function deckSingletonNames(deck: SolDirectedConstructedDeckV11): string[] {
  const landNames = deck.lands.flatMap((land) => Array.from({ length: land.copies }, () => land.name));
  return [...deck.nonlands.map((card) => card.name), ...landNames];
}

function pickReplacementNonland(args: {
  deck: SolDirectedConstructedDeckV11;
  candidateDictionary: Record<string, CanonicalCardFactsV11>;
  removed: SolDirectedSelectedNonlandV11;
}): SolDirectedSelectedNonlandV11 | null {
  const inDeck = new Set(args.deck.nonlands.map((card) => normalizeCardNameForMatch(card.name)));
  const role=args.removed.primaryArchitectRequirement;
  const source=args.candidateDictionary[args.removed.oracleId];
  const body=source && commanderDemands(args.deck.commander).filter(d=>d.accepts(source));
  const dictionary=Object.values(args.candidateDictionary);
  const pooled=dictionary.some(c=>c.retrievedFor?.length);
  const score=(c:CanonicalCardFactsV11) =>
    45*Number(c.retrievedFor?.includes(role)??false) +
    (/recover|rebuild|reanimat|recurs/i.test(role) && returnsCreatures(c)
      ? (/to the battlefield|copy of (?:target|a) creature card/i.test(c.oracleText) ? 50 : 35)
      : 0) +
    20*Number(body?.some(d=>d.accepts(c))??false) +
    5*(source?.semanticFunctions??[]).filter(f=>c.semanticFunctions.includes(f)).length -
    (c.manaValue??10) - Math.min(10,c.priceUsd??1);
  const candidates = dictionary
    .filter(c=>!c.isLand && c.commanderLegal && (!pooled||c.retrievedFor?.length) &&
      c.name!==args.deck.commander.name && !inDeck.has(normalizeCardNameForMatch(c.name)))
    .sort((a,b)=>score(b)-score(a)||a.name.localeCompare(b.name));

  const facts = candidates[0];
  if (!facts) return null;

  return {
    oracleId: facts.oracleId,
    name: facts.name,
    typeLine: facts.typeLine,
    primaryArchitectRequirement: role?.trim() || "flex_replacement",
    primaryRole: facts.typeLine,
    secondaryRoles: [],
    packageMembership: [],
    whyInThisDeck: "Replaces a duplicate of " + args.removed.name + ". Check this card's role against its printed abilities.",
    structuralNecessity: "FLEX",
  };
}

export function repairSolDirectedDeckSingletonViolationsV111(args: {
  deck: SolDirectedConstructedDeckV11;
  contract: RetrievalContractV11;
  landPool: LandPoolV11;
  candidateDictionary: Record<string, CanonicalCardFactsV11>;
}): { deck: SolDirectedConstructedDeckV11; repairs: string[] } {
  const repairs: string[] = [];
  const deck: SolDirectedConstructedDeckV11 = {
    ...args.deck,
    lands: mergeLandRows(args.deck.lands),
    nonlands: [...args.deck.nonlands],
  };

  const seenNonlands = new Set<string>();
  const dedupedNonlands: SolDirectedSelectedNonlandV11[] = [];
  const removedDuplicates: SolDirectedSelectedNonlandV11[] = [];

  for (const card of deck.nonlands) {
    const key = normalizeCardNameForMatch(card.name);
    if (seenNonlands.has(key)) {
      removedDuplicates.push(card);
      repairs.push(`removed duplicate nonland: ${card.name}`);
      continue;
    }
    seenNonlands.add(key);
    dedupedNonlands.push(card);
  }
  deck.nonlands = dedupedNonlands;

  const seenNonBasicLands = new Set<string>();
  const nextLands: SolDirectedConstructedDeckV11["lands"] = [];
  for (const land of deck.lands) {
    if (isBasicLandName(land.name)) {
      nextLands.push({ ...land });
      continue;
    }
    const key = normalizeCardNameForMatch(land.name);
    if (seenNonBasicLands.has(key)) {
      repairs.push(`removed duplicate nonbasic land: ${land.name}`);
      continue;
    }
    seenNonBasicLands.add(key);
    nextLands.push({ name: land.name, copies: 1 });
    if (land.copies > 1) repairs.push(`trimmed duplicate copies of ${land.name} to 1`);
  }
  deck.lands = nextLands;

  for (const removed of removedDuplicates) {
    const replacement = pickReplacementNonland({
      deck,
      candidateDictionary: args.candidateDictionary,
      removed,
    });
    if (!replacement) {
      repairs.push(`could not replace duplicate slot for ${removed.name}`);
      continue;
    }
    deck.nonlands.push(replacement);
    repairs.push(`${removed.name} → ${replacement.name}`);
  }

  const singleton = evaluateSingletonPool(deckSingletonNames(deck));
  if (!singleton.pass) {
    repairs.push(`singleton still failing: ${singleton.duplicateNonBasics.join(", ")}`);
  }

  const countRepair = repairSolDirectedConstructedDeckCountsV111({
    deck,
    contract: args.contract,
    landPool: args.landPool,
  });

  return {
    deck: countRepair.deck,
    repairs: [...repairs, ...countRepair.repairs],
  };
}
