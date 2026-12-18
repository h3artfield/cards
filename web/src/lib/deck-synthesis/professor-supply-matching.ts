import type { RequirementPoolV11 } from "./professor-sol-directed-types-v1-1";
// Distinct primary slots across overlapping pools. A single physical card
// cannot be the primary card in two slots, even when it plays both roles.
export function matchSupply(
  pools: Pick<RequirementPoolV11, "requirementId" | "requestedCount" | "oracleIds">[],
) {
  const slots = pools
    .flatMap((p) => Array.from({ length: p.requestedCount }, () => p))
    .sort((a, b) => a.oracleIds.length - b.oracleIds.length);
  const owner = new Map<string, number>(),
    missing: string[] = [];
  function place(slot: number, visited: Set<string>): boolean {
    for (const id of slots[slot].oracleIds) {
      if (visited.has(id)) continue;
      visited.add(id);
      const prev = owner.get(id);
      if (prev === undefined || place(prev, visited)) {
        owner.set(id, slot);
        return true;
      }
    }
    return false;
  }
  for (let i = 0; i < slots.length; i++) if (!place(i, new Set())) missing.push(slots[i].requirementId);
  return { matched: owner.size, requested: slots.length, missing };
}
