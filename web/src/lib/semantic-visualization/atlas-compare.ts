import type { AtlasData, AtlasPoint, CardInfo, Neighbor } from "./atlas-types";
import { deckLinks } from "./deck-links";
import type { Piece } from "../professor-deck-editor/workshop";
import { cloudLabel } from "./card-clouds";

export function readAtlas(data: AtlasData) {
  const points = data.rows.map(([id, name, x, y, z, cluster]) => ({
    id,
    name,
    x: x / 1000,
    y: y / 1000,
    z: z / 1000,
    cluster,
  }));
  const byId = new Map(points.map((p) => [p.id, p]));
  const byName = new Map(points.map((p) => [p.name.toLowerCase(), p]));
  return { points, byId, byName };
}
export function deckDots(atlas: ReturnType<typeof readAtlas>, cards: Piece[]) {
  const included = new Map<string, Piece>();
  for (const c of cards) {
    const p = atlas.byId.get(c.oracleId) || atlas.byName.get(c.name.toLowerCase());
    if (p) included.set(p.id, c);
  }
  return included;
}
export function districtLabels(points: Map<string, AtlasPoint>, deck: Map<string, Piece>) {
  const groups = new Map<number, Map<string, string[]>>();
  for (const [id, c] of deck) {
    const p = points.get(id);
    if (!p) continue;
    const name = cloudLabel(c);
    const group = groups.get(p.cluster) ?? new Map<string, string[]>();
    const a = group.get(name) ?? [];
    a.push(id);
    group.set(name, a);
    groups.set(p.cluster, group);
  }
  const result: { ids: string[]; label: string }[] = [];
  for (const g of groups.values())
    for (const [label, ids] of g) if (ids.length >= 2) result.push({ label, ids });
  return result.sort((a, b) => b.ids.length - a.ids.length);
}
export function sharedTerms(row: Neighbor) {
  const matches = row.common.flatMap((s) => {
    const [k, v] = s.split("=");
    if (
      !v ||
      ![
        "role",
        "key",
        "engine",
        "uses",
        "makes",
        "gate",
        "mana",
        "tokens",
        "outcome",
        "tribe",
        "action",
      ].includes(k)
    )
      return [];
    return [
      v
        .replaceAll("_", " ")
        .replace(/subject /g, "")
        .replace("entry of ", "entry · "),
    ];
  });
  return [...new Set(matches)].slice(0, 3);
}
export function fitCard(c: CardInfo, colors: string[], inDeck: boolean) {
  if (inDeck) return "In deck";
  if (c.legal === false) return "Not Commander legal";
  if (c.colors.some((k) => !colors.includes(k))) return "Outside colors";
  return "Within colors";
}
export function readPair(a: CardInfo, b: Neighbor) {
  const trigger = (c: CardInfo) => c.text.match(/(?:when|whenever) ([^,\n]+),\s*([^.\n]+)/i);
  const first = trigger(a),
    second = trigger(b);
  if (first && second && first[1].toLowerCase() === second[1].toLowerCase()) {
    return "Both trigger when " + first[1] + ".";
  }
  if ([a, b].every((c) => /deals? X damage/i.test(c.text)))
    return "Both deal variable damage. Check what each one counts.";
  const roles = [a, b].map((c) =>
    cloudLabel({ typeLine: c.type, name: c.name, oracleText: c.text, roles: c.roles, mv: c.mv }),
  );
  if (roles[0] === roles[1] && roles[0] !== "Utility") return "Shared role · " + roles[0];
  const tags = sharedTerms(b).filter((t) => !t.includes("→"));
  return tags.length
    ? "Shared features · " + tags.join(" · ")
    : "Compare the conditions on each card before swapping.";
}
export function difference(a: CardInfo, b: CardInfo) {
  const apart = (s: RegExp) => s.test(b.text) && !s.test(a.text);
  const changes: string[] = [];
  const token = (s: string) => s.match(/create (?:a|an|one) ([^.\n]*?token[^.\n]*)/i)?.[1];
  const counts = (s: string) => s.match(/\bwhere X is the number of ([^.\n]+)/i)?.[1];
  const x = counts(a.text),
    y = counts(b.text);
  if (x && y && x !== y) changes.push("X changes from " + x + " to " + y + ".");
  const from = token(a.text),
    to = token(b.text);
  if (from && to && from !== to && /copy/i.test(from) !== /copy/i.test(to))
    changes.push(
      /copy/i.test(from)
        ? "The first card makes a copy. The second creates a token with its own characteristics."
        : "The second card makes a copy. The first creates a token with its own characteristics.",
    );

  if (apart(/\b(?:an opponent|your opponents|opponents?) (?:controls?|casts?)/i))
    changes.push("Depends on an opponent’s play.");
  if (apart(/once each turn|only once|first time/i)) changes.push("Check the once-per-turn limit.");
  if (apart(/nontoken/i)) changes.push("Requires a nontoken card or permanent.");
  if (apart(/combat damage to a player/i)) changes.push("Needs combat damage to a player.");
  if (apart(/whenever you cast/i) && /enters/.test(a.text))
    changes.push("Casting and entering happen at different times.");
  if (apart(/enters tapped/i)) changes.push("Enters tapped.");
  if (apart(/this turn/i)) changes.push("Check the end-of-turn limit.");
  if (a.mv !== b.mv && Number.isFinite(b.mv) && Number.isFinite(a.mv))
    changes.push("Mana value " + a.mv + " → " + b.mv + ".");
  return changes.slice(0, 2).join(" ");
}

// deckLinks tests pairs independently. Evaluate one batch, retaining only
// edges to the original list. Two suggested cards cannot support one another.
export function compareNeighbors(cards: Piece[], out: Piece, neighbors: CardInfo[]) {
  const others = cards.filter((c) => c.key !== out.key);
  const partners = new Set(others.map((c) => c.name));
  const compare = (name: string, links: ReturnType<typeof deckLinks>) =>
    new Set(
      links.flatMap((l) =>
        l.from === name && partners.has(l.to)
          ? [l.to]
          : l.to === name && partners.has(l.from)
            ? [l.from]
            : [],
      ),
    );
  const before = compare(out.name, deckLinks(cards));
  const links = deckLinks([
    ...others,
    ...neighbors.map((b) => ({ name: b.name, typeLine: b.type, oracleText: b.text, mv: b.mv })),
  ]);
  return new Map(
    neighbors.map((b) => {
      const after = compare(b.name, links);
      return [
        b.id,
        {
          gained: [...after].filter((k) => !before.has(k)),
          lost: [...before].filter((k) => !after.has(k)),
          kept: [...after].filter((k) => before.has(k)),
        },
      ] as const;
    }),
  );
}
