/**
 * Serialize / restore inventory UI state for the address bar (and embed parent).
 */

import {
  DEFAULT_INVENTORY_FILTERS,
  appendInventoryColorParams,
  type InventoryFilterState,
} from "@/components/store-inventory/InventoryBrowseUI";
import {
  appendClerkSearchBaseParam,
  appendInventoryBrowseParams,
  parseClerkSearchBaseParam,
} from "@/lib/store-inventory/inventory-browse-filter-params";
import type { StoreInventorySemanticFilter } from "@/lib/deck-builder/store-inventory-semantic";

export type InventoryUiUrlState = {
  filters: InventoryFilterState;
  page: number;
  cardKey?: string;
  queryBase?: StoreInventorySemanticFilter;
  /** Shopper-facing “Results for: …” label from the last search. */
  asked?: string;
};

export function inventoryUiStateToSearchParams(input: {
  filters: InventoryFilterState;
  page: number;
  cardKey?: string;
  q?: string;
  queryBase?: StoreInventorySemanticFilter;
  asked?: string | null;
}): URLSearchParams {
  const params = new URLSearchParams();
  const q = (input.q ?? input.filters.q).trim();
  if (input.filters.game && input.filters.game !== "magic") {
    params.set("game", input.filters.game);
  }
  if (input.filters.source === "catalog") params.set("source", "catalog");
  appendInventoryColorParams(params, input.filters);
  appendInventoryBrowseParams(params, input.filters, q);
  appendClerkSearchBaseParam(params, input.queryBase);
  if (input.asked?.trim()) params.set("asked", input.asked.trim().slice(0, 160));
  if (input.filters.cardType === "commander") params.set("type", "commander");
  if (input.page > 1) params.set("page", String(input.page));
  if (input.cardKey) params.set("card", input.cardKey);
  return params;
}

export function inventoryUiStateFromSearchParams(
  sp: URLSearchParams,
): InventoryUiUrlState {
  const filters: InventoryFilterState = { ...DEFAULT_INVENTORY_FILTERS };
  filters.q = sp.get("q") ?? "";
  filters.game = sp.get("game") ?? "magic";
  filters.source = sp.get("source") === "catalog" ? "catalog" : "inventory";
  filters.cardType = sp.get("type") === "commander" ? "commander" : "all";
  const sort = sp.get("sort");
  if (
    sort === "newest" ||
    sort === "price_asc" ||
    sort === "price_desc" ||
    sort === "cmc_asc" ||
    sort === "cmc_desc" ||
    sort === "name" ||
    sort === "best_deal" ||
    sort === "best_match"
  ) {
    filters.sortBy = sort;
  }
  const finish = sp.get("finish");
  if (finish === "foil" || finish === "nonfoil") filters.finish = finish;
  const channel = sp.get("channel");
  if (channel === "online" || channel === "instore") filters.channel = channel;
  const colors = (sp.get("colors") ?? "")
    .split(",")
    .map((c) => c.trim().toUpperCase())
    .filter((c): c is InventoryFilterState["selectedColors"][number] =>
      c === "W" || c === "U" || c === "B" || c === "R" || c === "G" || c === "C",
    );
  if (colors.length) filters.selectedColors = colors;
  const colorCount = sp.get("colorCount");
  if (
    colorCount === "multicolor" ||
    colorCount === "two" ||
    colorCount === "three" ||
    colorCount === "four" ||
    colorCount === "five"
  ) {
    filters.colorCount = colorCount;
  }
  const colorMode = sp.get("colorMode");
  if (colorMode === "exact" || colorMode === "including" || colorMode === "atmost") {
    filters.colorMode = colorMode;
  }
  const types = sp.get("types")?.split(",").map((t) => t.trim()).filter(Boolean) ?? [];
  if (types.length) {
    filters.cardTypes = types.map((t) => t.charAt(0).toUpperCase() + t.slice(1));
  }
  const actions = sp.get("actions")?.split(",").map((a) => a.trim()).filter(Boolean) ?? [];
  if (actions.length) filters.oracleActions = actions;
  const mv = sp.get("mv");
  if (mv === "0-2" || mv === "3-4" || mv === "5+") filters.manaValuePreset = mv;
  filters.typeLine = sp.get("typeLine") ?? "";
  filters.typeLinePartial = sp.get("typePartial") === "1";
  filters.rulesText = sp.get("oracle") ?? "";
  filters.manaCost = sp.get("mana") ?? "";
  const priceMax = sp.get("priceMax");
  const priceMin = sp.get("priceMin");
  if (priceMax) filters.listPriceMax = Number.parseFloat(priceMax);
  if (priceMin) filters.listPriceMin = Number.parseFloat(priceMin);
  filters.format = sp.get("format") ?? "";
  filters.setName = sp.get("set") ?? "";
  filters.rarityAny =
    sp.get("rarity")?.split(",").map((r) => r.trim()).filter(Boolean) ?? [];
  filters.conditionAny =
    sp.get("condition")?.split(",").map((c) => c.trim()).filter(Boolean) ?? [];

  const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
  const cardKey = sp.get("card")?.trim() || undefined;
  const queryBase = parseClerkSearchBaseParam(sp.get("qbase"));
  const asked = sp.get("asked")?.trim() || undefined;
  return { filters, page, cardKey, queryBase, asked };
}

export function inventoryUiPathQuery(input: {
  filters: InventoryFilterState;
  page: number;
  cardKey?: string;
  queryBase?: StoreInventorySemanticFilter;
  asked?: string | null;
}): string {
  const params = inventoryUiStateToSearchParams(input);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
