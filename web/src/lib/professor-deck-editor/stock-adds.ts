import { mechanicFeatures } from "@/lib/semantic-visualization/mechanic-features";
import { matchProfessorDeckCardsInStoreInventory } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import type { ProfessorDeckInventoryEntryV43 } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import { isBasicLandNameV1 } from "@/lib/professor-deck-editor/types-v1";
import { themeCatalog } from "@/lib/professor-deck-editor/theme-catalog-server";
import type { ThemeCard } from "@/lib/professor-deck-editor/retheme";

export type StockAdd = {
  name: string;
  oracleId: string;
  land: boolean;
  price: number;
  setName: string;
  setCode?: string;
  collectorNumber?: string;
  finish?: string;
  inventoryItemId: string;
  maxQuantity: number;
  onlineQty: number;
  note: string;
};

function tagsOf(card: ThemeCard) {
  const tags = new Set(mechanicFeatures(card.text).outcome);
  const printed = card.text + " " + card.types;
  if (/\bdwarves?\b/i.test(printed)) tags.add("dwarf");
  if (/treasure/i.test(card.text)) tags.add("treasure");
  if (/\{T\}:\s*Add\b/i.test(card.text)) tags.add("mana rock");
  return tags;
}

function cheapest(entry: ProfessorDeckInventoryEntryV43) {
  const copies = [entry, ...(entry.shelfCopies ?? [])];
  return copies
    .filter(
      (copy) =>
        copy.cartEligible &&
        copy.inventoryItemId &&
        !copy.inventoryItemId.startsWith("catalog:") &&
        copy.quantity > 0 &&
        copy.onlineQty != null &&
        copy.listPrice != null &&
        copy.listPrice > 0,
    )
    .sort((a, b) => a.listPrice! - b.listPrice! || (b.onlineQty ?? 0) - (a.onlineQty ?? 0))[0];
}

/** Cards in this commander's colors that the store can sell and that share a job with the current list. */
export async function stockAddsForDeck(args: {
  slug: string;
  identity: string[];
  names: string[];
  commanders?: string[];
}): Promise<StockAdd[]> {
  const owned = new Set(args.names.map((name) => name.toLowerCase()));
  const leaders = new Set((args.commanders ?? []).map((name) => name.toLowerCase()));
  const pool = await themeCatalog();
  const identity = new Set(args.identity);
  for (const card of pool) {
    if (!leaders.has(card.name.toLowerCase())) continue;
    for (const color of card.ci) identity.add(color.toUpperCase());
  }
  const deckTags = new Set<string>();
  for (const card of pool) {
    if (!owned.has(card.name.toLowerCase())) continue;
    for (const tag of tagsOf(card)) deckTags.add(tag);
  }
  const ranked = pool
    .flatMap((card) => {
      if (owned.has(card.name.toLowerCase()) || isBasicLandNameV1(card.name)) return [];
      if (card.ci.some((color) => !identity.has(color.toUpperCase()))) return [];
      const tags = tagsOf(card);
      const shared = [...tags].filter((tag) => deckTags.has(tag));
      if (!shared.length && deckTags.size) return [];
      const score = shared.length * 5 + (card.pop ?? 0) / 1000 - card.mv * 0.15;
      return [{ card, shared, score }];
    })
    .sort((a, b) => b.score - a.score || a.card.name.localeCompare(b.card.name))
    .slice(0, 60);
  if (!ranked.length) return [];
  const oracleIds = Object.fromEntries(ranked.map(({ card }) => [card.name, card.id]));
  const stock = await matchProfessorDeckCardsInStoreInventory({
    storeSlug: args.slug,
    cardNames: ranked.map(({ card }) => card.name),
    oracleIds,
  });
  const adds: StockAdd[] = [];
  for (const row of ranked) {
    const entry = stock.inventoryByName[row.card.name];
    if (!entry) continue;
    const offer = cheapest(entry);
    if (!offer?.inventoryItemId || offer.listPrice == null || offer.onlineQty == null) continue;
    adds.push({
      name: row.card.name,
      oracleId: row.card.id,
      land: row.card.types.includes("Land"),
      price: offer.listPrice,
      setName: offer.setName || offer.setCode || "Store copy",
      ...(offer.setCode ? { setCode: offer.setCode } : {}),
      ...(offer.collectorNumber ? { collectorNumber: offer.collectorNumber } : {}),
      ...(offer.finish ? { finish: offer.finish } : {}),
      inventoryItemId: offer.inventoryItemId,
      maxQuantity: Math.min(99, offer.quantity),
      onlineQty: offer.onlineQty,
      note: row.shared.slice(0, 3).join(", ") || "Fits these colors",
    });
    if (adds.length === 8) break;
  }
  return adds;
}
