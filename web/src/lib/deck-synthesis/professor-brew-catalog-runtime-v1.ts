/**
 * Lazy runtime cache for deck resolution catalog — used by Professor brew API routes.
 */
import type { DeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import { loadDeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import { reconcileProfessorCommanders } from "../deck-builder/paper-catalog";

export const PROFESSOR_BREW_CATALOG_RUNTIME_V1_VERSION = "professor-brew-catalog-runtime-v1";

let catalogPromise: Promise<DeckResolutionCatalog> | null = null;
let catalogReady: DeckResolutionCatalog | null = null;

export async function getDeckResolutionCatalogRuntime(): Promise<DeckResolutionCatalog> {
  if (!catalogPromise) {
    catalogPromise = loadDeckResolutionCatalog()
      .then(reconcileProfessorCommanders)
      .then((catalog) => {
        catalogReady = catalog;
        return catalog;
      })
      .catch((err) => {
        catalogPromise = null;
        catalogReady = null;
        throw err;
      });
  }
  return catalogPromise;
}

/** The catalog when a previous load already finished. Does not start a scan. */
export function peekDeckResolutionCatalogRuntime(): DeckResolutionCatalog | null {
  return catalogReady;
}

/** Test helper — reset cached catalog between tests. */
export function clearDeckResolutionCatalogRuntimeCacheForTest(): void {
  catalogPromise = null;
  catalogReady = null;
}
