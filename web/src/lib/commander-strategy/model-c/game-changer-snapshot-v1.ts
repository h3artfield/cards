import { createHash } from "node:crypto";
import currentCards from "@/lib/bracket-policy/december-2026-identities.json";
import { BRACKET_SOURCE, GAME_CHANGER_NAMES } from "@/lib/bracket-policy/december-2026";
import { resolve } from "node:path";
const OBSERVATION_CUTOFF = "2026-12-14";

export const COMMANDER_GAME_CHANGER_SNAPSHOT_VERSION = "commander-game-changers-snapshot-2026-12-14-v1";

export const WIZARDS_GAME_CHANGERS_AUTHORITATIVE_SOURCE = {
  label: "Wizards Commander Game Changers list",
  effectiveThroughObservationCutoff: OBSERVATION_CUTOFF,
  wizardsAnnouncementUrl: BRACKET_SOURCE,
  bracketRulesNote:
    "B1–2 zero, B3 up to three excluding permanent fast mana, B4 up to six including up to three permanent fast mana, B5 unlimited.",
} as const;

export type CommanderGameChangerSnapshot = {
  gameChangerListVersion: typeof COMMANDER_GAME_CHANGER_SNAPSHOT_VERSION;
  observationCutoff: string;
  effectiveDate: string;
  /** Authoritative deckbuilding signal — Wizards official list frozen through observation cutoff. */
  authoritativeSource: typeof WIZARDS_GAME_CHANGERS_AUTHORITATIVE_SOURCE;
  /** Scryfall used only for oracle identity resolution, not list authorship. */
  resolutionSource: {
    label: string;
    query: string;
    retrievedAt: string;
  };
  officialCardNames: string[];
  officialNamesContentHash: string;
  oracleIds: string[];
  resolvedOracleIdsContentHash: string;
  cards: Array<{
    oracleId: string;
    canonicalName: string;
    scryfallOracleId: string;
    colorIdentity: string[];
  }>;
  contentHash: string;
  equalityAudit: {
    officialNameCount: number;
    resolvedOracleIdCount: number;
    missingFromResolution: string[];
    extraInResolution: string[];
    ambiguousIdentities: Array<{ name: string; candidateOracleIds: string[] }>;
    missingCount: number;
    extraCount: number;
    ambiguousCount: number;
    pass: boolean;
  };
  resolutionAudit: {
    officialListCount: number;
    resolvedCount: number;
    unresolvedIdentities: string[];
    ambiguousIdentities: Array<{ name: string; candidateOracleIds: string[] }>;
    unresolvedCount: number;
    ambiguousCount: number;
  };
};

const SNAPSHOT_PATH = resolve(
  process.cwd(),
  "data/milestones/commander-strategy/commander-game-changers-snapshot-2026-12-14-v1.json",
);

export function commanderGameChangerSnapshotPath(): string {
  return SNAPSHOT_PATH;
}

export function hashOfficialGameChangerNames(names: readonly string[]): string {
  return createHash("sha256")
    .update([...names].sort().join("\n"))
    .digest("hex");
}

export function hashResolvedGameChangerOracleIds(oracleIds: readonly string[]): string {
  return createHash("sha256")
    .update([...oracleIds].sort().join("\n"))
    .digest("hex");
}

export function gameChangerSnapshotContentHash(cards: CommanderGameChangerSnapshot["cards"]): string {
  const payload = cards
    .map((c) => `${c.oracleId}|${c.canonicalName}|${c.scryfallOracleId}`)
    .sort()
    .join("\n");
  return createHash("sha256").update(payload).digest("hex");
}

export function loadCommanderGameChangerSnapshot(): CommanderGameChangerSnapshot {
  // Keep the historical training artifact intact. The product registry ships with
  // the server bundle, so deployed routes do not depend on the working directory.
  const cards = currentCards;
  const officialCardNames = [...GAME_CHANGER_NAMES].sort();
  const oracleIds = cards.map((c) => c.oracleId).sort();
  const resolvedNames = cards.map((c) => c.canonicalName.split(" // ")[0]).sort();
  if (
    new Set(oracleIds).size !== officialCardNames.length ||
    resolvedNames.join("\n") !== officialCardNames.join("\n")
  ) {
    throw new Error("December Commander Game Changer identity mismatch");
  }
  return {
    gameChangerListVersion: COMMANDER_GAME_CHANGER_SNAPSHOT_VERSION,
    observationCutoff: OBSERVATION_CUTOFF,
    effectiveDate: OBSERVATION_CUTOFF,
    authoritativeSource: WIZARDS_GAME_CHANGERS_AUTHORITATIVE_SOURCE,
    resolutionSource: {
      label: "Local paper Oracle identities",
      query: "Official names matched to paper identities",
      retrievedAt: OBSERVATION_CUTOFF,
    },
    officialCardNames,
    oracleIds,
    cards,
    officialNamesContentHash: hashOfficialGameChangerNames(officialCardNames),
    resolvedOracleIdsContentHash: hashResolvedGameChangerOracleIds(oracleIds),
    contentHash: gameChangerSnapshotContentHash(cards),
    equalityAudit: {
      officialNameCount: officialCardNames.length,
      resolvedOracleIdCount: oracleIds.length,
      missingFromResolution: [],
      extraInResolution: [],
      ambiguousIdentities: [],
      missingCount: 0,
      extraCount: 0,
      ambiguousCount: 0,
      pass: true,
    },
    resolutionAudit: {
      officialListCount: officialCardNames.length,
      resolvedCount: oracleIds.length,
      unresolvedIdentities: [],
      ambiguousIdentities: [],
      unresolvedCount: 0,
      ambiguousCount: 0,
    },
  };
}

export function gameChangerOracleIdSet(snapshot: CommanderGameChangerSnapshot): Set<string> {
  return new Set(snapshot.oracleIds);
}
