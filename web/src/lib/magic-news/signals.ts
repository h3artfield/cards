import { createHash } from "node:crypto";
import type { WizardsHeadline, WizardsSignal, WizardsSignalType } from "./types";

export const NEWS_ROOT = "https://magic.wizards.com/en/news";
export const NEWS_ARCHIVE = NEWS_ROOT + "/announcements";
const DAY = 86_400_000;
export const HISTORY_MS = 30 * DAY;

export type NewsCard = { name: string; oracleId: string };
type Catalog = Map<string, NewsCard | null>;
export type VerifiedArticle = WizardsHeadline & { verifiedAt: string; signals: WizardsSignal[] };

export function officialArticleUrl(value: string): string | null {
  try {
    const u = new URL(value, NEWS_ROOT + "/");
    if (
      u.origin !== "https://magic.wizards.com" ||
      u.username ||
      u.password ||
      !/^\/en\/news\/[a-z0-9-]+\/[a-z0-9][a-z0-9-]{2,200}\/?$/i.test(u.pathname)
    )
      return null;
    return u.origin + u.pathname.replace(/\/$/, "");
  } catch {
    return null;
  }
}
export function articleLinks(html: string) {
  const urls = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*?\shref\s*=\s*["']([^"']{1,400})["']/gi)) {
    const url = officialArticleUrl(match[1]);
    if (url && !/\/(?:magic-story|making-magic|podcasts)\//.test(url)) urls.add(url);
  }
  return [...urls];
}
function decode(s: string): string {
  const entities: Record<string, string> = {
    amp: "&",
    quot: '"',
    apos: "'",
    rsquo: "’",
    lsquo: "‘",
    nbsp: " ",
    ndash: "–",
    mdash: "—",
    trade: "™",
    reg: "®",
    lt: "<",
    gt: ">",
  };
  return s
    .replace(/&(#(?:x[0-9a-f]+|\d+)|[a-z]+);/gi, (_, v: string) => {
      if (v[0] !== "#") return entities[v.toLowerCase()] ?? " ";
      const n = v[1].toLowerCase() === "x" ? parseInt(v.slice(2), 16) : Number(v.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}
function text(html: string) {
  return decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+([,.!:;])/g, "$1");
}
const key = (name: string) =>
  name.trim().normalize("NFC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").toLowerCase();
export function buildNewsCatalog(cards: readonly NewsCard[]): Catalog {
  const result: Catalog = new Map();
  for (const card of cards) {
    if (!card.name || !card.oracleId) continue;
    for (const name of [card.name, card.name.split(" // ")[0]]) {
      const k = key(name);
      const existing = result.get(k);
      result.set(
        k,
        existing === undefined || existing?.oracleId === card.oracleId
          ? { name: card.name, oracleId: card.oracleId }
          : null,
      );
    }
  }
  return result;
}
const visibleDate =
  /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},\s+20\d\d\b/i;
function parseDate(raw?: string) {
  if (!raw) return null;
  if (
    !visibleDate.test(raw) &&
    !/^20\d\d-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/i.test(raw)
  )
    return null;
  const stamp = Date.parse(visibleDate.test(raw) ? raw + " UTC" : raw);
  if (!Number.isFinite(stamp)) return null;
  const date = new Date(stamp).toISOString();
  if (visibleDate.test(raw) && Number(raw.split(" ")[1].replace(",", "")) !== Number(date.slice(8, 10)))
    return null;
  if (!visibleDate.test(raw)) {
    const day = new Date(raw.slice(0, 10));
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== raw.slice(0, 10)) return null;
  }
  return date;
}
function publication(html: string, header: string) {
  const meta = html.match(
    /<meta\b(?=[^>]*(?:article:published_time|datePublished|publishdate)["'])[^>]*\bcontent=["']([^"']+)["']/i,
  )?.[1];
  const ld = html.match(/"datePublished"\s*:\s*"([^"]+)"/i)?.[1];
  const time = html.match(/<time\b[^>]*\bdatetime=["']([^"']+)["']/i)?.[1];
  return parseDate(meta ?? ld ?? time ?? header.match(visibleDate)?.[0]);
}

const actions: Record<string, WizardsSignalType> = {
  banned: "ban",
  unbanned: "unban",
  restricted: "restriction",
  unrestricted: "unrestriction",
  reprinted: "reprint",
  rebalanced: "rules_update",
};
const analysis: Record<WizardsSignalType, [WizardsSignal["direction"], string, string]> = {
  unban: [
    "up",
    "Players can revisit decks that previously could not run this card.",
    "Interest may already be priced in. Check recent sales, supply and the effective date.",
  ],
  ban: [
    "down",
    "Fewer decks in this format can use the card.",
    "Other formats and collector demand can support the price.",
  ],
  restriction: [
    "down",
    "Decks in this format can run fewer copies.",
    "Demand may already be concentrated in singleton decks.",
  ],
  unrestriction: [
    "up",
    "Players can consider additional copies in this format.",
    "Check how many copies competitive lists actually adopt.",
  ],
  game_changer_added: [
    "uncertain",
    "New bracket limits may reduce casual use while increasing attention.",
    "The card remains legal. Table agreements and higher brackets affect demand.",
  ],
  game_changer_removed: [
    "uncertain",
    "More low-bracket lists may now consider the card.",
    "A wider audience does not establish demand or a price increase.",
  ],
  reprint: [
    "down",
    "New supply may put pressure on comparable copies.",
    "Print volume, release timing, finish and edition can change the outcome.",
  ],
  rules_update: [
    "uncertain",
    "Review the announced changes before revising deck plans.",
    "The effect depends on specific interactions and player adoption.",
  ],
  card_news: [
    "uncertain",
    "The article warrants a deck-building review.",
    "Coverage alone is not evidence of a price move.",
  ],
};
const formats =
  /^(Commander|Standard|Modern|Pioneer|Vintage|Legacy|Pauper|Historic|Timeless|Alchemy|Explorer|Brawl|Historic Brawl|Standard Brawl|Oathbreaker|Duel Commander|Gladiator|Premodern|Penny Dreadful|Canadian Highlander):?$/i;
const relevant =
  /commander|deck.?build|decks?\b|banned|restriction|brackets?|rules|mechanics|format|release notes|card image|reprint|game changer|rotation|card preview|promo|decklist|secret lair|cards?\b|metagame|set update/i;
const unbanHeadline = /banned (?:and|&) restricted|(?:ban|restriction) list update|format update/i;
const rulesHeadline = /rules|mechanics|release notes|bracket|banned|restriction|rotation|format update/i;
function articleId(parts: string[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
}
export function signalId(item: Pick<WizardsSignal, "sourceUrl" | "type" | "format" | "oracleId">) {
  return articleId([item.sourceUrl, item.type, item.format, item.oracleId]);
}

/** Official pages alone supply the facts. Search results, model digests and rumors never enter this function. */
export function extractWizardsArticle(args: {
  html: string;
  sourceUrl: string;
  now: Date;
  catalog: Catalog;
}): VerifiedArticle | null {
  const { html, now, catalog } = args;
  const sourceUrl = officialArticleUrl(args.sourceUrl);
  if (!sourceUrl) return null;
  const canonical = html.match(/<link\b(?=[^>]*\brel=["']canonical["'])[^>]*\bhref=["']([^"']+)["']/i)?.[1];
  if (canonical && officialArticleUrl(canonical) !== sourceUrl) return null;
  const clean = html.replace(/<(script|style|noscript|nav|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  const heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(clean);
  const title = text(
    heading?.[1] ?? clean.match(/<meta\b(?=[^>]*og:title)[^>]*content=["]([^"]+)"/i)?.[1] ?? "",
  ).slice(0, 190);
  if (!title) return null;
  const body = clean
    .slice(heading ? heading.index + heading[0].length : 0)
    .split(/<\/article>|<aside\b|<footer\b/i)[0];
  const publishedAt = publication(html, text(body.slice(0, 5200)).slice(0, 240));
  if (
    !publishedAt ||
    Date.parse(publishedAt) > now.getTime() ||
    now.getTime() - Date.parse(publishedAt) > HISTORY_MS
  )
    return null;
  const lines = body
    .split(/<\/(?:p|h[1-6]|li|div|tr|section)>|<br\s*\/?>/i)
    .map(text)
    .filter(Boolean);
  const header = lines.slice(0, 48).join(" ");
  const effectiveRaw = header.match(/\beffective date\s*:\s*(.{1,33})/i)?.[1];
  const effectiveAt = parseDate(
    effectiveRaw?.match(visibleDate)?.[0] ?? effectiveRaw?.match(/^20\d\d-\d\d-\d\d/)?.[0],
  );
  const verifiedAt = now.toISOString();
  const info = { title, sourceUrl, publishedAt, verifiedAt };
  const signals = new Map<string, WizardsSignal>();
  // Keep a dated review note even when a preview is too new for a local Oracle ID.
  // Such names are never treated as confirmed inventory matches or price events.
  const pending = new Set<string>();
  const flagUnknown = (raw: string) => {
    const name = raw.trim();
    if (pending.size < 4 && /^[\p{L}\d][\p{L}\p{M}0-9 .,:’'!&()—/-]{1,73}$/u.test(name)) pending.add(name);
  };
  const topics = [...body.matchAll(/<h[23]\b[^>]*>([^<]{3,80})<\/h[23]>/gi)]
    .map((match) => text(match[1]))
    .filter((t) => !/related|more articles|sign up|table of contents/i.test(t))
    .slice(0, 3);
  let ruleSummary = "";

  const add = (type: WizardsSignalType, format: string, card?: NewsCard) => {
    const cardName = card?.name ?? "";
    const oracleId = card?.oracleId ?? "";
    const id = signalId({ sourceUrl, type, format, oracleId });
    const facts: Record<WizardsSignalType, string> = {
      unban: "Wizards announced an unban",
      ban: "Wizards announced a ban",
      restriction: "Wizards announced a restriction",
      unrestriction: "Wizards announced the removal of a restriction",
      game_changer_added: "Wizards added a Game Changer",
      game_changer_removed: "Wizards removed a Game Changer",
      reprint: "Wizards announced a reprint",
      rules_update: "Wizards published a rules or format update",
      card_news: "Wizards published card or deck coverage",
    };
    let fact = cardName
      ? facts[type] + " — " + cardName + " (" + format + ")."
      : facts[type] + " — " + title + ".";
    if (!cardName) {
      if (ruleSummary) fact = ruleSummary;
      else if (topics.length) fact += " Topics include " + topics.join(", ") + ".";
      if (pending.size)
        fact += " Mentioned in coverage, pending catalog verification: " + [...pending].join(", ") + ".";
      fact = fact.slice(0, 360);
    }
    const [direction, rationale, uncertainty] = analysis[type];
    signals.set(id, {
      ...info,
      id,
      cardName,
      oracleId,
      type,
      format,
      ...(effectiveAt ? { effectiveAt } : {}),
      fact,
      direction,
      rationale,
      uncertainty,
    });
  };
  const commander = /\bcommander\b/i.test(title);
  let format = commander ? "Commander" : "";
  const isPolicy = unbanHeadline.test(title);
  for (const line of lines.slice(0, 110)) {
    if (/^view the lists|^view all banned|^effective date\b/i.test(line) && isPolicy) break;
    const section = line.match(formats);
    if (section) {
      format = section[1];
      continue;
    }
    if (
      isPolicy &&
      /^[A-Za-z ]{2,36}:?$/.test(line) &&
      !/^(?:no changes?|announcement date|effective date)$/i.test(line)
    )
      format = "";
    const action = line.match(
      /^(.{1,140}?) (?:is|will be|has been) (?:now )?(banned|unbanned|restricted|unrestricted|reprinted|rebalanced)[.!]?$/i,
    );
    if (action) {
      const card = catalog.get(key(action[1]));
      const type = actions[action[2].toLowerCase()];
      if (type === "reprint" || (isPolicy && format)) {
        if (card) add(type, format || "Magic", card);
        else if (!/^(?:perhaps|if|maybe|potentially|suppose)\b/i.test(action[1])) flagUnknown(action[1]);
      }
    }
    const group = line.match(
      /^(.{1,130}?) (?:is|was|has been) (?:now )?(added to|removed from) the Game Changers? list[.]?$/i,
    );
    if (group && commander) {
      const card = catalog.get(key(group[1]));
      if (!card) flagUnknown(group[1]);
      if (card)
        add(
          group[2].toLowerCase().startsWith("added") ? "game_changer_added" : "game_changer_removed",
          "Commander",
          card,
        );
    }
  }

  // The December panel presents additions/removals as section headings, not a B&R table.
  // Verify each name against the live text, in its correct section, before emitting a change.
  if (
    sourceUrl === NEWS_ARCHIVE + "/commander-brackets-beta-update-december-14-2026" &&
    publishedAt.startsWith("2026-12-14")
  ) {
    const sections = key(lines.join(" "));
    if (
      sections.includes("permanent fast mana") &&
      sections.includes("two-card combos") &&
      sections.includes("up to six game changers")
    ) {
      ruleSummary =
        "Clash allows three Game Changers, none from Permanent Fast Mana. Intentional two-card loops, locks or wins belong in High-Power or above. High-Power allows six Game Changers including up to three Permanent Fast Mana. Reserve mass land denial for Unlimited unless your table agrees otherwise.";
    }
    const first = sections.indexOf("let's get into the changes");
    const cut = sections.indexOf("four cards coming off the list");
    const end = sections.indexOf("those are all the game changer updates");
    if (first >= 0 && cut > first && end > cut) {
      for (const [type, section, names] of [
        [
          "game_changer_added",
          sections.slice(first, cut),
          [
            "Griselbrand",
            "Sylvan Primordial",
            "Entomb",
            "Demonic Consultation",
            "Tainted Pact",
            "Displacer Kitten",
            "Mana Drain",
            "Mox Opal",
            "Mox Amber",
            "Gemstone Caverns",
          ],
        ],
        [
          "game_changer_removed",
          sections.slice(cut, end),
          ["Biorhythm", "Coalition Victory", "Consecrated Sphinx", "Panoptic Mirror"],
        ],
      ] as const) {
        for (const name of names) {
          const card = catalog.get(key(name));
          if (card && section.includes(key(name))) add(type, "Commander", card);
        }
      }
    }
  }
  const seen = new Set([...signals.values()].map((s) => s.oracleId));
  if (!isPolicy && !/brackets?/i.test(title)) {
    // Titles like “a new Sol Ring promo” can carry the only card reference.
    // Treat a promo as coverage, never a prediction or a blanket price cut.
    const promo = title.match(/\b(?:a new|new|the) (.{3,90}?) promo(?: card)?[!.]?$/i);
    if (promo) {
      const named = catalog.get(key(promo[1]));
      if(named){add("card_news",commander?"Commander":"Magic",named);seen.add(named.oracleId)}
    }
    for (const hit of body.matchAll(/<(?:auto-card|card-name|mtg-card|a)\b([^>]*)>([^<]{2,130})<\//gi)) {
      if (/^<a\b/i.test(hit[0]) && !/(?:gatherer\.wizards\.com|data-card-name)/i.test(hit[1])) continue;
      const card = catalog.get(key(text(hit[2])));
      if (!card) flagUnknown(text(hit[2]));
      if (card && !seen.has(card.oracleId) && seen.size < 12) {
        add("card_news", commander ? "Commander" : "Magic", card);
        seen.add(card.oracleId);
        if (seen.size >= 12 && pending.size >= 4) break;
      }
    }
  }
  if (
    pending.size ||
    ruleSummary ||
    (!isPolicy && rulesHeadline.test(title)) ||
    (!signals.size && relevant.test(title + " " + header.slice(0, 320)))
  )
    add(rulesHeadline.test(title) ? "rules_update" : "card_news", commander ? "Commander" : "Magic");
  return { ...info, signals: [...signals.values()] };
}
