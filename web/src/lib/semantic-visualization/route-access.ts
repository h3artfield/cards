import type { Story } from "./compositions";
type Slot = { name: string; isCommander: boolean; quantity: number };

// Probability that one or more complete named singleton sets occur in a sample
// without replacement. Shared cards are counted once per intersection.
export function routeAccess(cards: Slot[], lines: Story[], draw: number) {
  const n = cards.reduce((t,c) => t + (c.isCommander ? 0 : c.quantity), 0);
  const byName = new Map(cards.map(c => [c.name,c]));
  if (lines.length > 12 || n < draw || !Number.isInteger(draw) || draw < 0) return null;
  const sets: string[][] = [];
  for (const line of lines) {
    if (!line.names.length || line.names.some(name => byName.get(name)?.quantity !== 1)) return null;
    sets.push(line.names.filter(name => !byName.get(name)?.isCommander));
  }
  let result = 0;
  for (let mask = 1; mask < 2 ** sets.length; mask++) {
    const union = new Set<string>();
    let sign = -1;
    sets.forEach((group,i) => {
      if (mask & (1 << i)) {
        sign *= -1;
        group.forEach(name => union.add(name));
      }
    });
    let p = 1;
    for (let j=0; j<union.size; j++) p *= (draw-j)/(n-j);
    result += sign*p;
  }
  return Math.max(0, Math.min(1, result));
}
