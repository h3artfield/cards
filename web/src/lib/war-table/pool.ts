import { commanderNameToSlug, fetchEdhrecCommanderMeta } from "@/lib/deck-builder/edhrec-client";
import { matchProfessorDeckCardsInStoreInventory } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import {
  frontName,
  imageOf,
  legalIn,
  oracleOf,
  scryCollection,
  scryFailures,
  scryNamed,
  scryPlainPrint,
  scrySearch,
  usdOf,
  type ScryCard,
} from "./scryfall";

/**
 * Everything the War Table needs for one commander: its ranks (jobs) with
 * targets, a pool of real cards for each rank, the lands for the camp, and the
 * hooks that join cards with a reason. Built from EDHREC (what this commander's
 * decks play) and Scryfall's oracle tags (what each card does).
 */

export type WarTableRank = {
  key: string;
  n: string;
  d: string;
  t: number;
  c: string;
  kind: string;
};

export type WarTableCard = {
  r: number;
  name: string;
  mv: number;
  type: string;
  /** s = staple, y = synergy pick, w = wild card */
  tag: "s" | "y" | "w";
  rel: "" | "m" | "r";
  why: string;
  stat?: string;
  /** EDHREC synergy with this commander (-1..1); 0 when unknown. Ranks arcs and swaps. */
  syn: number;
  /** Share of this commander's decks that play the card (0..1); null when EDHREC does not list it for this commander. */
  incl: number | null;
  rarity?: string;
  col: string;
  img?: string;
  gc?: boolean;
  hooks: string[];
  /** Full type line and rules text, for the table's own matching. */
  line: string;
  text: string;
  /** Cheapest Scryfall USD price of any finish, for the budget slider. */
  usd?: number | null;
  /** Printed mana cost ("{2}{U}{U}"), for the colours the spells need. */
  cost?: string;
  stock?: { qty: number; price: number | null };
};

/** A land for the camp, with the colours of mana it can make ("WUBRGC"). */
export type WarTableLand = { name: string; img?: string; produces?: string };

export type WarTablePool = {
  commander: {
    name: string;
    identity: string;
    mv: number;
    type: string;
    why: string;
    col: string;
    img?: string;
    hooks: string[];
    /** Full type line, rules text, mana cost and power/toughness, read aloud during the study. */
    line: string;
    text: string;
    cost: string;
    pt?: string;
    keywords: string[];
    /** A plain-frame printing, so each study line can light up the part of the card it reads. */
    study?: { img: string; text: string; flavor: string; frame: string };
  };
  /** What this commander's decks on EDHREC hold on average. */
  stats?: {
    decks: number;
    types: Record<string, number>;
    curve: Record<string, number>;
  };
  ranks: WarTableRank[];
  cards: WarTableCard[];
  lands: WarTableLand[];
  landCount: number;
  /** Readable names for the hooks, for arc tooltips ("tokens", "Elves"). */
  hookLabels: Record<string, string>;
  /** The same hooks as regular expressions, so cards brought in later can link too. */
  hookPatterns: Record<string, string>;
  source: string;
  /** EDHREC's cards for this commander that matched no Scryfall card by name, for checking the lookup. */
  unmatched?: string[];
};

/** A name reduced to lowercase letters and digits, front face only: "Lim-Dûl's Vault" and "lim duls vault" match. */
function looseName(name: string): string {
  return name
    .split(" // ")[0]!
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const ROLES: Array<{
  key: string;
  n: string;
  d: string;
  t: number;
  c: string;
  kind: string;
  query: string;
  /** Rank only exists in these colours. */
  needs?: string;
}> = [
  { key: "wipe", n: "Bellringers", d: "Board wipes", t: 3, c: "#e3a35a", kind: "bell", query: "otag:board-wipe" },
  { key: "counter", n: "Hushmonks", d: "Counterspells", t: 3, c: "#7fb3e6", kind: "hush", query: "otag:counterspell", needs: "U" },
  { key: "removal", n: "Snuffers", d: "Removal", t: 8, c: "#b9d96c", kind: "kill", query: "otag:removal -otag:board-wipe -t:land" },
  { key: "tutor", n: "Keyhounds", d: "Tutors", t: 2, c: "#d6b4f0", kind: "key", query: "otag:tutor -otag:ramp -t:land" },
  { key: "protection", n: "Parasol Guards", d: "Protection", t: 3, c: "#c9c2f0", kind: "guard", query: "(otag:protects-creature or otag:protection or otag:gives-hexproof or otag:gives-indestructible) -t:land" },
  { key: "recursion", n: "Sextons", d: "Recursion", t: 2, c: "#a3a07a", kind: "sexton", query: "otag:recursion -t:land", needs: "BG" },
  { key: "ramp", n: "Wellkeepers", d: "Ramp", t: 10, c: "#7fc8a9", kind: "well", query: "otag:ramp -t:land" },
  { key: "draw", n: "Archivists", d: "Card draw", t: 9, c: "#8fb8ea", kind: "draw", query: "(otag:draw or otag:card-advantage) -t:land" },
  // Board finishers and spell finishers both, so a spellslinger is never handed an anthem; the table picks by how the deck wins.
  { key: "finisher", n: "Closers", d: "Finishers", t: 3, c: "#f27d72", kind: "fin", query: '((o:"creatures you control get +" or o:"additional combat" or otag:extra-combat) mv>=4) or o:"you win the game" or o:"each opponent loses" or o:"damage to each opponent" or ((t:instant or t:sorcery) o:"X damage")' },
];

const NONLAND_SLOTS = 63;
const LAND_COUNT = 36;
const ROLE_POOL = 20;

const HOOKS: Array<{ id: string; label: string; re: RegExp }> = [
  { id: "tokens", label: "tokens", re: /\btokens?\b/i },
  { id: "counters", label: "counters", re: /\+1\/\+1 counters?|\bproliferate\b|\bcounters? on\b/i },
  { id: "graveyard", label: "the graveyard", re: /graveyard/i },
  { id: "sacrifice", label: "sacrificing creatures", re: /\bsacrific/i },
  { id: "artifacts", label: "artifacts", re: /\bartifacts?\b/i },
  { id: "enchantments", label: "enchantments", re: /\benchantments?\b/i },
  { id: "spells", label: "casting instants and sorceries", re: /instant or sorcery|noncreature spell/i },
  { id: "lifegain", label: "gaining life", re: /\bgains? [^.]{0,20}life|\blifelink\b/i },
  { id: "landfall", label: "lands entering", re: /\blandfall\b|whenever a land|lands? you control enters?/i },
  { id: "combat", label: "attacking", re: /\bwhenever [^.]{0,40}attacks?\b|combat damage to a player/i },
  { id: "draw", label: "drawing cards", re: /whenever you draw|second card each turn/i },
  { id: "etb", label: "creatures entering", re: /whenever (?:a|another|one or more) [^.]{0,30}creatures? [^.]{0,20}enters?/i },
  { id: "mana", label: "big mana", re: /\bx\b[^.]{0,30}(?:costs?|spell)|\{x\}/i },
];

const COMMON_SUBTYPE_WORDS = new Set([
  "Creature", "Legendary", "Token", "Player", "Opponent", "Commander", "Whenever", "When", "At", "Each", "Target", "Return", "Search", "Exile", "Draw", "Put", "Create", "You", "Your", "If", "Then", "Until", "As", "Equip", "Flying", "Trample", "Haste", "Ward", "Vigilance",
]);

/** "Flying, vigilance, deathtouch, lifelink": keywords, not what the card is about. */
function isKeywordLine(line: string): boolean {
  const parts = line.split(",").map((p) => p.trim());
  return !/[.:]/.test(line) && parts.every((p) => p.split(/\s+/).length <= 3);
}

/** Rules lines without reminder text, keyword-only lines or lines that were only reminder text. */
function rulesLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/\([^)]*\)/g, "").trim())
    .filter((line) => line && !isKeywordLine(line));
}

function cardHooks(rawText: string, typeLine: string, tribes: string[]): string[] {
  const text = rulesLines(rawText).join("\n");
  const out = HOOKS.filter((h) => h.re.test(text)).map((h) => h.id);
  for (const tribe of tribes) {
    if (tribeRegex(tribe).test(`${typeLine} ${text}`)) out.push(`tribe:${tribe}`);
  }
  return out;
}

const IRREGULAR_PLURALS: Record<string, string> = {
  Elf: "Elves", Dwarf: "Dwarves", Wolf: "Wolves", Werewolf: "Werewolves", Fungus: "Fungi",
  Octopus: "Octopuses", Sphinx: "Sphinxes", Fox: "Foxes", Ox: "Oxen", Mouse: "Mice", Human: "Humans",
};

function tribePlural(tribe: string): string {
  if (IRREGULAR_PLURALS[tribe]) return IRREGULAR_PLURALS[tribe]!;
  if (/[^aeiou]y$/.test(tribe)) return `${tribe.slice(0, -1)}ies`;
  if (/(s|x|ch|sh)$/.test(tribe)) return `${tribe}es`;
  return `${tribe}s`;
}

function tribeRegex(tribe: string): RegExp {
  return new RegExp(`\\b(?:${tribe}|${tribePlural(tribe)})\\b`);
}

export function hookLabel(id: string): string {
  if (id.startsWith("tribe:")) return tribePlural(id.slice(6));
  return HOOKS.find((h) => h.id === id)?.label ?? id;
}

/** Creature types the commander's text names ("Elves", "Dragon"), from its own type line or text. */
function commanderTribes(commander: ScryCard): string[] {
  const text = oracleOf(commander);
  const sub = (commander.type_line ?? "").split("—")[1]?.trim().split(/\s+/) ?? [];
  const named = [...text.matchAll(/\b([A-Z][a-z]+)s?\b/g)].map((m) => m[1]!).filter((w) => !COMMON_SUBTYPE_WORDS.has(w));
  return [...new Set(sub.filter((s) => named.includes(s) || tribeRegex(s).test(text)))];
}

function colOf(identity: string[]): string {
  if (!identity.length) return "A";
  if (identity.length > 1) return "M";
  return identity[0]!;
}

/** The card's first rules sentence, whole. Shown as "what it does", never cut mid-sentence. */
function shortWhy(card: ScryCard): string {
  const line = (rulesLines(oracleOf(card))[0] ?? "").trim();
  if (!line) return card.type_line ?? "";
  const sentence = line.match(/^.+?[.!](?=\s|$)/)?.[0] ?? line;
  return sentence.length <= 220 ? sentence : line.split(/[,;]/)[0]!.trim() + ".";
}

function cardType(card: ScryCard): string {
  return (card.type_line ?? "Card").split(" — ")[0]!.split(" // ")[0]!.trim();
}

const IDENTITY_ORDER = "WUBRG";
function identityKey(identity: string[]): string {
  return IDENTITY_ORDER.split("").filter((c) => identity.includes(c)).join("");
}

type RolePools = Map<string, ScryCard[]>;
const rolePoolCache = new Map<string, { at: number; pools: RolePools }>();
const poolCache = new Map<string, { at: number; pool: WarTablePool }>();
const DAY = 24 * 60 * 60 * 1000;

async function rolePoolsFor(identity: string): Promise<RolePools> {
  const cached = rolePoolCache.get(identity);
  if (cached && Date.now() - cached.at < DAY) return cached.pools;
  const scope = ` id<=${identity.toLowerCase() || "c"} f:commander game:paper -t:basic`;
  const pools: RolePools = new Map();
  const failedBefore = scryFailures();
  const results = await Promise.all(
    ROLES.map((role) => scrySearch(`(${role.query})${scope}`).then((cards) => [role.key, cards] as const)),
  );
  for (const [key, cards] of results) pools.set(key, cards);
  if (scryFailures() === failedBefore) rolePoolCache.set(identity, { at: Date.now(), pools });
  return pools;
}

function inclusionStat(inclusion: number, synergy: number, commander: string): string | undefined {
  if (!(inclusion > 0)) return undefined;
  const pct = Math.round(inclusion * 100);
  const syn = Math.round(synergy * 100);
  return `In ${pct}% of ${commander.split(",")[0]} decks${syn >= 10 ? ` · +${syn}% synergy` : ""}`;
}

export async function buildWarTablePool(input: {
  storeSlug: string;
  commanderName: string;
}): Promise<WarTablePool | { error: string }> {
  const key = `${input.storeSlug}|${input.commanderName.toLowerCase()}`;
  const cached = poolCache.get(key);
  if (cached && Date.now() - cached.at < DAY / 4) return cached.pool;

  const failedBefore = scryFailures();
  const commander = await scryNamed(input.commanderName);
  if (!commander) return { error: `I could not find a card called ${input.commanderName}.` };
  const canLead =
    /legendary/i.test(commander.type_line ?? "") &&
    (/creature/i.test(commander.type_line ?? "") || /can be your commander/i.test(oracleOf(commander)));
  if (commander.legalities?.commander !== "legal" || !canLead) {
    return { error: `${commander.name} cannot be a commander.` };
  }
  const commanderName = frontName(commander);
  const identity = identityKey(commander.color_identity ?? []);
  const tribes = commanderTribes(commander);
  const commanderHooks = cardHooks(oracleOf(commander), commander.type_line ?? "", tribes);

  const [edhrec, rolePools, plainPrint] = await Promise.all([
    fetchEdhrecCommanderMeta(commanderNameToSlug(commander.name)),
    rolePoolsFor(identity),
    scryPlainPrint(commander),
  ]);
  const recs = (edhrec?.recommendations ?? []).filter((r) => r.name && r.name !== commander.name);
  // Matched on a loose form of the name, so accents, punctuation and the back face of a two-faced card never cost a card its play rate.
  const edhrecByName = new Map(recs.map((r) => [looseName(r.name), r]));

  // Ranks this commander gets, with the theme taking whatever the template leaves.
  const roles = ROLES.filter(
    (role) =>
      (!role.needs || role.needs.split("").some((c) => identity.includes(c))) &&
      (rolePools.get(role.key)?.length ?? 0) >= 3,
  );
  const roleSlots = roles.reduce((sum, role) => sum + role.t, 0);
  const theme = Math.max(10, NONLAND_SLOTS - roleSlots);
  const ranks: WarTableRank[] = [
    { key: "engine", n: "Millwrights", d: "Theme engine", t: Math.ceil(theme * 0.6), c: "#f0c36a", kind: "make" },
    { key: "payoff", n: "Gleaners", d: "Theme payoffs", t: theme - Math.ceil(theme * 0.6), c: "#f29e6d", kind: "pay" },
    ...roles.map(({ key, n, d, t, c, kind }) => ({ key, n, d, t, c, kind })),
  ];
  const rankIndex = new Map(ranks.map((rank, i) => [rank.key, i]));

  // Card objects for the EDHREC cards (lands kept apart for the camp), fetched alongside the lands.
  const edhrecNonland = recs.filter((r) => !/land/i.test(r.category)).slice(0, 220);
  const edhrecLands = recs.filter((r) => /land/i.test(r.category));
  const landNames = edhrecLands.map((r) => r.name).slice(0, 40);
  const [fetched, fetchedLands] = await Promise.all([
    scryCollection(edhrecNonland.map((r) => r.name)),
    landNames.length ? scryCollection(landNames) : Promise.resolve([] as ScryCard[]),
  ]);
  const byName = new Map<string, ScryCard>();
  for (const card of fetched) byName.set(looseName(frontName(card)), card);

  const cards: WarTableCard[] = [];
  const taken = new Set<string>([commanderName]);
  const roleOf = new Map<string, string>();
  // Each card does the job of the first role that claims it (wipe before removal, removal before ramp…).
  for (const role of roles) {
    for (const card of rolePools.get(role.key) ?? []) {
      const name = frontName(card);
      if (!roleOf.has(name)) roleOf.set(name, role.key);
      if (!byName.has(looseName(name))) byName.set(looseName(name), card);
    }
  }

  const push = (card: ScryCard, rankKey: string, tag: WarTableCard["tag"]) => {
    const name = frontName(card);
    const r = rankIndex.get(rankKey);
    if (r == null || taken.has(name) || !legalIn(card, identity)) return;
    if (/\bland\b/i.test(card.type_line ?? "") && !/creature/i.test(card.type_line ?? "")) return;
    taken.add(name);
    const rec = edhrecByName.get(looseName(name));
    const hooks = cardHooks(oracleOf(card), card.type_line ?? "", tribes).filter(
      (h) => commanderHooks.length === 0 || commanderHooks.includes(h),
    );
    cards.push({
      r,
      name,
      mv: Math.round(card.cmc ?? 0),
      type: cardType(card),
      tag,
      rel: rankKey === "engine" ? "m" : rankKey === "payoff" ? "r" : "",
      why: shortWhy(card),
      stat: rec ? inclusionStat(rec.inclusion, rec.synergy, commanderName) : undefined,
      syn: rec?.synergy ?? 0,
      incl: rec && rec.inclusion > 0 ? rec.inclusion : null,
      rarity: card.rarity,
      col: colOf(card.color_identity ?? []),
      img: imageOf(card),
      gc: Boolean(card.game_changer),
      hooks,
      line: card.type_line ?? "",
      text: oracleOf(card).slice(0, 500),
      usd: usdOf(card),
      cost: card.mana_cost || card.card_faces?.[0]?.mana_cost || undefined,
    });
  };

  // EDHREC cards first: they are what this commander's decks actually play.
  const ordered = [...edhrecNonland].sort((a, b) => b.inclusion + b.synergy - (a.inclusion + a.synergy));
  const unmatched: string[] = [];
  for (const rec of ordered) {
    const card = byName.get(looseName(rec.name));
    if (!card) {
      unmatched.push(rec.name);
      continue;
    }
    const role = roleOf.get(frontName(card));
    const tag: WarTableCard["tag"] = rec.synergy >= 0.25 ? "y" : rec.inclusion >= 0.3 ? "s" : "w";
    if (role) {
      push(card, role, tag);
    } else {
      const text = oracleOf(card);
      const payoff = /\bfor each\b|creatures you control get|whenever (?:a|another|one or more)\b/i.test(text);
      push(card, payoff ? "payoff" : "engine", tag);
    }
  }
  // Then fill each role from the format-wide staples in these colours, plus the most played cheap ones,
  // so a tight budget still has cards to offer in every rank.
  for (const role of roles) {
    const have = cards.filter((c) => c.r === rankIndex.get(role.key)).length;
    const mine = (rolePools.get(role.key) ?? []).filter((card) => roleOf.get(frontName(card)) === role.key);
    const fill = (from: ScryCard[], n: number, tag: WarTableCard["tag"]) => {
      for (const card of from) {
        if (n <= 0) break;
        const before = cards.length;
        push(card, role.key, tag);
        if (cards.length > before) n--;
      }
    };
    fill(mine, Math.max(0, ROLE_POOL - have), "s");
    for (const [ceiling, n] of [[0.25, 5], [1, 5]] as const) {
      fill(mine.filter((card) => (usdOf(card) ?? Infinity) <= ceiling), n, "w");
    }
  }

  // Lands: EDHREC's lands for this commander, then format staples in these colours.
  const asLand = (card: ScryCard): WarTableLand => ({
    name: frontName(card),
    img: imageOf(card),
    produces: (card.produced_mana ?? []).join(""),
  });
  const lands: WarTableLand[] = fetchedLands
    .filter((card) => legalIn(card, identity) && !/basic/i.test(card.type_line ?? ""))
    .map(asLand);
  if (lands.length < 12) {
    const more = await scrySearch(`t:land -t:basic id<=${identity.toLowerCase() || "c"} f:commander game:paper`);
    for (const card of more) {
      if (lands.length >= 20) break;
      if (!lands.some((l) => l.name === frontName(card))) lands.push(asLand(card));
    }
  }

  // Lodge stock and price, as labels only.
  try {
    const stock = await matchProfessorDeckCardsInStoreInventory({
      storeSlug: input.storeSlug,
      cardNames: cards.map((c) => c.name),
    });
    for (const card of cards) {
      const entry = stock.inventoryByName[card.name];
      if (entry && entry.quantity > 0) card.stock = { qty: entry.quantity, price: entry.listPrice };
    }
  } catch {
    // Stock labels are a bonus; the table works without them.
  }

  const front = commander.card_faces?.[0];
  const power = commander.power ?? front?.power;
  const toughness = commander.toughness ?? front?.toughness;
  const types = edhrec?.typeCounts;
  const pool: WarTablePool = {
    commander: {
      name: commanderName,
      identity,
      mv: Math.round(commander.cmc ?? 0),
      type: cardType(commander),
      why: shortWhy(commander),
      col: colOf(commander.color_identity ?? []),
      img: imageOf(commander),
      hooks: commanderHooks,
      line: (commander.type_line ?? "").split(" // ")[0]!,
      text: commander.oracle_text ?? front?.oracle_text ?? "",
      cost: commander.mana_cost || front?.mana_cost || "",
      pt: power != null && toughness != null ? `${power}/${toughness}` : undefined,
      keywords: commander.keywords ?? [],
      study: plainPrint?.image_uris?.large
        ? {
            img: plainPrint.image_uris.large,
            text: plainPrint.oracle_text ?? "",
            flavor: plainPrint.flavor_text ?? "",
            frame: plainPrint.frame ?? "",
          }
        : undefined,
    },
    stats:
      edhrec && types && (edhrec.numDecks ?? 0) > 0
        ? { decks: edhrec.numDecks ?? 0, types, curve: edhrec.manaCurve ?? {} }
        : undefined,
    ranks,
    cards,
    lands: lands.slice(0, 20),
    landCount: LAND_COUNT,
    hookLabels: Object.fromEntries(
      [...new Set([...commanderHooks, ...cards.flatMap((c) => c.hooks)])].map((id) => [id, hookLabel(id)]),
    ),
    hookPatterns: Object.fromEntries(
      commanderHooks.map((id) => [
        id,
        id.startsWith("tribe:") ? tribeRegex(id.slice(6)).source : (HOOKS.find((h) => h.id === id)?.re.source ?? id),
      ]),
    ),
    source: edhrec ? "edhrec+scryfall" : "scryfall",
    unmatched,
  };
  // Every card that ends up without a play rate, by area, and every EDHREC name that matched no card.
  const noData: Record<string, string[]> = {};
  for (const card of cards) if (card.incl == null) (noData[ranks[card.r]!.d] ??= []).push(card.name);
  console.info(
    JSON.stringify({
      msg: "war-table play rate lookup",
      commander: commanderName,
      edhrecCards: recs.length,
      unmatched,
      noData,
    }),
  );
  // A pool built while Scryfall was refusing requests is short of cards; serve it, but build again next time.
  if (scryFailures() === failedBefore) poolCache.set(key, { at: Date.now(), pool });
  return pool;
}
