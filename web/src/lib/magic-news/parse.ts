import type { MagicNewsCommander, MagicNewsDrop, SecretLairDrop, StandardSet } from "./types";

const COMMANDERS_MARKER = '{"commanders":{"edges":';

/** The homepage embeds the commander list. Their GraphQL endpoint only accepts their own saved queries. */
export function commandersFromEdhPage(html: string, limit = 30): MagicNewsCommander[] {
  const at = html.indexOf(COMMANDERS_MARKER);
  if (at < 0) return [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let i = at; i < html.length; i++) {
    const char = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth++;
    else if (char === "}") {
      depth--;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  if (end < 0) return [];
  const parsed = JSON.parse(html.slice(at, end)) as {
    commanders?: {
      edges?: Array<{
        node?: {
          name?: string;
          colorId?: string;
          breakdownUrl?: string;
          cards?: Array<{ imageUrls?: string[] }>;
          stats?: {
            conversionRate?: number;
            topCuts?: number;
            count?: number;
            metaShare?: number;
          };
        };
      }>;
    };
  };
  const rows: MagicNewsCommander[] = [];
  for (const edge of parsed.commanders?.edges ?? []) {
    const node = edge.node;
    const stats = node?.stats;
    if (!node?.name || stats?.conversionRate == null || stats.count == null) continue;
    rows.push({
      name: node.name,
      colors: node.colorId ?? "",
      href: node.breakdownUrl ? `https://edhtop16.com${node.breakdownUrl}` : "https://edhtop16.com/",
      imageUrl: node.cards?.[0]?.imageUrls?.[0] ?? null,
      imageUrls: (node.cards ?? [])
        .map((card) => card.imageUrls?.[0])
        .filter((url): url is string => Boolean(url)),
      conversionRate: stats.conversionRate,
      topCuts: stats.topCuts ?? 0,
      entries: stats.count,
      metaShare: stats.metaShare ?? 0,
    });
    if (rows.length >= limit) break;
  }
  return rows;
}

const DROP_TYPES = new Set(["expansion", "commander", "masters", "draft_innovation", "funny"]);
export const SHOP_TIME_ZONE = "America/Chicago";

export function shopDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SHOP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Most recent noon or 6pm in the shop's timezone, as a UTC timestamp. */
export function lastNewsRefreshMs(now = Date.now()): number {
  const parts = zonedParts(new Date(now), SHOP_TIME_ZONE);
  let year = Number(parts.year);
  let month = Number(parts.month);
  let day = Number(parts.day);
  const hour = Number(parts.hour) % 24;
  let slot = 18;
  if (hour >= 18) slot = 18;
  else if (hour >= 12) slot = 12;
  else {
    const previous = new Date(Date.UTC(year, month - 1, day));
    previous.setUTCDate(previous.getUTCDate() - 1);
    year = previous.getUTCFullYear();
    month = previous.getUTCMonth() + 1;
    day = previous.getUTCDate();
  }
  return zonedToUtc(year, month, day, slot, SHOP_TIME_ZONE);
}

function zonedParts(date: Date, timeZone: string): Record<string, string> {
  const bag: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date)) {
    if (part.type !== "literal") bag[part.type] = part.value;
  }
  return bag;
}

function zonedToUtc(year: number, month: number, day: number, hour: number, timeZone: string): number {
  const guess = Date.UTC(year, month - 1, day, hour, 0, 0);
  const parts = zonedParts(new Date(guess), timeZone);
  const wall = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second),
  );
  return guess - (wall - guess);
}

export function dropsFromScryfallSets(
  sets: Array<{ name?: string; code?: string; set_type?: string; released_at?: string | null }>,
  today: string,
): MagicNewsDrop[] {
  const end = shiftDate(today, 200);
  return sets
    .filter((set) => {
      const released = set.released_at ?? "";
      return (
        DROP_TYPES.has(set.set_type ?? "") &&
        released > today &&
        released <= end &&
        !/art series|tokens/i.test(set.name ?? "")
      );
    })
    .map((set) => ({
      name: set.name ?? set.code ?? "Set",
      code: (set.code ?? "").toUpperCase(),
      releasedAt: set.released_at ?? "",
      kind: set.set_type ?? "",
    }))
    .sort((a, b) => a.releasedAt.localeCompare(b.releasedAt) || a.name.localeCompare(b.name));
}

/** A set and its commander deck share a day. The timeline lists that release once. */
export function collapseReleaseSets(drops: MagicNewsDrop[]): MagicNewsDrop[] {
  const kept: MagicNewsDrop[] = [];
  for (const drop of drops) {
    const stem = releaseStem(drop.name);
    const match = kept.find(
      (row) => row.releasedAt.slice(0, 10) === drop.releasedAt.slice(0, 10) && stemsMatch(releaseStem(row.name), stem),
    );
    if (!match) {
      kept.push(drop);
      continue;
    }
    if (preferReleaseName(drop, match)) kept[kept.indexOf(match)] = drop;
  }
  return kept;
}

function releaseStem(name: string): string {
  return name
    .replace(/^marvel:\s*/i, "")
    .replace(/\s+commander$/i, "")
    .replace(/[^a-z0-9]+/gi, " ")
    .trim()
    .toLowerCase();
}

function stemsMatch(left: string, right: string): boolean {
  if (!left || !right) return false;
  return left === right || left.includes(right) || right.includes(left);
}

function preferReleaseName(next: MagicNewsDrop, current: MagicNewsDrop): boolean {
  const nextDeck = /\bcommander$/i.test(next.name);
  const currentDeck = /\bcommander$/i.test(current.name);
  if (currentDeck && !nextDeck) return true;
  if (!currentDeck && nextDeck) return false;
  return next.name.length > current.name.length;
}

export function secretLairsFromCards(
  cards: Array<{ name?: string; released_at?: string }>,
  today: string,
): SecretLairDrop[] {
  const oldest = shiftDate(today, -400);
  const byDate = new Map<string, string[]>();
  for (const card of cards) {
    const released = card.released_at ?? "";
    const name = card.name?.trim();
    if (!released || released < oldest || !name) continue;
    const names = byDate.get(released) ?? [];
    if (!names.includes(name)) names.push(name);
    byDate.set(released, names);
  }
  return [...byDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 8)
    .map(([releasedAt, names]) => ({ releasedAt, names: names.slice(0, 4) }));
}

export function standardFromRotation(
  sets: Array<{ name?: string; enterDate?: { exact?: string }; exitDate?: { exact?: string | null; rough?: string } }>,
  today: Date,
): { legal: StandardSet[]; nextRotation: string | null } {
  const legal = sets.filter((set) => {
    const enter = set.enterDate?.exact ? new Date(set.enterDate.exact) : null;
    const exit = set.exitDate?.exact ? new Date(set.exitDate.exact) : null;
    const name = set.name?.trim() ?? "";
    if (!enter || !name || /^[A-Z0-9]{3,6}$/.test(name)) return false;
    return enter <= today && (!exit || exit > today);
  });
  let next: { time: number; rough: string } | null = null;
  for (const set of legal) {
    const rough = set.exitDate?.rough ?? "";
    const exact = set.exitDate?.exact;
    const quarter = roughQuarter(rough);
    const time = Number.isFinite(quarter) ? quarter : exact ? Date.parse(exact) : Number.NaN;
    if (!Number.isFinite(time)) continue;
    if (!next || time < next.time) next = { time, rough };
  }
  return {
    legal: legal.map((set) => ({ name: set.name ?? "", rotates: set.exitDate?.rough ?? "" })),
    nextRotation: next?.rough || null,
  };
}

function roughQuarter(rough: string): number {
  const match = rough.match(/Q([1-4])\s+(\d{4})/);
  if (!match) return Number.NaN;
  return Number(match[2]) * 4 + Number(match[1]);
}

function shiftDate(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
