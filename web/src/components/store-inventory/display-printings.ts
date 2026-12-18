import type { InventoryGridCard } from "./InventoryBrowseUI";
import type { ResultMemory } from "@/lib/professor-deck-editor/result-memory";

/** Collapse foil/nonfoil (and similar) of the same printing into one tile. */
export function groupFoilVersions(cards: InventoryGridCard[]): InventoryGridCard[] {
  const groups = new Map<string, InventoryGridCard[]>();
  for (const card of cards) {
    // Condition often embeds finish ("Near Mint Foil"); group by printing only.
    const key = [
      card.name.trim().toLowerCase(),
      (card.setName ?? "").trim().toLowerCase(),
      (card.cardNumber ?? "").trim().toLowerCase(),
    ].join("|");
    const list = groups.get(key) ?? [];
    list.push(card);
    groups.set(key, list);
  }
  const out: InventoryGridCard[] = [];
  for (const list of groups.values()) {
    if (list.length === 1) {
      out.push(list[0]!);
      continue;
    }
    const prices = list
      .map((c) => c.listPrice ?? c.tcgLowPrice)
      .filter((p): p is number => p != null && Number.isFinite(p));
    const cheapest = [...list].sort((a, b) => {
      const pa = a.listPrice ?? a.tcgLowPrice ?? Number.POSITIVE_INFINITY;
      const pb = b.listPrice ?? b.tcgLowPrice ?? Number.POSITIVE_INFINITY;
      return pa - pb;
    })[0]!;
    out.push({
      ...cheapest,
      versionCount: list.length,
      versionFromPrice: prices.length ? Math.min(...prices) : cheapest.listPrice,
      versions: list,
    });
  }
  return out;
}

// A visible result number always refers to a tile, never a hidden foil or
// condition variant behind it. Match the tile's displayed starting price.
export function shopResultMemory(cards?: InventoryGridCard[]): ResultMemory | undefined {
  if (!cards?.length) return;
  const tiles = groupFoilVersions(cards);
  return {
    source: "shop",
    shown: tiles.length,
    rows: tiles.map((c) => ({
      id: c.scryfallId ?? "",
      name: c.name,
      inventoryItemId: c.inventoryItemId,
      price: c.listPrice,
      condition: c.condition,
      finish: c.finishLabel,
      setName: c.setName,
      number: c.cardNumber,
    })),
  };
}
