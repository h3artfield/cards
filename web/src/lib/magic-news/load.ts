import { COLLECTIONS } from "../firebase/collections";
import { getAdminFirestore } from "../firebase/admin";
import { writeMagicNewsBriefing } from "./briefing";
import { commandersFromEdhPage, dropsFromScryfallSets, lastNewsRefreshMs, secretLairsFromCards, shopDate, standardFromRotation } from "./parse";
import type { MagicNewsCommander, MagicNewsDigest } from "./types";

const SCRYFALL_USER_AGENT =
  "CardBuyback/1.0 (+https://buyback-web-staging-rrogeqxyea-uc.a.run.app)";
/** Bracket 5 commanders, ranked by top-cut finishes over the last six months. */
export const EDH_TOP_COMMANDERS_URL =
  "https://edhtop16.com/?sortBy=TOP_CUTS&timePeriod=SIX_MONTHS";
export const EDH_COMMANDER_SOURCE = "top-cuts-six-months";
const COMMANDER_WINDOW = "Sorted by top cut finishes.";

function digestIsCurrent(updatedAt: string | undefined, now = Date.now()): boolean {
  const updated = Date.parse(updatedAt ?? "");
  return Number.isFinite(updated) && updated >= lastNewsRefreshMs(now);
}

let memory: { at: number; digest: MagicNewsDigest } | null = null;

async function getJson(url: string, userAgent: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": userAgent },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

/** Read public pages and APIs. Does not write Firestore. */
export async function fetchMagicNewsDigest(now = new Date()): Promise<MagicNewsDigest> {
  const today = shopDate(now);
  const errors: string[] = [];
  const digest: MagicNewsDigest = {
    updatedAt: now.toISOString(),
    briefing: null,
    commanders: [],
    commanderWindow: COMMANDER_WINDOW,
    commanderSource: EDH_COMMANDER_SOURCE,
    releases: [],
    secretLairs: [],
    standard: [],
    nextRotation: null,
    errors,
  };

  try {
    digest.commanders = await readTopCommanders();
    if (!digest.commanders.length) errors.push("EDHTop16 did not include a commander list.");
  } catch {
    errors.push("EDHTop16 could not be loaded.");
  }

  try {
    const body = (await getJson("https://api.scryfall.com/sets", SCRYFALL_USER_AGENT)) as {
      data?: Array<{ name?: string; code?: string; set_type?: string; released_at?: string | null }>;
    };
    digest.releases = dropsFromScryfallSets(body.data ?? [], today);
  } catch {
    errors.push("Scryfall sets could not be loaded.");
  }

  try {
    const body = (await getJson(
      "https://api.scryfall.com/cards/search?q=set%3Asld&order=released&dir=desc&unique=prints",
      SCRYFALL_USER_AGENT,
    )) as { data?: Array<{ name?: string; released_at?: string }> };
    digest.secretLairs = secretLairsFromCards(body.data ?? [], today);
  } catch {
    errors.push("Secret Lair cards could not be loaded.");
  }

  try {
    const body = (await getJson("https://whatsinstandard.com/api/v6/standard.json", "TheGameLodge/1.0")) as {
      sets?: Array<{ name?: string; enterDate?: { exact?: string }; exitDate?: { exact?: string | null; rough?: string } }>;
    };
    const standard = standardFromRotation(body.sets ?? [], now);
    digest.standard = standard.legal;
    digest.nextRotation = standard.nextRotation;
  } catch {
    errors.push("The Standard rotation list could not be loaded.");
  }

  try {
    digest.briefing = await writeMagicNewsBriefing(digest, now);
  } catch {
    errors.push("Today's headlines could not be written.");
  }

  return digest;
}

async function readStoredDigest(): Promise<MagicNewsDigest | null> {
  try {
    const db = getAdminFirestore();
    if (!db) return null;
    const snap = await db.collection(COLLECTIONS.magicNews).doc("latest").get();
    if (!snap.exists) return null;
    const digest = snap.data() as MagicNewsDigest;
    if (!digestIsCurrent(digest?.updatedAt)) return null;
    return digest;
  } catch {
    return null;
  }
}

async function readTopCommanders(): Promise<MagicNewsCommander[]> {
  const response = await fetch(EDH_TOP_COMMANDERS_URL, {
    headers: { Accept: "text/html", "User-Agent": "TheGameLodge/1.0" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(String(response.status));
  return commandersFromEdhPage(await response.text());
}

/**
 * A stored board from the older conversion ranking is still usable for the
 * other tiles. Replace only the commander list so the heading is not applied
 * to the wrong order. This read does not write Firestore.
 */
async function withTopCutCommanders(digest: MagicNewsDigest): Promise<MagicNewsDigest> {
  if (digest.commanderSource === EDH_COMMANDER_SOURCE) return digest;
  try {
    const commanders = await readTopCommanders();
    if (!commanders.length) return digest;
    return {
      ...digest,
      commanders,
      commanderWindow: COMMANDER_WINDOW,
      commanderSource: EDH_COMMANDER_SOURCE,
    };
  } catch {
    return digest;
  }
}

/** Stored digest from the last noon or 6pm refresh, otherwise a live read. Never writes. */
export async function loadMagicNewsDigest(): Promise<MagicNewsDigest> {
  if (memory && digestIsCurrent(memory.digest.updatedAt) && memory.digest.commanderSource === EDH_COMMANDER_SOURCE) {
    return memory.digest;
  }
  const stored = await readStoredDigest();
  if (stored) {
    const digest = await withTopCutCommanders(stored);
    memory = { at: Date.now(), digest };
    return digest;
  }
  const digest = await fetchMagicNewsDigest();
  memory = { at: Date.now(), digest };
  return digest;
}

export async function storeMagicNewsDigest(digest: MagicNewsDigest): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error("Firestore is not configured");
  await db.collection(COLLECTIONS.magicNews).doc("latest").set(digest);
  memory = { at: Date.now(), digest };
}
