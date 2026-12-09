import sharp from "sharp";
import { v4 as uuidv4 } from "uuid";
import { resolveStorageBucket } from "../storage/card-images";
import type { MagicNewsDrop, MagicNewsPoster, MagicNewsStory, SecretLairDrop } from "./types";

export const NEWS_POSTER_SIZES = {
  release: { width: 1920, height: 1080 },
  "secret-lair": { width: 1080, height: 1080 },
  story: { width: 1080, height: 1350 },
} as const;

/** Closest size the image model accepts. We crop to NEWS_POSTER_SIZES after. */
const MODEL_SIZES = {
  release: "1536x1024",
  "secret-lair": "1024x1024",
  story: "1024x1536",
} as const;

/** Upcoming-release art stays up until the set list changes or this long passes. */
export const RELEASE_POSTER_HOLD_MS = 4 * 24 * 60 * 60 * 1000;

export const RELEASE_STRIP = { width: 1200, height: 300, header: 108, gap: 10 } as const;

export type ReleaseStrip = {
  name: string;
  code: string;
  releasedAt: string;
  kind: string;
  date: string;
};

export type NewsPosterSpec = {
  id: keyof typeof NEWS_POSTER_SIZES;
  headline: string;
  date: string;
  /** Real card art. When this is set, nothing is generated. */
  artUrl: string | null;
  /** Themed strips for the upcoming-releases picture. */
  strips?: ReleaseStrip[];
};

const SCRYFALL_USER_AGENT =
  "CardBuyback/1.0 (+https://buyback-web-staging-rrogeqxyea-uc.a.run.app)";

/**
 * Products on the next two release days. Nauctis and its commander share
 * February 5, so both strips stay. A third date waits until one of these ships.
 */
export function releaseStrips(releases: MagicNewsDrop[], today: string, dates = 2): ReleaseStrip[] {
  const upcoming = releases
    .filter((drop) => drop.releasedAt > today)
    .sort((a, b) => a.releasedAt.localeCompare(b.releasedAt) || a.name.localeCompare(b.name));
  const chosen: string[] = [];
  for (const drop of upcoming) {
    if (chosen.includes(drop.releasedAt)) continue;
    if (chosen.length >= dates) break;
    chosen.push(drop.releasedAt);
  }
  return upcoming
    .filter((drop) => chosen.includes(drop.releasedAt))
    .map((drop) => ({
      name: drop.name,
      code: drop.code,
      releasedAt: drop.releasedAt,
      kind: drop.kind,
      date: posterDate(drop.releasedAt).toUpperCase(),
    }));
}

export function releaseStripKey(strips: ReleaseStrip[]): string {
  return strips.map((strip) => `${strip.code}@${strip.releasedAt}`).join("|");
}

/** Keep the release picture when it is the same sets and younger than a few days. */
export function reusableReleasePoster(
  previous: MagicNewsPoster | undefined,
  strips: ReleaseStrip[],
  now: Date,
): MagicNewsPoster | null {
  if (!previous?.imageUrl || !previous.paintedAt || !strips.length) return null;
  if (previous.sourceKey !== releaseStripKey(strips)) return null;
  const painted = Date.parse(previous.paintedAt);
  if (!Number.isFinite(painted)) return null;
  const age = now.getTime() - painted;
  if (age < 0 || age >= RELEASE_POSTER_HOLD_MS) return null;
  return previous;
}

/** The next two release days, the next Secret Lair, and the lead story when it has card art. */
export function selectNewsPosters(input: {
  releases: MagicNewsDrop[];
  secretLairs: SecretLairDrop[];
  stories: MagicNewsStory[];
  today: string;
}): NewsPosterSpec[] {
  const specs: NewsPosterSpec[] = [];
  const strips = releaseStrips(input.releases, input.today);
  if (strips.length) {
    specs.push({
      id: "release",
      headline: "Upcoming releases",
      date: "",
      artUrl: null,
      strips,
    });
  }

  const upcoming = [...input.secretLairs]
    .filter((drop) => drop.releasedAt >= input.today)
    .sort((a, b) => a.releasedAt.localeCompare(b.releasedAt))[0];
  const lair = upcoming ?? input.secretLairs[0];
  if (lair) {
    specs.push({
      id: "secret-lair",
      headline: lairHeadline(lair.names),
      date: posterDate(lair.releasedAt),
      artUrl: null,
    });
  }

  const story = input.stories[0];
  if (story?.imageUrl) {
    specs.push({
      id: "story",
      headline: story.title,
      date: story.published,
      artUrl: story.imageUrl,
    });
  }
  return specs;
}

export function posterLines(text: string, maxChars: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
    if (lines.length === 3) break;
  }
  if (lines.length < 3 && line) lines.push(line);
  return lines.slice(0, 3);
}

/** Paint a wordless background, or reuse card art, then draw our caption. */
export async function renderNewsPosters(specs: NewsPosterSpec[], now = new Date()): Promise<MagicNewsPoster[]> {
  const posters: MagicNewsPoster[] = [];
  for (const spec of specs) {
    try {
      const png = spec.strips?.length
        ? await paintReleaseStrips(spec.strips)
        : await paintSinglePoster(spec);
      if (!png) continue;
      const imageUrl = await storePoster(spec.id, png, now);
      if (!imageUrl) continue;
      const meta = await sharp(png).metadata();
      posters.push({
        id: spec.id,
        imageUrl,
        headline: spec.headline,
        width: meta.width ?? NEWS_POSTER_SIZES[spec.id].width,
        height: meta.height ?? NEWS_POSTER_SIZES[spec.id].height,
        ...(spec.strips?.length
          ? { paintedAt: now.toISOString(), sourceKey: releaseStripKey(spec.strips) }
          : {}),
      });
    } catch (err) {
      console.warn(`[magic-news] poster ${spec.id} skipped:`, err instanceof Error ? err.message : err);
    }
  }
  return posters;
}

async function paintSinglePoster(spec: NewsPosterSpec): Promise<Buffer | null> {
  if (spec.artUrl) {
    const background = await readRemoteImage(spec.artUrl);
    if (!background) return null;
    return composePoster(background, spec);
  }
  if (spec.id === "story") return null;
  const background = await generateBackground(spec.id);
  if (!background) return null;
  return composePoster(background, spec);
}

export async function paintReleaseStrips(strips: ReleaseStrip[]): Promise<Buffer | null> {
  const backgrounds = await Promise.all(strips.map((strip) => generateStrip(strip)));
  if (backgrounds.some((background) => !background)) return null;
  return composeReleasePoster(strips, backgrounds as Buffer[]);
}

function lairHeadline(names: string[]): string {
  const first = names[0] ?? "Secret Lair";
  const second = names[1];
  if (!second) return first;
  const both = `${first} · ${second}`;
  return both.length <= 48 ? both : first;
}

function posterDate(day: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** A wordless colored-pencil scene. The set name themes it. We draw the words later. */
export function stripScene(strip: Pick<ReleaseStrip, "name" | "kind">): string {
  const world = strip.name.replace(/\s+commander$/i, "").trim();
  const commander = strip.kind === "commander" || /\bcommander$/i.test(strip.name);
  const focus = commander
    ? "one symbolic object from that world large in the foreground, with the landscape behind it"
    : "a wide landscape of that world";
  return `Colored pencil drawing on paper, obvious pencil hatching and paper grain, not oil paint and not a photograph. ${focus}: ${world}. Layered storybook color that belongs to that place, with no machines unless the place is about machines. No letters, no numbers, no words, no logos, no card frames, no people, no faces, no characters. The middle of the strip is a little darker and quieter.`;
}

function backgroundPrompt(id: "release" | "secret-lair"): string {
  const mood =
    id === "release"
      ? "a dark shore and a warm gold horizon, calm water, no vessels"
      : "a closed chest and scattered gold light on a dark wooden table";
  return `Abstract painterly background, ${mood}. No letters, no numbers, no words, no logos, no card frames, no people, no characters. Dark navy and warm gold. The lower third is darker and empty.`;
}

async function generateImage(prompt: string, size: string): Promise<Buffer | null> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;
  const model = process.env.OPENAI_IMAGE_MODEL?.trim() || "gpt-image-2.5-sunburst";
  const response = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model, prompt, size, quality: "medium" }),
    signal: AbortSignal.timeout(70_000),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail.slice(0, 240) || `OpenAI image ${response.status}`);
  }
  const body = (await response.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
  const first = body.data?.[0];
  if (first?.b64_json) return Buffer.from(first.b64_json, "base64");
  if (first?.url) return readRemoteImage(first.url);
  return null;
}

async function generateBackground(id: "release" | "secret-lair"): Promise<Buffer | null> {
  return generateImage(backgroundPrompt(id), MODEL_SIZES[id]);
}

async function generateStrip(strip: ReleaseStrip): Promise<Buffer | null> {
  return generateImage(stripScene(strip), MODEL_SIZES.release);
}

/** One wordless colored-pencil scene for a news frame. */
export async function paintWordlessScene(description: string): Promise<Buffer | null> {
  return generateImage(
    `Colored pencil drawing on paper, obvious pencil hatching and paper grain, not oil paint and not a photograph. ${description}. No letters, no numbers, no words, no logos, no card frames, no people, no faces, no characters.`,
    MODEL_SIZES.release,
  );
}

export function releasePosterSize(count: number): { width: number; height: number } {
  const { width, height, header, gap } = RELEASE_STRIP;
  return { width, height: header + count * height + Math.max(0, count - 1) * gap };
}

/** Stack themed strips and draw each release's date, name, and code in the center. */
export async function composeReleasePoster(strips: ReleaseStrip[], backgrounds: Buffer[]): Promise<Buffer> {
  const size = releasePosterSize(strips.length);
  const layers: sharp.OverlayOptions[] = [];
  for (let index = 0; index < strips.length; index++) {
    const cropped = await sharp(backgrounds[index])
      .resize(RELEASE_STRIP.width, RELEASE_STRIP.height, { fit: "cover", position: "centre" })
      .png()
      .toBuffer();
    layers.push({
      input: cropped,
      left: 0,
      top: RELEASE_STRIP.header + index * (RELEASE_STRIP.height + RELEASE_STRIP.gap),
    });
  }
  layers.push({ input: Buffer.from(releaseCaptionSvg(strips, size.width, size.height)), top: 0, left: 0 });
  return sharp({
    create: { width: size.width, height: size.height, channels: 4, background: "#f3e6c8" },
  })
    .composite(layers)
    .png()
    .toBuffer();
}

async function readRemoteImage(url: string): Promise<Buffer | null> {
  const response = await fetch(url, {
    headers: { "User-Agent": SCRYFALL_USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) return null;
  return Buffer.from(await response.arrayBuffer());
}

export async function composePoster(background: Buffer, spec: NewsPosterSpec): Promise<Buffer> {
  const size = NEWS_POSTER_SIZES[spec.id];
  const caption = captionSvg(spec, size.width, size.height);
  return sharp(background)
    .resize(size.width, size.height, { fit: "cover", position: "centre" })
    .composite([{ input: Buffer.from(caption), top: 0, left: 0 }])
    .png()
    .toBuffer();
}

function releaseCaptionSvg(strips: ReleaseStrip[], width: number, height: number): string {
  const { header, height: stripHeight, gap } = RELEASE_STRIP;
  const font = "Georgia, DejaVu Serif, Times New Roman, serif";
  const bands = strips.map((strip, index) => {
    const name = strip.name.toUpperCase();
    const lines = name.length > 34 ? posterLines(name, 24) : [name];
    const nameSize = lines.length > 1 ? 40 : 48;
    const lineGap = Math.round(nameSize * 1.12);
    const dateSize = 22;
    const codeSize = 26;
    const block = dateSize + lines.length * lineGap + codeSize + 18;
    const top = header + index * (stripHeight + gap);
    let y = top + Math.round((stripHeight - block) / 2) + dateSize;
    const plateTop = y - dateSize - 8;
    const plate = `<rect x="${Math.round(width * 0.08)}" y="${plateTop}" width="${Math.round(width * 0.84)}" height="${block + 16}" rx="18" fill="#140e0a" fill-opacity="0.28"/>`;
    const date = centeredText(strip.date, width, y, dateSize, font, "500", "3");
    const names = lines
      .map((line) => {
        y += lineGap;
        return centeredText(line, width, y, nameSize, font, "700", "1");
      })
      .join("");
    y += Math.round(codeSize * 1.35);
    const code = strip.code ? centeredText(`(${strip.code})`, width, y, codeSize, font, "600", "2") : "";
    return `${plate}${date}${names}${code}`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="${width}" height="${header}" fill="#f3e6c8"/>
  <text x="${width / 2}" y="${Math.round(header * 0.62)}" text-anchor="middle" font-family="${font}" font-size="42" letter-spacing="6" fill="#3a2415">UPCOMING RELEASES</text>
  <line x1="${Math.round(width * 0.18)}" y1="${header - 22}" x2="${Math.round(width * 0.82)}" y2="${header - 22}" stroke="#3a2415" stroke-width="1.5"/>
  ${bands.join("")}
</svg>`;
}

function centeredText(
  value: string,
  width: number,
  y: number,
  size: number,
  font: string,
  weight: string,
  spacing: string,
): string {
  const shared = `x="${width / 2}" y="${y}" text-anchor="middle" font-family="${font}" font-size="${size}" font-weight="${weight}" letter-spacing="${spacing}"`;
  const safe = escapeXml(value);
  return `<text ${shared} fill="#140e0a" fill-opacity="0.8" dx="0" dy="2">${safe}</text><text ${shared} fill="#f7f1e4">${safe}</text>`;
}

function captionSvg(spec: NewsPosterSpec, width: number, height: number): string {
  const maxChars = width >= 1600 ? 34 : 22;
  const lines = posterLines(spec.headline, maxChars);
  const headlineSize = Math.round(width / 22);
  const dateSize = Math.round(width / 40);
  const lodgeSize = Math.round(width / 48);
  const lineGap = Math.round(headlineSize * 1.15);
  const block = lines.length * lineGap + dateSize + lodgeSize + Math.round(height * 0.08);
  let y = height - block;
  const headline = lines
    .map((line) => {
      y += lineGap;
      return `<text x="${Math.round(width * 0.06)}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${headlineSize}" font-weight="700" fill="#f6f1e4">${escapeXml(line)}</text>`;
    })
    .join("");
  y += Math.round(dateSize * 1.6);
  const date = spec.date
    ? `<text x="${Math.round(width * 0.06)}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${dateSize}" fill="#e4d3a1">${escapeXml(spec.date)}</text>`
    : "";
  y += Math.round(lodgeSize * 1.7);
  const lodge = `<text x="${Math.round(width * 0.06)}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${lodgeSize}" letter-spacing="2" fill="#c8b98a">THE GAME LODGE</text>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0.42" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000" stop-opacity="0.82"/>
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#shade)"/>
  ${headline}
  ${date}
  ${lodge}
</svg>`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function storePoster(id: string, png: Buffer, now: Date): Promise<string | null> {
  const bucket = await resolveStorageBucket();
  if (!bucket) return null;
  const day = now.toISOString().slice(0, 10);
  const path = `news/posters/${day}/${id}-${uuidv4()}.png`;
  const token = uuidv4();
  await bucket.file(path).save(png, {
    metadata: {
      contentType: "image/png",
      metadata: { firebaseStorageDownloadTokens: token },
    },
  });
  const encoded = encodeURIComponent(path);
  return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encoded}?alt=media&token=${token}`;
}
