import { pickupPullDetailLine, type PickupPullCard } from "@/lib/pickup/pull-list";

/** One order's cards, grouped by shelf. */
export function PickupPullSheet({ cards, roomy = false }: { cards: PickupPullCard[]; roomy?: boolean }) {
  if (!cards.length) {
    return <p className={roomy ? "text-base text-gray-600" : "text-sm text-gray-600"}>Nothing to pull.</p>;
  }
  const groups: { shelf: string; cards: PickupPullCard[] }[] = [];
  for (const card of cards) {
    const last = groups[groups.length - 1];
    if (last && last.shelf === card.shelf) last.cards.push(card);
    else groups.push({ shelf: card.shelf, cards: [card] });
  }
  return (
    <ol className={roomy ? "space-y-4" : "space-y-2"}>
      {groups.map((group) => (
        <li key={group.shelf || "none"}>
          <p className={roomy ? "text-2xl font-bold text-gray-900" : "text-sm font-semibold text-gray-900"}>
            {group.shelf || "No shelf location"}
          </p>
          <ul className={roomy ? "mt-1 divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white" : "mt-0.5"}>
            {group.cards.map((card, index) => (
              <li key={`${group.shelf}:${card.cardName}:${index}`} className={roomy ? "px-3 py-3" : "py-0.5"}>
                <p className={roomy ? "text-lg font-semibold text-gray-900" : "text-sm text-gray-800"}>
                  {card.quantity > 1 ? `${card.quantity}× ` : ""}
                  {card.cardName}
                </p>
                {pickupPullDetailLine(card) ? (
                  <p className={roomy ? "mt-0.5 text-base text-gray-700" : "text-xs text-gray-600"}>
                    {pickupPullDetailLine(card)}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
