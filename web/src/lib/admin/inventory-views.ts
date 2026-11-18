/**
 * The Inventory tab's views, and how the older Reports addresses for inventory
 * map onto it. Links across the app (and in the assistant's answers) still say
 * `/admin/reports?section=inventory…`; those keep working by being sent here.
 */

export const INVENTORY_VIEWS = [
  { id: "stock", label: "On hand" },
  { id: "alerts", label: "Price alerts & moves" },
  { id: "tools", label: "Import, export & labels" },
  { id: "sold", label: "Sold" },
  { id: "purchases", label: "Purchases" },
] as const;

export type InventoryView = (typeof INVENTORY_VIEWS)[number]["id"];

const VIEW_IDS = new Set<string>(INVENTORY_VIEWS.map((v) => v.id));

/** A view id from an address, or "stock" when it is missing or unknown. */
export function readInventoryView(raw: string | null | undefined): InventoryView {
  return raw && VIEW_IDS.has(raw) ? (raw as InventoryView) : "stock";
}

/** The panel a `#hash` points at lives in one view; open that view so the panel is on the page. */
const HASH_VIEWS: Record<string, InventoryView> = { "qr-labels": "tools" };

export function inventoryViewForHash(hash: string | null | undefined): InventoryView | null {
  const key = (hash ?? "").replace(/^#/, "");
  return HASH_VIEWS[key] ?? null;
}

/** The Inventory tab's address for a view, keeping "add=1" (open Add cards) and a `#hash`. */
export function inventoryHref(input: { view?: InventoryView; add?: boolean; hash?: string | null }): string {
  const params = new URLSearchParams();
  if (input.view && input.view !== "stock") params.set("view", input.view);
  if (input.add) params.set("add", "1");
  const query = params.toString();
  const hash = (input.hash ?? "").replace(/^#/, "");
  return `/admin/inventory${query ? `?${query}` : ""}${hash ? `#${hash}` : ""}`;
}

/**
 * Where an old `/admin/reports?section=inventory…` address now goes, or null
 * when the address is for another Reports section.
 */
export function inventoryHrefFromReports(search: URLSearchParams, hash?: string | null): string | null {
  if (search.get("section") !== "inventory") return null;
  return inventoryHref({ view: readInventoryView(search.get("view")), add: search.get("add") === "1", hash });
}
