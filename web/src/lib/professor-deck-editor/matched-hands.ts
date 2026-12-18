import type { Piece, Plan } from "./workshop";
// Permute the original slots once. A swap changes only the face of its own slot.
export function matchedHands(cards: Piece[], plans: Plan[], seed: number, spotlight = false, target = "") {
  if (!plans.length) spotlight = false;
  const swaps = new Map(plans.filter((p) => p.out).map((p) => [p.out!.key, p.add]));
  const slots = cards
    .filter((c) => !c.isCommander)
    .flatMap((c) => Array.from({ length: c.quantity }, () => ({ old: c, next: swaps.get(c.key) ?? c })));
  let x = seed | 0;
  const random = () => {
    x = (x + 0x6d2b79f5) | 0;
    let y = Math.imul(x ^ (x >>> 15), 1 | x);
    y ^= y + Math.imul(y ^ (y >>> 7), 61 | y);
    return ((y ^ (y >>> 14)) >>> 0) / 4294967296;
  };
  for (let n = slots.length; n > 1; n--) {
    const j = Math.floor(random() * n);
    [slots[n - 1], slots[j]] = [slots[j], slots[n - 1]];
  }
  if (spotlight) {
    const first = (plans.find((p) => p.add.key === target) ?? plans[seed % plans.length])?.out;
    const index = slots.findIndex((p) => p.old.key === first?.key);
    if (index > 0) [slots[0], slots[index]] = [slots[index], slots[0]];
  }
  return slots;
}
export function listKey(cards: Piece[]) {
  const text = cards
    .map((c) => [c.isCommander, c.key, c.quantity].join("|"))
    .sort()
    .join("\n");
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}
