import { restockCheck } from "./restock";
import { canUseShopTool } from "./access";
import { getShopTool } from "./registry";
import type { AdminSession } from "../types";
import { listCardsToMove } from "../inventory/cards-to-move";
import { isInventoryAvailable } from "../inventory/status";
import { formatMoney, plural, shelfName } from "./format";
import type { ShopDataLoader } from "./load";
import { slowStock, slowStockAnswer } from "./tools/slow-stock";
import { listStuckOrders, stuckOrdersAnswer } from "./tools/stuck-orders";
import { cardsToMoveAnswer } from "./tools/cards-to-move";
import type { ShiftQuestion } from "./shift-questions";
import type { ShopAnswer, ShopToolId } from "./types";

export const SHIFT_TOOLS: Record<ShiftQuestion, ShopToolId[]> = {
  shift_brief: ["stuck_orders", "cards_to_move", "slow_stock", "top_sellers"],
  shift_restock: ["top_sellers"],
  shift_orders: ["stuck_orders"],
  shift_moves: ["cards_to_move"],
  shift_slow: ["slow_stock", "top_sellers"],
};

export function shiftAllowed(question: ShiftQuestion, session: Pick<AdminSession, "userId" | "role">) {
  return SHIFT_TOOLS[question].every((id) => {
    const entry = getShopTool(id);
    return entry && !entry.sensitive && !entry.chatOnly && canUseShopTool(session, id);
  });
}

const slowCriteria = { olderThanDays: 60, minPrice: 2, limit: 10 };
const inventoryHref = "/admin/reports?section=inventory";

/** Independent reads keep an unavailable source distinct from a quiet queue. */
export async function shiftAnswer(
  question: ShiftQuestion,
  loader: ShopDataLoader,
  storeId: string,
  now: Date,
): Promise<ShopAnswer> {
  const tools = SHIFT_TOOLS[question];
  const [orders, stock, records] = await Promise.all([
    tools.includes("stuck_orders") ? loader.load(storeId, ["openOrders"]).catch(() => null) : null,
    tools.includes("cards_to_move") || tools.includes("slow_stock") || tools.includes("top_sellers")
      ? loader.load(storeId, ["inventory"]).catch(() => null)
      : null,
    tools.includes("top_sellers") ? loader.load(storeId, ["sales"]).catch(() => null) : null,
  ]);
  if (records && records.storeId !== storeId) throw new Error("Shift data unavailable");
  if ((orders && orders.storeId !== storeId) || (stock && stock.storeId !== storeId) || (!orders && !stock)) {
    throw new Error("Shift data unavailable");
  }
  const inventory = stock?.inventory.filter(isInventoryAvailable) ?? [];
  if (question === "shift_orders" && orders) return stuckOrdersAnswer(orders.openOrders, now);
  if (question === "shift_moves") return cardsToMoveAnswer(inventory, now);
  // The permanent sales feed can cover sales missing from a listing’s own short history.
  const cutoff = now.getTime() - slowCriteria.olderThanDays * 86_400_000;
  const sold = new Set(records?.sales.filter(sale => !sale.inferred && Date.parse(sale.at) >= cutoff).map(sale => sale.inventoryItemId));
  const quiet = inventory.filter(item => !sold.has(item.id));
  if (question === "shift_slow") {
    if (!records) throw new Error("Sales unavailable");
    return slowStockAnswer(quiet, slowCriteria, now);
  }

  const restock = stock && records ? restockCheck(stock.inventory, records.sales, now) : null;
  if (question === "shift_restock") {
    if (!restock) throw new Error("Restock check unavailable");
    return restock.answer;
  }
  const lines: string[] = [];
  const notes: string[] = [];
  let href: string | undefined;
  if (!orders) {
    notes.push("Buybacks unavailable. Check Orders separately.");
    href = "/admin";
  } else {
    const { rows, open } = listStuckOrders(orders.openOrders, now);
    if (rows.length) {
      const first = rows[0];
      lines.push(
        `Check ${plural(rows.length, "stopped buyback", "stopped buybacks")}. Open ${first.orderNumber} first. ${first.headline}.`,
      );
      href = "/admin";
    } else {
      notes.push(`No stops among ${plural(open, "open buyback", "open buybacks")} checked.`);
    }
    if (orders.openOrders.length >= 200) notes.push("Only the first 200 open buybacks were checked.");
  }
  if (restock) {
    if (restock.flagged) {
      lines.push(restock.summary);
      href ??= inventoryHref;
    } else notes.push(restock.summary);
  } else if (stock) notes.push("Sales unavailable. Restock and slow stock reviews skipped.");
  if (!stock) {
    notes.push("Inventory unavailable. Check shelves and slow stock separately.");
  } else if (!inventory.length) {
    lines.push("Check Inventory for available stock. There are no available rows to review.");
    href ??= inventoryHref;
  } else {
    const moves = listCardsToMove(inventory);
    const slow = records ? slowStock(quiet, slowCriteria, now) : [];
    if (moves.length) {
      const first = moves[0];
      const from = first.from ? shelfName(first.from) : "unassigned";
      lines.push(
        `Verify ${plural(moves.length, "suggested move", "suggested moves")}. Start with ${first.name} (${from} → ${shelfName(first.to)}).`,
      );
      href ??= inventoryHref;
    } else notes.push("No shelf moves suggested.");
    if (slow.length) {
      const first = slow[0];
      const total = slow.reduce((sum, row) => sum + row.value, 0);
      lines.push(
        `Review ${plural(slow.length, "slow listing", "slow listings")} worth ${formatMoney(total)} at shelf prices. Check placement for ${first.name} first (${formatMoney(first.value)}).`,
      );
      href ??= inventoryHref;
    } else if (records) notes.push("No slow listings met the cutoff.");
  }

  return {
    title: !orders || !stock || !records ? "Partial shift briefing" : "Shift briefing",
    lines: lines.length
      ? lines.map((line, i) => `${i + 1}. ${line}`)
      : ["No priorities found in the checks that ran."],
    note: [...notes, "Read only. Records may be up to a minute old."].join(" "),
    how: "Stopped buybacks come first, then recent sales compared with available stock, shelf changes, then listings priced at $2 or more with at least 60 days on file and no recorded sale in that period. Slow listings are ranked by price times available copies. One listing can appear in both inventory checks.",
    href,
    hrefLabel: href === "/admin" ? "Open Orders" : href ? "Open Inventory" : undefined,
    asOf: now.toISOString(),
  };
}
