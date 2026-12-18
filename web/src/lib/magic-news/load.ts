import { refreshWizardsSignals } from "./signals-server";
import { COLLECTIONS } from "../firebase/collections";
import { getAdminFirestore } from "../firebase/admin";
import { kindForStory, rumorsStillOpen, writeMagicNewsBriefing, writeMagicNewsRumors } from "./briefing";
import { renderNewsPosters, reusableReleasePoster, selectNewsPosters } from "./posters";
import { collapseReleaseSets, commandersFromEdhPage, dropsFromScryfallSets, lastNewsRefreshMs, secretLairsFromCards, shopDate, standardFromRotation } from "./parse";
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

/**
 * Read public pages and APIs. Does not write Firestore.
 * Posters are painted only when the caller asks, which is the noon and 6pm job.
 * The release picture is reused for a few days when the set list has not changed.
 * Stories and the rumor mill are written on every run. A page view never asks.
 */
export async function fetchMagicNewsDigest(
  now = new Date(),
  options?: { posters?: boolean },
): Promise<MagicNewsDigest> {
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
    rumors: [],
    posters: [],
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

  try {
    digest.rumors = await writeMagicNewsRumors(now);
  } catch {
    errors.push("The rumor mill could not be written.");
  }

  // Only a scheduled refresh can ingest official announcements. Reading the customer page stays read-only.
  if (options?.posters) {
    try {
      digest.wizardsSignals = await refreshWizardsSignals(now);
    } catch {
      errors.push("Official Wizards changes could not be refreshed.");
    }

    try {
      const specs = selectNewsPosters({
        releases: digest.releases,
        secretLairs: digest.secretLairs,
        stories: digest.briefing?.stories ?? [],
        today,
      });
      const release = specs.find((spec) => spec.id === "release");
      const previous = await readAnyDigest();
      const kept = release?.strips
        ? reusableReleasePoster(
            previous?.posters?.find((poster) => poster.id === "release"),
            release.strips,
            now,
          )
        : null;
      const painted = await renderNewsPosters(
        specs.filter((spec) => !(kept && spec.id === "release")),
        now,
      );
      digest.posters = kept ? [kept, ...painted] : painted;
      if (specs.length && !digest.posters.length) {
        errors.push("The posters could not be painted.");
      }
    } catch {
      errors.push("The posters could not be painted.");
    }
  }

  return digest;
}

async function readAnyDigest(): Promise<MagicNewsDigest | null> {
  try {
    const db = getAdminFirestore();
    if (!db) return null;
    const snap = await db.collection(COLLECTIONS.magicNews).doc("latest").get();
    if (!snap.exists) return null;
    return snap.data() as MagicNewsDigest;
  } catch {
    return null;
  }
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

function publicDigest(digest: MagicNewsDigest): MagicNewsDigest {
  const copy = { ...digest };
  delete copy.wizardsSignals;
  return copy;
}

function presentDigest(digest: MagicNewsDigest): MagicNewsDigest {
  const stories = (digest.briefing?.stories ?? []).map((story) => ({
    ...story,
    kind: story.kind ?? kindForStory(story),
  }));
  return {
    ...publicDigest(digest),
    briefing: digest.briefing ? { ...digest.briefing, stories } : digest.briefing,
    rumors: rumorsStillOpen(stories, digest.rumors ?? []),
    releases: collapseReleaseSets(digest.releases ?? []),
  };
}

/** Stored digest from the last noon or 6pm refresh, otherwise a live read. Never writes. */
export async function loadMagicNewsDigest(): Promise<MagicNewsDigest> {
  if (memory && digestIsCurrent(memory.digest.updatedAt) && memory.digest.commanderSource === EDH_COMMANDER_SOURCE) {
    return memory.digest;
  }
  const stored = await readStoredDigest();
  if (stored) {
    const digest = presentDigest(await withTopCutCommanders(stored));
    memory = { at: Date.now(), digest };
    return digest;
  }
  const digest = presentDigest(await fetchMagicNewsDigest());
  memory = { at: Date.now(), digest };
  return digest;
}

export async function storeMagicNewsDigest(digest: MagicNewsDigest): Promise<void> {
  const db = getAdminFirestore();
  if (!db) throw new Error("Firestore is not configured");
  const safe = publicDigest(digest);
  await db.collection(COLLECTIONS.magicNews).doc("latest").set(safe);
  memory = { at: Date.now(), digest:safe };
}
