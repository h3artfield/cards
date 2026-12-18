import { profile, type Signal } from "../semantic-visualization/compositions";
import { inferredRoles } from "../semantic-visualization/card-clouds";
import type { DeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import {
  combinedGoldenOracleText,
  type GoldenCatalogOracleCard,
} from "../../../scripts/lib/load-golden-catalog-index";
import { blueprint } from "./blueprint";
import { jobs, jobsOf, targets, type Job, type Piece } from "./workshop";

type Entry = { c: GoldenCatalogOracleCard; jobs: Job[]; land: boolean };
type Index = {
  makes: Map<Signal, Entry[]>;
  uses: Map<Signal, Entry[]>;
  relays: Map<Signal, { entry: Entry; output: Signal }[]>;
  jobs: Map<Job, Entry[]>;
};
const indexes = new WeakMap<DeckResolutionCatalog, Index>();

function append<K, V>(index: Map<K, V[]>, key: K, item: V) {
  const bucket = index.get(key);
  if (bucket) bucket.push(item);
  else index.set(key, [item]);
}

// Cache only printed characteristics. Legality, exclusions and deck signals
// belong to each request (including when a ban changes without a restart).
function indexFor(cat: DeckResolutionCatalog) {
  const cached = indexes.get(cat);
  if (cached) return cached;
  const index: Index = { makes: new Map(), uses: new Map(), relays: new Map(), jobs: new Map() };
  for (const c of cat.byOracleId.values()) {
    if (!c.typeLine) continue;
    const land = /\bLand\b/.test(c.typeLine.split("//")[0]);
    const card = {
      name: c.canonicalName,
      typeLine: c.typeLine,
      oracleText: combinedGoldenOracleText(c).split("\n//\n")[0],
    };
    const { makes, uses, relays } = profile(card);
    const entry = {
      c,
      land,
      jobs: jobsOf({
        ...card,
        oracleId: c.oracleId,
        mv: c.manaValue ?? null,
        quantity: 1,
        key: c.oracleId,
        roles: inferredRoles(card),
        isCommander: false,
        land,
      }),
    };
    // Playing an ordinary land is not itself a reason to recommend it as ramp.
    for (const signal of makes) if (!land || signal !== "landfall") append(index.makes, signal, entry);
    // A trigger that damages your own new arrivals is a liability for a token deck.
    if (
      /whenever [^,]*creature [^,]*enters, [^.]*deals? [^.]*damage to (?:it|that creature)\b/i.test(
        card.oracleText,
      )
    )
      uses.delete("creature entry");
    for (const signal of uses) append(index.uses, signal, entry);
    for (const { input, output } of relays) append(index.relays, input, { entry, output });
    for (const job of entry.jobs) append(index.jobs, job, entry);
  }
  indexes.set(cat, index);
  return index;
}

type Hit = { c: GoldenCatalogOracleCard; weight: number; link: string };
type Support = { first: Piece; count: number; lead: boolean };
function note(signals: Map<Signal, Support>, key: Signal, card: Piece) {
  const s = signals.get(key) ?? { first: card, count: 0, lead: false };
  s.count++;
  s.lead ||= card.isCommander;
  signals.set(key, s);
}
function strength(s: Support) {
  return Math.min(5, s.count) + (s.lead ? 7 : 0);
}
function sortHits(hits: Hit[]) {
  return hits.sort((a, b) => b.weight - a.weight || a.c.canonicalName.localeCompare(b.c.canonicalName));
}

// Retrieve hypotheses, never proofs of combos or semantic neighbors. Separate
// channels keep ubiquitous triggers from crowding out a missing support role.
export function catalogCandidates(cat: DeckResolutionCatalog, cards: Piece[], colors: Set<string>) {
  const index = indexFor(cat);
  const made = new Map<Signal, Support>(),
    needed = new Map<Signal, Support>();
  const gaps = new Map<Job, number>(jobs.map((job, i) => [job, targets[i]]));
  const used = new Set(cards.map((c) => c.oracleId));
  for (const card of cards) {
    if (card.unknown) continue;
    const p = profile(card);
    for (const key of p.makes) note(made, key, card);
    for (const key of p.uses) note(needed, key, card);
    if (!card.isCommander) for (const job of jobsOf(card)) gaps.set(job, gaps.get(job)! - card.quantity);
  }
  // Only infer a family when the commander explicitly refers to it in rules text.
  const { family } = blueprint(cards);
  const leader = cards.find((c) => c.isCommander);
  if (family && leader) {
    const key: Signal = `entry of ${family.toLowerCase()}`;
    if (!needed.has(key)) note(needed, key, leader);
  }
  const fits = ({ c }: Entry) => !used.has(c.oracleId) && c.colorIdentity.every((color) => colors.has(color));
  const links = new Map<
    Entry,
    { feed?: { signal: Signal; score: number }; payoff?: { signal: Signal; score: number }; total: number }
  >();
  const bridges: Hit[] = [];
  function connect(entry: Entry, direction: "feed" | "payoff", signal: Signal, s: Support) {
    if (!fits(entry)) return;
    const match = links.get(entry) ?? { total: 0 };
    const score = strength(s);
    if (!match[direction] || score > match[direction].score) match[direction] = { signal, score };
    match.total += score;
    links.set(entry, match);
  }
  for (const [key, s] of made) {
    for (const entry of index.uses.get(key) ?? []) connect(entry, "payoff", key, s);
    for (const { entry, output } of index.relays.get(key) ?? []) {
      const end = needed.get(output);
      if (!end || (s.count === 1 && end.count === 1 && s.first === end.first) || !fits(entry)) continue;
      bridges.push({
        c: entry.c,
        link: key + ">" + output,
        weight: strength(s) + strength(end) - (entry.c.manaValue ?? 7) * 0.55,
      });
    }
  }
  for (const [key, s] of needed) {
    // A single incidental ETB is weak evidence for adding a blink package.
    if (key === "blink" && !s.lead && s.count < 3) continue;
    for (const entry of index.makes.get(key) ?? []) connect(entry, "feed", key, s);
  }
  function utility(entry: Entry) {
    if (entry.land) return -3;
    const mv = entry.c.manaValue ?? 7;
    return entry.jobs.filter((job) => gaps.get(job)! > 0).length * 1.25 - (mv === 0 ? 3 : mv) * 0.65;
  }
  const feeders: Hit[] = [],
    payoffs: Hit[] = [];
  for (const [entry, m] of links) {
    const base = utility(entry) + m.total * 0.35;
    if (m.feed) feeders.push({ c: entry.c, link: m.feed.signal, weight: base + m.feed.score });
    if (m.payoff) payoffs.push({ c: entry.c, link: m.payoff.signal, weight: base + m.payoff.score });
  }
  const support: Hit[] = [];
  for (const [job, gap] of gaps) {
    if (gap <= 0) continue;
    for (const entry of index.jobs.get(job) ?? []) {
      if (!fits(entry)) continue;
      support.push({
        c: entry.c,
        link: job,
        weight: utility(entry) + Math.min(10, links.get(entry)?.total ?? 0) * 0.5,
      });
    }
  }
  return {
    bridges: sortHits(bridges),
    feeders: sortHits(feeders),
    payoffs: sortHits(payoffs),
    support: sortHits(support),
  };
}
