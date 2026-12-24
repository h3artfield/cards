/**
 * Rebuilds a finished build's result from its persisted artifacts.
 *
 * The result — the decklist itself — was only ever held in a process-local Map.
 * The job record persists to Firestore, so a build kept reporting COMPLETE with
 * a grade while its cards were gone, and a customer returning after any deploy
 * or scale-down found an empty deck. Three builds run on 2026-09-04 were
 * re-fetched an hour later: two returned zero cards.
 *
 * Nothing was actually lost. Every artifact is written to Storage under
 * deck-build-runs/{buildId}/, so the deck can be reconstructed on demand. That
 * is the approach taken here rather than also writing the result to Firestore,
 * because it is one mechanism instead of two and it recovers builds that
 * predate this fix — including every deck a customer has already saved.
 *
 * Only the fields the read path actually serves are reconstructed. Anything
 * cheap to recompute later (image, price, and inventory enrichment) is left
 * null, since the deck panel already refetches it.
 */
import {reviewContextHash,sha256Json} from "./professor-sol-directed-build-proof-v1-1-1";
import { readSolDirectedBuildArtifactV111 } from "./professor-sol-directed-build-artifacts-v1-1-1";
import { normalizeHeadProfessorVerdictV111 } from "./professor-sol-directed-head-professor-v1-1-1";
import type {
  SolDirectedBuildJobRecordV111,
  SolDirectedBuildResultV111,
} from "./professor-sol-directed-build-types-v1-1-1";
import type { SolDirectedConstructedDeckV11 } from "./professor-sol-directed-types-v1-1";

export const PROFESSOR_SOL_DIRECTED_BUILD_RESULT_REHYDRATE_V1_VERSION =
  "professor-sol-directed-build-result-rehydrate-v1";

/** Injectable so the reconstruction logic is testable without Storage. */
export type ArtifactReaderV1 = (name: string) => Promise<unknown | null>;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * A deck is only usable if it has a commander and at least one card. Anything
 * less is treated as absent rather than served as a broken deck.
 */
function usableDeck(value: unknown): SolDirectedConstructedDeckV11 | null {
  const deck = asRecord(value);
  if (!deck) return null;
  const commander = asRecord(deck.commander);
  if (!commander || typeof commander.name !== "string" || !commander.name.trim()) return null;
  const nonlands = Array.isArray(deck.nonlands) ? deck.nonlands : [];
  const lands = Array.isArray(deck.lands) ? deck.lands : [];
  if (nonlands.length === 0 && lands.length === 0) return null;
  return deck as unknown as SolDirectedConstructedDeckV11;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/**
 * Editor GET and the finished-list header both require a name, oracle id, and
 * colour identity. Recovered artifacts can omit any of those; falling back to
 * the job record keeps the first paint from 500ing on `colorIdentity.map`.
 */
function publicCommanderFromDeck(
  deck: SolDirectedConstructedDeckV11,
  job: SolDirectedBuildJobRecordV111,
): SolDirectedBuildResultV111["commander"] {
  const raw = asRecord(deck.commander) ?? {};
  return {
    ...(deck.commander as SolDirectedBuildResultV111["commander"]),
    name:
      typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : job.commanderName,
    oracleId:
      typeof raw.oracleId === "string" && raw.oracleId
        ? raw.oracleId
        : job.commanderOracleId,
    colorIdentity: asStringArray(raw.colorIdentity),
  };
}

export type RehydratedResultV1 = {
  result: SolDirectedBuildResultV111;
  /** Artifacts that were found. Useful for diagnosing a partial recovery. */
  recovered: string[];
};

/**
 * Returns null when the deck cannot be recovered, so the caller can keep
 * serving the job alone rather than a result that claims to hold a deck.
 */
export async function rehydrateSolDirectedBuildResultV1(args: {
  job: SolDirectedBuildJobRecordV111;
  readArtifact?: ArtifactReaderV1;
}): Promise<RehydratedResultV1 | null> {
  const read: ArtifactReaderV1 =
    args.readArtifact ??
    ((name) =>
      readSolDirectedBuildArtifactV111({
        buildId: args.job.buildId,
        name: name as Parameters<typeof readSolDirectedBuildArtifactV111>[0]["name"],
      }));

  // The deck decides whether a recovery is possible at all, so it is fetched
  // first and the rest is skipped when it is missing.
  const deck = usableDeck(await read("canonicalized-deck.json"));
  if (!deck) return null;

  const isReview = args.job.userInputs?.mode === "review";
  const [validation, headProfessor, critic, architectPlan, retrievalContract, reviewSuggestions] = await Promise.all([
    read("validation.json"),
    read("head-professor-response.json"),
    read("critic-response.json"),
    read("architect-response.json"),
    read("retrieval-contract.json"),
    isReview ? read("review-suggestions.json") : Promise.resolve(null),
  ]);
  const review = reviewSuggestions as Pick<SolDirectedBuildResultV111, "suggestedSwaps" | "deckScore"> | null;

  const recovered = ["canonicalized-deck.json"];
  for (const [name, value] of [
    ["validation.json", validation],
    ["head-professor-response.json", headProfessor],
    ["critic-response.json", critic],
    ["architect-response.json", architectPlan],
    ["retrieval-contract.json", retrievalContract],
  ] as const) {
    if (value != null) recovered.push(name);
  }

  // Legacy records could bind both hashes to the delivered list. Check the
  // actual serialized grading input too before showing an old endorsement.
  const proof = args.job.proofChain;
  let reviewPending = !headProfessor || proof?.headProfessorDeckMatch === false;
  if(proof?.reviewContextHash && proof.reviewContextHash!==reviewContextHash(args.job.userInputs)) reviewPending=true;
  if (proof?.canonicalizedDeckHash && headProfessor) {
    try {
      const prompt = asRecord(await read("head-professor-prompt.json"));
      const raw = String(prompt?.user ?? "");
      const input = JSON.parse(raw.slice(0,raw.lastIndexOf("}")+1));
      const graded = input.constructedDeck as SolDirectedConstructedDeckV11;
      const signature = (d:SolDirectedConstructedDeckV11) => JSON.stringify([
        d.nonlands.map(c=>c.oracleId || c.name).sort(),
        d.lands.map(c=>[c.name,c.copies]).sort(),
      ]);
      reviewPending ||= proof.canonicalizedDeckHash !== sha256Json(deck)
        || proof.headProfessorResponseHash !== sha256Json(headProfessor)
        || (input.commander?.oracleId ?? input.commander?.name) !== (deck.commander.oracleId || deck.commander.name)
        || signature(deck) !== signature(graded);
    } catch { reviewPending=true; }
  }
  const result = {
    reviewPending,
    buildId: args.job.buildId,
    status: args.job.status,
    // The canonicalized deck carries the full commander blueprint, so the job
    // record's name and oracle id are only a fallback.
    commander: publicCommanderFromDeck(deck, args.job),
    userInputs: args.job.userInputs,
    architectPlan: (architectPlan as SolDirectedBuildResultV111["architectPlan"]) ?? null,
    retrievalSummary: null,
    constructedDeck: deck,
    validation: (validation as SolDirectedBuildResultV111["validation"]) ?? null,
    critic: (critic as SolDirectedBuildResultV111["critic"]) ?? null,
    headProfessor: reviewPending ? null : normalizeHeadProfessorVerdictV111(headProfessor),
    retrievalContract: (retrievalContract as SolDirectedBuildResultV111["retrievalContract"]) ?? null,
    professorRepairApplied: undefined,
    // Recomputed by the deck panel on load; not worth storing.
    deckEnrichment: null,
    ...(review ? { suggestedSwaps: review.suggestedSwaps ?? [], deckScore: review.deckScore ?? null } : {}),
    telemetry: args.job.telemetry,
    modelCalls: [],
    proofChain: args.job.proofChain,
    failureCode: args.job.failureCode,
    failureMessage: args.job.failureMessage,
  } as SolDirectedBuildResultV111;

  return { result, recovered };
}

/**
 * True when a job claims a finished deck exists. Guards the recovery attempt so
 * an in-progress or failed build does not pay for Storage reads on every poll.
 */
export function jobShouldHaveResultV1(job: SolDirectedBuildJobRecordV111): boolean {
  return job.status === "COMPLETE" && Boolean(job.artifactStoragePrefix);
}
