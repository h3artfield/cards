/**
 * Lightweight commander-search catalog — commanders + paper frame only (not full 38k catalog).
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { paperCatalog, commanderPaperMeta } from "../deck-builder/paper-catalog";
import type { GoldenCatalogOracleCard } from "@/lib/deck-builder/golden-catalog/schemas";
import { normalizeOracleName } from "@/lib/deck-builder/golden-catalog/normalize-name";
import { goldenOracleCardIsSoleCommanderPoolCandidate } from "@/lib/deck-builder/commander-pool-eligibility";
import type {
  DeckResolutionCatalog,
  PaperIdentityMeta,
} from "../../../scripts/lib/load-deck-resolution-catalog";
import type { DeckResolutionSupplement, OfficialNameAliasRow } from "../../../scripts/lib/deck-resolution-supplement-v1";
import { paperMetaForOracle } from "../../../scripts/lib/load-deck-resolution-catalog";
import { auditProfessorBrewCommanderEligibility } from "./commander-paper-eligibility";
import { buildPaperEligibleSoleCommanderNameSet } from "./professor-commander-search-v4-v1";

export const PROFESSOR_COMMANDER_SEARCH_CATALOG_V1_VERSION = "professor-commander-search-catalog-v1";

function resolveMilestoneDataPath(filename: string): string {
  const candidates = [
    resolve(process.cwd(), "data/milestones/catalog-shadow", filename),
    resolve(process.cwd(), "web/data/milestones/catalog-shadow", filename),
    resolve(__dirname, "../../data/milestones/catalog-shadow", filename),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0]!;
}

const SUPPLEMENT_PATH = resolveMilestoneDataPath("catalog-deck-resolution-supplement-v1.json");

export type CommanderSearchCatalogV1 = Pick<
  DeckResolutionCatalog,
  "byOracleId" | "byNormalizedName" | "paperByOracleId" | "officialAliasByNormalizedName"
> & {
  paperEligibleSoleCommanderNames: Set<string>;
  catalogVersion: string;
  loadedAt: string;
  commanderCount: number;
};

let catalogPromise: Promise<CommanderSearchCatalogV1> | null = null;
let catalogReady: CommanderSearchCatalogV1 | null = null;

function loadResolutionSupplement(): DeckResolutionSupplement | null {
  if (!existsSync(SUPPLEMENT_PATH)) return null;
  return JSON.parse(readFileSync(SUPPLEMENT_PATH, "utf8")) as DeckResolutionSupplement;
}

export async function loadCommanderSearchCatalogV1(): Promise<CommanderSearchCatalogV1> {
  // The complete, versioned paper search replaces a Firestore scan that could
  // exclude entire sets when the paper ledger lagged the Oracle import.
  const {commanders,version} = paperCatalog();
  const byOracleId = new Map<string, GoldenCatalogOracleCard>();
  const byNormalizedName = new Map<string, GoldenCatalogOracleCard[]>();
  const paperByOracleId = new Map<string, PaperIdentityMeta>();
  for (const [id,card] of commanders) {
    if (!goldenOracleCardIsSoleCommanderPoolCandidate(card)) continue;
    byOracleId.set(id,card);
    paperByOracleId.set(id,commanderPaperMeta());
    const key = normalizeOracleName(card.canonicalName);
    byNormalizedName.set(key,[...(byNormalizedName.get(key) ?? []),card]);
  }
  const commanderIndex = {byOracleId,byNormalizedName,catalogVersion:version};
  const supplement=loadResolutionSupplement();
  const officialAliasByNormalizedName = new Map<string, OfficialNameAliasRow>();
  for (const row of supplement?.officialNameAliases ?? []) {
    officialAliasByNormalizedName.set(row.normalizedAlias, row);
  }

  const partialCatalog = {
    ...commanderIndex,
    paperByOracleId,
    officialAliasByNormalizedName,
    competitiveDeckOracleIds: new Set(supplement?.competitiveDeckOracleIds ?? []),
    nonCompetitiveOracleReasons: new Map<string, string>(),
    catalogUniverse: {
      rawCatalogIdentitiesLoaded: commanderIndex.byOracleId.size,
      paperIdentitiesAvailable: paperByOracleId.size,
      digitalOnlyIdentities: 0,
      nonCardIdentities: 0,
      paperPopulationHash: "",
    },
  } as DeckResolutionCatalog;

  const paperEligibleSoleCommanderNames = buildPaperEligibleSoleCommanderNameSet(partialCatalog);

  return {
    byOracleId: commanderIndex.byOracleId,
    byNormalizedName: commanderIndex.byNormalizedName,
    paperByOracleId,
    officialAliasByNormalizedName,
    paperEligibleSoleCommanderNames,
    catalogVersion: commanderIndex.catalogVersion,
    loadedAt: new Date().toISOString(),
    commanderCount: commanderIndex.byOracleId.size,
  };
}

export function getCommanderSearchCatalogRuntime(): Promise<CommanderSearchCatalogV1> {
  if (!catalogPromise) {
    catalogPromise = loadCommanderSearchCatalogV1()
      .then((catalog) => {
        catalogReady = catalog;
        return catalog;
      })
      .catch((err) => {
        catalogPromise = null;
        throw err;
      });
  }
  return catalogPromise;
}

/** The catalog when a previous load already finished. Does not start a scan. */
export function peekCommanderSearchCatalogRuntime(): CommanderSearchCatalogV1 | null {
  return catalogReady;
}

export function isPaperEligibleCommanderNameFast(
  catalog: CommanderSearchCatalogV1,
  commanderName: string,
): boolean {
  return catalog.paperEligibleSoleCommanderNames.has(normalizeOracleName(commanderName));
}

/** Test helper */
export function clearCommanderSearchCatalogCacheForTest(): void {
  catalogPromise = null;
  catalogReady = null;
}

export function auditCommanderSearchCard(
  catalog: CommanderSearchCatalogV1,
  oracleId: string,
): { ok: true } | { ok: false; message: string } {
  const card = catalog.byOracleId.get(oracleId);
  if (!card) return { ok: false, message: "Not found in commander catalog." };
  return auditProfessorBrewCommanderEligibility(catalog, card);
}

export { paperMetaForOracle };
