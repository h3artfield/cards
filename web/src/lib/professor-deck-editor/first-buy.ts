import { deckLinks } from "../semantic-visualization/deck-links";
import { planCart, type BridgeRow } from "./deck-bridge";

// A one-copy decision for this deck. Deliberately do not intercept named-card,
// shopping-list, foil, substitution or other constrained requests.
export function firstBuy(prompt: string, rows: BridgeRow[], ready: boolean) {
  const question = prompt
    .trim()
    .replace(/[?!.]+$/, "")
    .replace(/\s+/g, " ");
  const request = question.match(
    /^(?:what|which(?: missing)? card|what(?: missing)? card) (?:should|would|can) (?:i|you|we) (?:buy|purchase|pick up|get) first(?: (?:for|in|from) (?:my|the|this) (?:deck|shop|store))?(?: (under|up to|for|with|within) (?:a budget of )?\$?(\d+(?:\.\d{1,2})?)(?: dollars?)?)?$/i,
  );
  if (!request) return null;
  if (!ready) return "I need your binder and this shop’s stock before I can recommend a purchase.";
  if (rows.every((r) => r.owned >= r.card.quantity))
    return "Your binder covers every slot in this deck. I wouldn’t buy another copy to complete it.";
  const budget = request[2]
    ? Math.round(Number(request[2]) * 100) - (request[1].toLowerCase() === "under" ? 1 : 0)
    : Infinity;
  const available = rows.flatMap((r) => {
    const item = planCart([r], true).items[0];
    return item ? [{ card: r.card, item }] : [];
  });
  if (!available.length)
    return "I couldn’t confirm another missing copy for sale here. I excluded cards already covered by your binder or cart.";
  const held = new Set(rows.filter((r) => r.owned > 0).map((r) => r.card.name));
  const links = deckLinks(rows.map((r) => r.card));
  const options = available
    .filter(({ item }) => Math.round(item.unitPrice * 100) <= budget)
    .map(({ card, item }) => {
      const partners = new Map<string, string>();
      for (const link of links) {
        const name = link.from === card.name ? link.to : link.to === card.name ? link.from : null;
        if (name && held.has(name) && !partners.has(name)) partners.set(name, link.reason);
      }
      return { card, item, partners };
    });
  options.sort(
    (a, b) =>
      Number(b.card.isCommander) - Number(a.card.isCommander) ||
      b.partners.size - a.partners.size ||
      a.item.unitPrice - b.item.unitPrice,
  );
  const best = options[0];
  if (!best) return "None of this shop’s available missing copies fit that price limit.";
  const { card, item, partners } = best;
  const label = [
    item.setCode || item.setName,
    item.collectorNumber && "#" + item.collectorNumber,
    item.condition,
    item.finish && !item.condition?.includes(item.finish) && item.finish,
  ]
    .filter(Boolean)
    .join(" · ");
  const lead =
    "I’d start with " +
    card.name +
    " at $" +
    item.unitPrice.toFixed(2) +
    (label ? " (" + label + ")" : "") +
    (item.onlineQty === 0 ? " for pickup" : "") +
    ". ";
  const reason = card.isCommander
    ? "It fills a missing command-zone slot. "
    : partners.size
      ? "It has the most detected connections to cards already in your binder among these options. "
      : "I found no direct links to owned cards, so this is the cheapest way to fill a missing slot. ";
  const pair = [...partners][0];
  return (
    lead +
    reason +
    (pair ? "One link to check with " + pair[0] + " — " + pair[1].replace(/[.]+$/, "") + ". " : "") +
    "I compared " +
    options.length +
    " in-stock " +
    (options.length === 1 ? "card" : "cards") +
    " at this shop. No cart changes."
  );
}
