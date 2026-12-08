/**
 * Each flag is off unless the environment sets it to the exact string "true".
 * Printing resolution, exact collector numbers, finish pricing, stale-offer
 * rejection, and inventory matching are not flags. They stay on when the
 * registry is off.
 *
 * Removed, because they sounded like they could turn that safety off:
 * COLLECTIBLE_VARIANT_RESOLUTION, COLLECTIBLE_VARIANT_MATCHING,
 * COLLECTIBLE_VARIANT_STALE_OFFERS, COLLECTIBLE_VARIANT_HISTORICAL_ENRICHMENT.
 */
function enabled(name: string): boolean {
  return process.env[name] === "true";
}

export function variantInventoryRefsEnabled(): boolean {
  return enabled("COLLECTIBLE_VARIANT_INVENTORY_REFS");
}

export function variantStaffSelectionEnabled(): boolean {
  return enabled("COLLECTIBLE_VARIANT_STAFF_SELECTION");
}
