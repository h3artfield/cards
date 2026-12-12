import type { PickupPullCard } from "@/lib/pickup/pull-list";

/** Cards to walk the shelf for, grouped by where they sit. */
export function PickupPullSheet({ cards }: { cards: PickupPullCard[] }) {
  if (!cards.length) {
    return <p className="text-sm text-gray-600">Nothing to pull.</p>;
  }
  const groups: { shelf: string; cards: PickupPullCard[] }[] = [];
  for (const card of cards) {
    const last = groups[groups.length - 1];
    if (last && last.shelf === card.shelf) last.cards.push(card);
    else groups.push({ shelf: card.shelf, cards: [card] });
  }
  return (
    <ol className="space-y-4">
      {groups.map((group) => (
        <li key={group.shelf || "none"}>
          <p className="text-2xl font-bold text-gray-900">{group.shelf || "No shelf location"}</p>
          <ul className="mt-1 divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
            {group.cards.map((card, index) => (
              <li key={`${group.shelf}:${card.orderName}:${card.cardName}:${index}`} className="px-3 py-3">
                <p className="text-lg font-semibold text-gray-900">
                  {card.quantity > 1 ? `${card.quantity}× ` : ""}
                  {card.cardName}
                </p>
                <p className="text-sm text-gray-600">
                  {card.orderName} · {card.customerName}
                </p>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
