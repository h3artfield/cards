import type { Group, LibrarySort } from "./visual-library";

export type Arrangement = {
  active: boolean;
  base: LibrarySort;
  piles: Record<string, string[]>;
};

export function readArrangement(raw: string | null): Arrangement | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (value?.piles && typeof value.piles === "object" &&
        ["mana", "name", "type", "artist", "color"].includes(value.base)) return value;
  } catch { /* Ignore a damaged browser preference. */ }
  return null;
}

export function pileId(group: Group, label: string) {
  return JSON.stringify([group === "Type and Tag" ? "Type" : group, label]);
}

export function inOrder<T extends {key: string}>(rows: T[], keys?: string[]) {
  if (!Array.isArray(keys)) return rows;
  const rank = new Map(keys.map((key, i) => [key, i]));
  return [...rows].sort((a, b) => (rank.get(a.key) ?? keys.length) - (rank.get(b.key) ?? keys.length));
}

// A drop takes the destination's slot. Filtered-out cards keep their original slots.
export function reposition(all: string[], visible: string[], from: string, to: string) {
  const start = visible.indexOf(from), end = visible.indexOf(to);
  if (start < 0 || end < 0 || start === end) return null;
  const shown = new Set(visible);
  const result = [...visible];
  result.splice(start, 1);
  result.splice(end, 0, from);
  let index = 0;
  return all.map(key => shown.has(key) ? result[index++] : key);
}
