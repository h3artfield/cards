import { deckLinks } from "../semantic-visualization/deck-links";
import { isCollectionCommander } from "./collection-binder";
import type { CollectionCard } from "../types";
import { normalizeCardName } from "./owned-index";
export type Discovery = {
  from: string;
  to: string;
  reason: string;
  ids: string[];
  lead: string;
  weight: number;
  next?: string;
  follow?: string;
};
export function* searchPairs(
  cards: CollectionCard[],
  selected: Set<string>,
): Generator<number, Discovery[], unknown> {
  const byName = new Map<string, CollectionCard>();
  for (const c of cards) {
    if (
      c.status !== "owned" ||
      c.needsReview ||
      (c.category ?? "magic") !== "magic" ||
      !c.displayName ||
      !c.oracleText ||
      !c.colorIdentity ||
      c.legalities?.commander === "banned" ||
      c.legalities?.commander === "not_legal"
    )
      continue;
    const key = normalizeCardName(c.displayName);
    if (!byName.has(key) || selected.has(c.id)) byName.set(key, c);
  }
  const all = [...byName.values()];
  const leaders = all.filter(isCollectionCommander);
  const focus = all.filter((c) => selected.has(c.id));
  const active = selected.size ? focus : leaders;
  const results = new Map<string, Discovery[]>();
  const compare = (a: Discovery, b: Discovery) =>
    b.weight - a.weight || a.from.localeCompare(b.from) || a.to.localeCompare(b.to);
  const node = (c: CollectionCard) => ({
    name: c.displayName.trim(),
    typeLine: c.typeLine ?? "",
    oracleText: c.oracleText ?? "",
    mv: c.cmc,
  });

  // Chunk the search by anchor. No pair at a chunk boundary can lose its selected card.
  for (let i = 0; i < active.length; i += 12) {
    const anchors = active.slice(i, i + 12),
      names = new Set(anchors.map((c) => c.displayName.trim()));
    for (let j = 0; j < all.length; j += 90) {
      yield Math.floor(
        (((i / 12) * Math.ceil(all.length / 90) + j / 90) * 100) /
          (Math.ceil(active.length / 12) * Math.ceil(all.length / 90)),
      );
      const block = all.slice(j, j + 90);
      const rows = [...anchors, ...block];
      const map = new Map(rows.map((c) => [c.displayName.trim(), c]));
      for (const l of deckLinks(rows.map(node))) {
        if (!names.has(l.from) && !names.has(l.to)) continue;
        const a = map.get(l.from)!,
          b = map.get(l.to)!;
        const fits = (c: CollectionCard) =>
          [...a.colorIdentity!, ...b.colorIdentity!].every((p) => c.colorIdentity?.includes(p));
        const lead =
          [a, b].find((c) => isCollectionCommander(c) && fits(c)) ??
          (focus.length ? leaders.find(fits) : undefined);
        if (!lead && !focus.length) continue;
        const key = lead?.id ?? a.id;
        const top = results.get(key) ?? [];
        if (top.some((item) => item.ids.includes(a.id) && item.ids.includes(b.id) && item.ids.length === 2))
          continue;
        if (top.some((item) => item.from === l.from && item.to === l.to)) continue;
        top.push({
          from: l.from,
          to: l.to,
          reason: l.reason,
          lead: lead?.displayName ?? "",
          ids: [...new Set([a.id, b.id, ...(lead ? [lead.id] : [])])],
          weight: l.strength + Number(!!lead) + Number(selected.has(a.id) && selected.has(b.id)),
        });
        results.set(key, top.sort(compare).slice(0, 6));
      }
    }
  }
  const used = new Set<string>();
  const ranked = [...results.values()].flat().sort(compare);
  const featured = ranked
    .filter((r) => {
      const k = r.lead || r.from;
      if (used.has(k)) return false;
      used.add(k);
      return true;
    })
    .slice(0, 6);
  const picked = [...featured, ...ranked.filter((r) => !featured.includes(r))].slice(0, 6);
  // Probe a second event, requiring the third card to fit the same commander.
  const byId = new Map(all.map((c) => [c.id, c]));
  const anchors = picked
    .filter((r) => r.lead && r.ids.length === 2)
    .map((r) => byName.get(normalizeCardName(r.to))!)
    .filter(Boolean);
  if (anchors.length)
    for (let i = 0; i < all.length; i += 90) {
      yield 99;
      const links = deckLinks([...anchors, ...all.slice(i, i + 90)].map(node));
      for (const item of picked) {
        if (!item.lead || item.ids.length !== 2) continue;
        const lead = byName.get(normalizeCardName(item.lead))!;
        const link = links.find((l) => {
          if (l.from !== item.to || l.to === item.from) return false;
          const c = byName.get(normalizeCardName(l.to));
          return !!c && c.colorIdentity?.every((p) => lead.colorIdentity?.includes(p));
        });
        if (link) {
          const third = byName.get(normalizeCardName(link.to))!;
          if (!byId.has(third.id)) continue;
          item.next = link.to;
          item.follow = link.reason;
          item.ids.push(third.id);
        }
      }
    }
  return picked;
}
