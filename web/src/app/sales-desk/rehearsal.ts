import { pickupPullCards } from "../../lib/pickup/pull-list";
import { pickupShelfLocations } from "../../lib/pickup/shelf-locations";
import type { PickupReservation } from "../../lib/types";

// Pure simulation. Uses the production list and shelf selectors without persistence or messaging.
export function runRehearsal() {
  const storeId = "demo-only";
  const card = (inventoryItemId: string, displayName: string) => ({
    inventoryItemId,
    displayName,
    quantity: 1,
  });
  const order = (id: string, extra: ReturnType<typeof card>) =>
    ({
      storeId,
      id,
      status: "active",
      draftOrderName: id,
      lines: [extra, card("bolt", "Lightning Bolt")],
    }) as PickupReservation;
  const a = order("A", card("island", "Island")),
    b = order("B", card("ring", "Sol Ring"));
  const rows = [
    { storeId, id: "island", shelfLocation: "10-1" },
    { storeId, id: "bolt", shelfLocation: "2-1" },
    { storeId, id: "ring", shelfLocation: "Binder U" },
  ];
  const read = (r: PickupReservation) =>
    pickupPullCards([r], pickupShelfLocations([r], rows, storeId), {}).map(
      (c) => c.orderName + " · " + c.cardName + " · " + c.shelf,
    );
  const first = read(a),
    second = read(b);
  rows[0].shelfLocation = "4-1";
  const moved = read(a);
  const closed = read({ ...a, status: "completed" });
  return [
    {
      action: "Open pickup A",
      result: first,
      passed: first.join("|") === "A · Lightning Bolt · 2-1|A · Island · 10-1",
    },
    {
      action: "Switch to pickup B",
      result: second,
      passed: second.join("|") === "B · Lightning Bolt · 2-1|B · Sol Ring · Binder U",
    },
    {
      action: "Move Island and reopen A",
      result: moved,
      passed: moved.join("|") === "A · Lightning Bolt · 2-1|A · Island · 4-1",
    },
    { action: "Complete pickup A", result: closed, passed: closed.length === 0 },
  ];
}
