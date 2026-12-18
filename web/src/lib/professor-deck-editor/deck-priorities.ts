import { deckLinks } from "../semantic-visualization/deck-links";
import { planCart, type BridgeRow } from "./deck-bridge";
import { jobsOf, type Goal } from "./workshop";

// Each option buys the outstanding copies of one name that this shop can supply.
// Sparse Pareto frontier avoids allocating arrays using an arbitrary dollar input.
export function budgetBasket(rows: BridgeRow[], limit: number, goal: Goal) {
  const cap = Math.round(limit * 100);
  const held = new Set(
    rows.filter((r) => r.owned > 0 || r.offers.some((o) => o.quantity > 0)).map((r) => r.card.name),
  );
  const links = deckLinks(rows.map((r) => r.card));
  const options = rows.flatMap((row) => {
    const offer = planCart([row], true);
    if (!offer.count || offer.price <= 0) return [];
    const name = row.card.name;
    const partners = new Set(
      links
        .flatMap((l) => (l.from === name ? [l.to] : l.to === name ? [l.from] : []))
        .filter((n) => held.has(n)),
    );
    const jobs = jobsOf(row.card);
    const supports = jobs.some((j) => j === goal) || (goal === "Connections" && partners.size >= 2);
    const value =
      offer.count + (row.card.isCommander ? 12 : 0) + (supports ? 5 : 0) + Math.min(4, partners.size);
    const why = [
      row.card.isCommander ? "Commander" : "",
      supports ? goal : "",
      partners.size ? "Pairs with " + [...partners].slice(0, 2).join(" and ") : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return [{ name, offer, why: why || jobs.join(" · ") || "Fills a missing slot", value }];
  });
  type Choice = { cents: number; value: number; items: typeof options };
  let best: Choice[] = [{ cents: 0, value: 0, items: [] }];
  if (Number.isSafeInteger(cap) && cap >= 0)
    for (const item of options) {
      const cost = Math.round(item.offer.price * 100);
      const merged = best.concat(
        best
          .filter((r) => r.cents + cost <= cap)
          .map((r) => ({ cents: r.cents + cost, value: r.value + item.value, items: [...r.items, item] })),
      );
      let high = -1;
      best = merged
        .sort((a, b) => a.cents - b.cents || b.value - a.value)
        .filter((r) => {
          if (r.value <= high) return false;
          high = r.value;
          return true;
        });
    }
  const result = best[best.length - 1];
  return { items: result.items, price: result.cents / 100, available: options.length };
}
