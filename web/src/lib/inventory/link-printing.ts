import { deckBuilderStore } from "../deck-builder/deck-builder-store";
import { applyManualCatalogMatch, ManualCatalogMatchError } from "../deck-builder/manual-catalog-match";
import { dataStore } from "../storage/data-store";

/**
 * Links a hand-entered row to its Scryfall printing so the deck builder and
 * catalog see it. The row is already saved: a failure here leaves it counted
 * and is returned as a warning; it can be matched later from the catalog
 * match queue.
 */
export async function linkInventoryRowToPrinting(
  storeId: string,
  inventoryItemId: string,
  scryfallId: string,
  logTag: string,
): Promise<string | undefined> {
  try {
    const crosswalks = await deckBuilderStore.listCrosswalks(storeId);
    const crosswalkByItem = new Map(crosswalks.map((cw) => [cw.inventoryItemId, cw]));
    await applyManualCatalogMatch({
      storeId,
      inventoryItemId,
      scryfallId,
      getInventoryItem: (id) => dataStore.getInventoryItem(id),
      saveInventoryItem: (next) => dataStore.saveInventoryItem(next),
      saveCatalogCard: (card) => deckBuilderStore.saveCatalogCard(card),
      saveCatalogOracleCard: (oracle) => deckBuilderStore.saveCatalogOracleCard(oracle),
      getCatalogOracleCard: (id) => deckBuilderStore.getCatalogOracleCard(id),
      saveCrosswalk: (cw) => deckBuilderStore.saveCrosswalk(cw),
      getExistingCrosswalk: async (_storeId, itemId) => crosswalkByItem.get(itemId) ?? null,
    });
    return undefined;
  } catch (err) {
    console.error(`[${logTag}] catalog match failed:`, err);
    return err instanceof ManualCatalogMatchError ? err.message : "Saved, but could not link the card to the catalog.";
  }
}
