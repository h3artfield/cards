import type { WizardsSignal } from "../magic-news/types";
import { BRACKET_SOURCE, cardKey } from "../bracket-policy/december-2026";
export type Bulletin = Pick<
  WizardsSignal,
  "cardName" | "type" | "title" | "sourceUrl" | "publishedAt" | "format" | "fact" | "effectiveAt"
>;
const publishedAt = "2026-12-14T00:00:00.000Z";
const sourceUrl =
  "https://magic.wizards.com/en/news/announcements/commander-banned-and-restricted-december-14-2026";
export const baseline: Bulletin[] = [
  ...["Griselbrand", "Sylvan Primordial"].map((cardName) => ({
    cardName,
    type: "unban" as const,
    format: "Commander",
    publishedAt,
    effectiveAt: publishedAt,
    sourceUrl,
    title: "Commander unbans",
    fact: cardName + " returned to Commander and counts as a Game Changer.",
  })),
  {
    cardName: "",
    type: "rules_update",
    format: "Commander",
    publishedAt,
    sourceUrl: BRACKET_SOURCE,
    title: "Commander brackets changed",
    fact: "Check permanent fast mana separately. Count cards in the command zone and review intentional two-card finishes.",
  },
];
export function officialNews(rows: Bulletin[], now = Date.now()): Bulletin[] {
  const unique = new Map<string, Bulletin>();
  for (const row of [...rows, ...baseline]) {
    const date = Date.parse(row.publishedAt);
    if (
      !Number.isFinite(date) ||
      date > now ||
      !/^https:\/\/magic\.wizards\.com\/en\/news\/[a-z0-9/_-]+\/?$/i.test(row.sourceUrl)
    )
      continue;
    const { type, format, sourceUrl, publishedAt, effectiveAt } = row;
    const item = {
      type,
      format,
      sourceUrl,
      publishedAt,
      effectiveAt,
      cardName: row.cardName.trim(),
      title: row.title.slice(0, 160),
      fact: row.fact.slice(0, 360),
    };
    const id = [sourceUrl, format, cardKey(item.cardName), type].join("|");
    if (!unique.has(id)) unique.set(id, item);
  }
  return [...unique.values()].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}
export function relevantNews(rows: Bulletin[], names: string[], limit = 12) {
  const keys = new Set(names.map(cardKey));
  const matched = rows.filter((r) => r.cardName && keys.has(cardKey(r.cardName)));
  const broader = rows.filter(
    (r) =>
      !r.cardName &&
      (r.type === "card_news" ||
        r.type === "rules_update" ||
        /commander|bracket|deck.?build|rules|mechanic/i.test(r.title + " " + r.format)),
  );
  return [...matched, ...broader].slice(0, limit);
}
export function cautionFor(rows: Bulletin[], name: string, now = Date.now()) {
  const events = rows
    .filter(
      (r) =>
        r.cardName &&
        cardKey(name) === cardKey(r.cardName) &&
        /^commander$/i.test(r.format) &&
        Date.parse(r.effectiveAt || r.publishedAt) <= now,
    )
    .sort((a, b) => Date.parse(b.effectiveAt || b.publishedAt) - Date.parse(a.effectiveAt || a.publishedAt));
  return events.find((r) => r.type === "ban" || r.type === "unban")?.type === "ban";
}
