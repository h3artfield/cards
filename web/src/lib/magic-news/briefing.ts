import type { MagicNewsBriefing, MagicNewsDigest, MagicNewsRumor, MagicNewsStory, MagicNewsStoryKind } from "./types";

const SCRYFALL_USER_AGENT =
  "CardBuyback/1.0 (+https://buyback-web-staging-rrogeqxyea-uc.a.run.app)";

type RawStory = {
  title?: unknown;
  summary?: unknown;
  bullets?: unknown;
  source?: unknown;
  sourceUrl?: unknown;
  published?: unknown;
  cardName?: unknown;
  kind?: unknown;
};

const STORY_KINDS = new Set<MagicNewsStoryKind>([
  "announcement",
  "arena",
  "tournament",
  "product",
  "crossover",
  "store",
]);

/** The picture saved with the story. Set art is only a stand-in when a story has none. */
export function storyPicture(story: { title: string; imageUrl?: string | null }): string | null {
  if (story.imageUrl) return story.imageUrl;
  const title = story.title.toLowerCase();
  if (title.includes("nauctis")) return "/news-art/nau.png";
  if (title.includes("darkhold")) return "/news-art/mdd.png";
  return null;
}

/** The digest stores this. The page only reads it. */
export function kindForStory(story: { title: string; summary?: string; kind?: string }): MagicNewsStoryKind {
  if (story.kind && STORY_KINDS.has(story.kind as MagicNewsStoryKind)) return story.kind as MagicNewsStoryKind;
  const text = `${story.title} ${story.summary ?? ""}`.toLowerCase();
  if (/\barena\b|mtgo|pick-two|powered cube/.test(text)) return "arena";
  if (/rotation|banned|ban list/.test(text)) return "tournament";
  if (/release slate|booster|prerelease|new set/.test(text)) return "product";
  if (/star wars|elden ring|spider-man|universes beyond|crossover/.test(text)) return "crossover";
  if (/\blodge\b/.test(text)) return "store";
  return "announcement";
}

/** A claim that a story has already confirmed is not a rumor. */
export function rumorsStillOpen(
  stories: Array<{ title: string; summary?: string }>,
  rumors: MagicNewsRumor[],
): MagicNewsRumor[] {
  return rumors.filter((rumor) => {
    const claim = `${rumor.claim} ${rumor.detail}`.toLowerCase();
    if (/officially announced|made it official|now official/.test(claim) && /before|until|treated as a rumor|unconfirmed until|had only/.test(claim)) {
      return false;
    }
    return !stories.some((story) => {
      const title = `${story.title} ${story.summary ?? ""}`.toLowerCase();
      return ["star wars", "spider-man", "elden ring", "kamigawa"].some(
        (name) => title.includes(name) && claim.includes(name) && /unveil|announc|official|confirmed/.test(title),
      );
    });
  });
}

/** Keep only stories that name a real page. Drops anything the model cannot cite. */
export function storiesFromModel(raw: unknown): Omit<MagicNewsStory, "imageUrl">[] {
  const stories = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { stories?: unknown }).stories)
      ? (raw as { stories: unknown[] }).stories
      : [];
  const kept: Omit<MagicNewsStory, "imageUrl">[] = [];
  for (const item of stories) {
    if (!item || typeof item !== "object") continue;
    const row = item as RawStory;
    const title = clip(row.title, 140);
    const summary = clip(row.summary, 700);
    const sourceUrl = typeof row.sourceUrl === "string" ? row.sourceUrl.trim() : "";
    if (!title || !summary || !isHttpUrl(sourceUrl)) continue;
    const bullets = Array.isArray(row.bullets)
      ? row.bullets.map((bullet) => clip(bullet, 180)).filter((bullet): bullet is string => Boolean(bullet)).slice(0, 4)
      : [];
    kept.push({
      title,
      summary,
      bullets,
      source: clip(row.source, 80) || "Source",
      sourceUrl,
      published: clip(row.published, 40) || "",
      kind: kindForStory({ title, summary, kind: typeof row.kind === "string" ? row.kind : undefined }),
    });
    if (kept.length >= 6) break;
  }
  return kept;
}

export function cardNamesFromModel(raw: unknown): Array<string | null> {
  const stories = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { stories?: unknown }).stories)
      ? (raw as { stories: unknown[] }).stories
      : [];
  return stories.slice(0, 6).map((item) => {
    if (!item || typeof item !== "object") return null;
    const name = clip((item as RawStory).cardName, 80);
    return name;
  });
}

/** Keep only rumors that name the page they were read on. */
export function rumorsFromModel(raw: unknown): MagicNewsRumor[] {
  const rumors = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { rumors?: unknown }).rumors)
      ? (raw as { rumors: unknown[] }).rumors
      : [];
  const kept: MagicNewsRumor[] = [];
  for (const item of rumors) {
    if (!item || typeof item !== "object") continue;
    const row = item as { claim?: unknown; detail?: unknown; source?: unknown; sourceUrl?: unknown };
    const claim = clip(row.claim, 420);
    const detail = clip(row.detail, 240);
    const sourceUrl = typeof row.sourceUrl === "string" ? row.sourceUrl.trim() : "";
    if (!claim || !detail || !isHttpUrl(sourceUrl)) continue;
    kept.push({
      claim,
      detail,
      source: clip(row.source, 80) || "Source",
      sourceUrl,
    });
    if (kept.length >= 5) break;
  }
  return kept;
}

export function ledeFromModel(raw: unknown): string {
  if (!raw || typeof raw !== "object") return "";
  return clip((raw as { lede?: unknown }).lede, 360) || "";
}

/** One ChatGPT call with web search. Stories without a source link are dropped. */
export async function writeMagicNewsBriefing(
  digest: Pick<MagicNewsDigest, "commanders" | "releases" | "secretLairs" | "nextRotation">,
  now = new Date(),
): Promise<MagicNewsBriefing> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");

  const dateLabel = now.toLocaleDateString("en-US", {
    timeZone: "America/Chicago",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const facts = factSheet(digest);
  const model = process.env.MAGIC_NEWS_MODEL?.trim() || "gpt-5.4-mini";
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      tools: [{ type: "web_search" }],
      input: [
        {
          role: "system",
          content:
            "You write a short Magic: The Gathering news briefing for a game store. Search the web. Return JSON only, no markdown. Include only stories you found, each with the real https page you read. Never invent a ban, a price, a leak, a union, or an announcement. If a price is only a reported asking price, say that. Skip a story when you cannot cite it.",
        },
        {
          role: "user",
          content: `Today is ${dateLabel}. Write 4 to 6 of the biggest Magic stories from the last 7 days, for players and a local game store. One story must be the best current good news for a customer of that shop: a promotion, a prerelease, a rewards program, or another reason to visit. Set that story's kind to store.

JSON shape:
{"lede":"one or two sentences","stories":[{"title":"","summary":"two short sentences","bullets":["optional short point"],"source":"site name","sourceUrl":"https://...","published":"December 7","cardName":"a real Magic card that illustrates the story, or empty","kind":"announcement|arena|tournament|product|crossover|store"}]}

Verified shop facts you may also use, cited to their source URL:
${facts}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail.slice(0, 240) || `OpenAI ${response.status}`);
  }
  const body = await response.json();
  const text = outputText(body);
  const parsed = JSON.parse(extractJson(text)) as unknown;
  const stories = storiesFromModel(parsed);
  const names = cardNamesFromModel(parsed);
  const withArt = await Promise.all(
    stories.map(async (story, index) => ({
      ...story,
      imageUrl: await cardArt(names[index] ?? null),
    })),
  );
  if (!withArt.length) throw new Error("ChatGPT did not return any sourced stories");
  return { dateLabel, lede: ledeFromModel(parsed), stories: withArt };
}

/** One story a customer of a local shop would actually be glad to hear. */
export async function writeShopCustomerStory(now = new Date()): Promise<MagicNewsStory | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;
  const dateLabel = now.toLocaleDateString("en-US", {
    timeZone: "America/Chicago",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const model = process.env.MAGIC_NEWS_MODEL?.trim() || "gpt-5.4-mini";
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      tools: [{ type: "web_search" }],
      input: [
        {
          role: "system",
          content:
            "You write one short news item for customers of a local Magic: The Gathering shop. Search the web. Return JSON only, no markdown. Use only a story you found, with the real https page you read. Never invent a promotion, a price, or an event.",
        },
        {
          role: "user",
          content: `Today is ${dateLabel}. What is the top good news, from a customer's point of view, for an MTG shop right now? Think of promotions, prereleases, store rewards, player events, and other reasons someone would be glad they came in.

JSON shape:
{"stories":[{"title":"","summary":"two short sentences","bullets":[],"source":"site name","sourceUrl":"https://...","published":"December 9","cardName":"a real Magic card that illustrates the story, or empty","kind":"store"}]}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) return null;
  const body = await response.json();
  const stories = storiesFromModel(JSON.parse(extractJson(outputText(body))));
  const names = cardNamesFromModel(JSON.parse(extractJson(outputText(body))));
  const story = stories[0];
  if (!story) return null;
  const imageUrl = (await cardArt(names[0] ?? null)) ?? "/brand/tgl-logo-wreath.png";
  return { ...story, imageUrl, kind: "store" };
}

/** A second call, so a rumor is never mixed into the factual briefing. */
export async function writeMagicNewsRumors(now = new Date()): Promise<MagicNewsRumor[]> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  const dateLabel = now.toLocaleDateString("en-US", {
    timeZone: "America/Chicago",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  const model = process.env.MAGIC_NEWS_MODEL?.trim() || "gpt-5.4-mini";
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      tools: [{ type: "web_search" }],
      input: [
        {
          role: "system",
          content:
            "You collect Magic: The Gathering rumors. Search the web. Return JSON only, no markdown. Return only claims you found someone actually making. Each rumor needs the https page where you read it, who is saying it, and one sentence on why it is unconfirmed. Never present a rumor as an announcement. Skip it if you cannot cite the page.",
        },
        {
          role: "user",
          content: `What are the rumors in MTG today? Today is ${dateLabel}. Return up to 5. Write each claim as a complete sentence. Do not stop in the middle of a name or a list.

JSON shape:
{"rumors":[{"claim":"","detail":"who is saying it, and why it is still unconfirmed","source":"site name","sourceUrl":"https://..."}]}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail.slice(0, 240) || `OpenAI ${response.status}`);
  }
  const body = await response.json();
  return rumorsFromModel(JSON.parse(extractJson(outputText(body))));
}

function factSheet(digest: Pick<MagicNewsDigest, "commanders" | "releases" | "secretLairs" | "nextRotation">): string {
  const commanders = digest.commanders
    .slice(0, 3)
    .map(
      (row) =>
        `${row.name} has ${row.topCuts} top-cut finishes from ${row.entries} entries (https://edhtop16.com/?sortBy=TOP_CUTS&timePeriod=SIX_MONTHS)`,
    )
    .join("; ");
  const releases = digest.releases
    .slice(0, 4)
    .map((row) => `${row.name} on ${row.releasedAt} (https://scryfall.com/sets/${row.code.toLowerCase()})`)
    .join("; ");
  const lair = digest.secretLairs[0];
  const lairLine = lair
    ? `Newest Secret Lair cards dated ${lair.releasedAt}: ${lair.names.join(", ")} (https://scryfall.com/sets/sld)`
    : "";
  return [commanders, releases, lairLine, digest.nextRotation ? `Next Standard rotation: ${digest.nextRotation} (https://whatsinstandard.com/)` : ""]
    .filter(Boolean)
    .join("\n");
}

function outputText(body: unknown): string {
  const output = (body as { output?: unknown[] } | null)?.output;
  if (!Array.isArray(output)) return "";
  const chunks: string[] = [];
  for (const item of output) {
    const content = (item as { content?: unknown[] } | null)?.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      const text = (part as { text?: unknown } | null)?.text;
      if (typeof text === "string") chunks.push(text);
    }
  }
  return chunks.join("\n");
}

function extractJson(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("ChatGPT did not return JSON");
  return text.slice(start, end + 1);
}

async function cardArt(name: string | null): Promise<string | null> {
  if (!name) return null;
  try {
    const response = await fetch(`https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(name)}`, {
      headers: { Accept: "application/json", "User-Agent": SCRYFALL_USER_AGENT },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const card = (await response.json()) as {
      image_uris?: { art_crop?: string };
      card_faces?: Array<{ image_uris?: { art_crop?: string } }>;
    };
    return card.image_uris?.art_crop ?? card.card_faces?.[0]?.image_uris?.art_crop ?? null;
  } catch {
    return null;
  }
}

function clip(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1).trim()}…` : text;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
