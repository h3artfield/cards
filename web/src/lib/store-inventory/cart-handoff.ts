import { createHash, randomUUID } from "node:crypto";
import { getAdminFirestore } from "../firebase/admin";
import { inventoryEffectiveQuantity } from "../inventory/status";
import type { InventoryItem, PickupReservation } from "../types";
import type { CartCheckoutRequestLine } from "./validate-cart";

export const duplicateHandoffMessage =
  "This cart was just submitted. Check the first checkout or ask staff to verify it before trying again.";

const windowMs = 120_000;
type Claim = { id: string; expires: number; signature: string; quantities: Record<string, number> };
type Result = { id: string; error?: never } | { error: string; id?: never };
const local = new Map<string, Claim[]>();
const digest = (value: string) => createHash("sha256").update(value).digest("base64url");

/**
 * Bridge the time between checking our shelf and saving the provider's reply.
 * Use a single transaction per store. Only fingerprints, quantities and short-lived
 * request IDs are stored. A provider timeout is ambiguous, so keep the claim on error.
 * This guard covers concurrent submissions, not payment or long-term inventory.
 */
export async function beginCartHandoff(
  storeId: string,
  buyer: string | null,
  lines: CartCheckoutRequestLine[],
  inventory: InventoryItem[],
  reservations: PickupReservation[],
): Promise<Result> {
  const id = randomUUID();
  const signature = digest(
    JSON.stringify([
      buyer ?? id,
      lines
        .map((l) => [l.inventoryItemId, l.quantity])
        .sort(([a], [b]) => String(a).localeCompare(String(b))),
    ]),
  );
  const stock = new Map(inventory.map((i) => [i.id, inventoryEffectiveQuantity(i)]));
  const quantities: Record<string, number> = {};
  const available: Record<string, number> = {};
  for (const l of lines) {
    const count = stock.get(l.inventoryItemId);
    if (count === undefined) continue; // Custom tokens have no shelf row.
    const key = digest(l.inventoryItemId);
    quantities[key] = l.quantity;
    available[key] = count;
  }
  const seen = new Set<string>();
  for (const reservation of reservations) {
    seen.add(reservation.id);
    if (reservation.status !== "active") continue;
    for (const l of reservation.lines) {
      const key = digest(l.inventoryItemId);
      if (key in available) available[key] -= l.quantity;
    }
  }
  function decide(prior: Claim[], save: (recent: Claim[]) => void): Result {
    const now = Date.now(),
      recent = prior.filter((row) => row.expires > now);
    if (recent.some((row) => row.signature === signature)) return { error: duplicateHandoffMessage };
    const free = { ...available };
    for (const row of recent) {
      // A saved pickup already deducted from available must not count twice.
      if (seen.has(row.id)) continue;
      for (const [key, count] of Object.entries(row.quantities)) if (key in free) free[key] -= count;
    }
    if (Object.keys(quantities).some((key) => quantities[key] > free[key]))
      return {
        error: "Another checkout is using the last available copies. Refresh your cart before trying again.",
      };
    save([...recent, { id, expires: now + windowMs, signature, quantities }]);
    return { id };
  }
  const key = digest(storeId);
  const db = getAdminFirestore();
  if (!db) return decide(local.get(key) ?? [], (recent) => local.set(key, recent));
  const ref = db.collection("cartHandoffSlots").doc(key);
  return db.runTransaction(async (tx) => {
    const previous = (await tx.get(ref)).data()?.recent as Claim[] | undefined;
    return decide(previous ?? [], (recent) => {
      tx.set(ref, { recent });
    });
  });
}
