"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { adminFetch } from "@/lib/api-client";
import { kindForStory, rumorsStillOpen } from "@/lib/magic-news/briefing";
import { collapseReleaseSets, shopDate } from "@/lib/magic-news/parse";
import type { MagicNewsDigest, MagicNewsRumor, MagicNewsStory, MagicNewsStoryKind, SecretLairDrop } from "@/lib/magic-news/types";
import {
  BellOutline,
  BellTick,
  CommandersMark,
  KindArt,
  LairMark,
  LanternMark,
  LodgeMark,
  MagpieMark,
  ReleasesMark,
  StoriesMark,
} from "@/components/ledger-marks";

type Mode = "dark" | "light";

type LodgeEvent = {
  id: string;
  title: string;
  description?: string;
  startAt: string;
  endAt: string;
  signupUrl?: string;
  flyers?: {
    portrait?: { imageUrl?: string };
    landscape?: { imageUrl?: string };
  };
};

const ORANGE = "#F2913D";
const GOLD = "#F2B544";
const PALE = "#F6D27A";
const STAMP = "#B3202A";
const INK = "#2B1C10";
const CREAM = "#F7F0E4";
const NAVY = "#0B0D14";

const TINT = {
  stories: "#C8661C",
  commanders: "#B08D3C",
  releases: "#2F6B4F",
  lair: "#7A2E3A",
  rumor: "#6E6A86",
} as const;

const DISPLAY = "var(--font-display), Georgia, serif";
const TEXT = "var(--font-dm-sans), sans-serif";

function useNewsMode(variant: Mode): Mode {
  const [mode, setMode] = useState<Mode>(variant);
  useEffect(() => {
    const read = () => {
      const storefrontLight = document.documentElement.getAttribute("data-storefront") === "light";
      setMode(variant === "light" || storefrontLight ? "light" : "dark");
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-storefront"] });
    return () => observer.disconnect();
  }, [variant]);
  return mode;
}

function useScryfallArt(queries: string[]): Record<string, string> {
  const key = queries.filter(Boolean).join("|");
  const [art, setArt] = useState<Record<string, string>>({});
  useEffect(() => {
    const names = key ? [...new Set(key.split("|"))] : [];
    if (!names.length) return;
    let cancel = false;
    void (async () => {
      const next: Record<string, string> = {};
      for (const name of names) {
        try {
          const response = await fetch(
            `https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(name)}`,
            { headers: { Accept: "application/json" } },
          );
          if (response.ok) {
            const card = (await response.json()) as {
              image_uris?: { art_crop?: string };
              card_faces?: Array<{ image_uris?: { art_crop?: string } }>;
            };
            const url = card.image_uris?.art_crop ?? card.card_faces?.[0]?.image_uris?.art_crop;
            if (url) next[name] = url;
          }
        } catch {
          // A missing card keeps the mat empty of a picture, not a guessed one.
        }
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      if (!cancel) setArt(next);
    })();
    return () => {
      cancel = true;
    };
  }, [key]);
  return art;
}

function chicagoMonth(offset: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());
  let year = Number(parts.find((part) => part.type === "year")?.value);
  let month = Number(parts.find((part) => part.type === "month")?.value) + offset;
  while (month > 12) {
    month -= 12;
    year += 1;
  }
  while (month < 1) {
    month += 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

function chicagoDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function plain(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

function shopDateLabel(): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date());
}

function weekdayName(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    weekday: "long",
  }).format(new Date(iso));
}

function monthDayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    month: "long",
    day: "numeric",
  }).format(new Date(iso));
}

function clockLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function daysUntil(day: string): number {
  const target = Date.parse(`${day.slice(0, 10)}T00:00:00Z`);
  const today = Date.parse(`${shopDate()}T00:00:00Z`);
  return Math.round((target - today) / 86_400_000);
}

function dateParts(day: string): { month: string; date: string } {
  const parsed = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  return {
    month: parsed.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
    date: String(parsed.getUTCDate()),
  };
}

function pickEvent(events: LodgeEvent[]): { event: LodgeEvent; today: boolean } | null {
  const today = shopDate();
  const upcoming = [...events].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const onToday = upcoming.find((event) => chicagoDay(event.startAt) === today);
  if (onToday) return { event: onToday, today: true };
  const next = upcoming.find((event) => chicagoDay(event.startAt) >= today);
  return next ? { event: next, today: false } : null;
}

function storyKind(story: MagicNewsStory): MagicNewsStoryKind {
  return kindForStory(story);
}

export function MagicNewsBoard({
  variant,
  href,
  admin = false,
  storeSlug,
}: {
  variant: Mode;
  href: string;
  admin?: boolean;
  storeSlug?: string;
}) {
  const mode = useNewsMode(variant);
  const [digest, setDigest] = useState<MagicNewsDigest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<LodgeEvent[] | null>(null);
  const [eventsFailed, setEventsFailed] = useState(false);
  const [reading, setReading] = useState<string | null>(null);
  const [cutsOpen, setCutsOpen] = useState(false);
  const [shopStory, setShopStory] = useState<MagicNewsStory | null>(null);
  const [freshRumors, setFreshRumors] = useState<MagicNewsRumor[] | null>(null);

  useEffect(() => {
    let cancel = false;
    const request = admin ? adminFetch(href) : fetch(href);
    request
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "News could not be loaded");
        if (!cancel) setDigest(body.digest as MagicNewsDigest);
      })
      .catch((err) => {
        if (!cancel) setError(err instanceof Error ? err.message : "News could not be loaded");
      });
    return () => {
      cancel = true;
    };
  }, [admin, href]);

  useEffect(() => {
    if (!storeSlug) return;
    let cancel = false;
    fetch(`/api/store/${encodeURIComponent(storeSlug)}/news/extras`)
      .then(async (response) => (response.ok ? response.json() : null))
      .then((body: { story?: MagicNewsStory | null; rumors?: MagicNewsRumor[] | null } | null) => {
        if (cancel || !body) return;
        if (body.story?.title) setShopStory(body.story);
        if (body.rumors?.length) setFreshRumors(body.rumors);
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, [storeSlug]);

  useEffect(() => {
    if (!storeSlug || !digest) return;
    let maker = window.localStorage.getItem("lodge-snow-maker");
    if (!maker) {
      maker = Math.random().toString(36).slice(2) + Date.now().toString(36);
      window.localStorage.setItem("lodge-snow-maker", maker);
    }
    const host = window as Window & {
      __SNOW_API?: string;
      __SNOW_MAKER?: string;
      __snowGeneration?: number;
    };
    const previousApi = host.__SNOW_API;
    const previousMaker = host.__SNOW_MAKER;
    host.__SNOW_API = `/api/store/${encodeURIComponent(storeSlug)}/snowflakes`;
    host.__SNOW_MAKER = maker;
    const script = document.createElement("script");
    script.src = "/snowflake/cut.js?v=3";
    script.async = false;
    document.body.appendChild(script);
    return () => {
      host.__snowGeneration = (host.__snowGeneration ?? 0) + 1;
      script.remove();
      host.__SNOW_API = previousApi;
      host.__SNOW_MAKER = previousMaker;
    };
  }, [storeSlug, digest]);

  useEffect(() => {
    if (!storeSlug) return;
    let cancel = false;
    const months = [chicagoMonth(0), chicagoMonth(1)];
    void Promise.all(
      months.map(async (month) => {
        const response = await fetch(`/api/store/${encodeURIComponent(storeSlug)}/events?month=${month}`);
        if (!response.ok) throw new Error("calendar");
        const body = (await response.json()) as { events?: LodgeEvent[] };
        return body.events ?? [];
      }),
    )
      .then((groups) => {
        if (!cancel) setEvents(groups.flat());
      })
      .catch(() => {
        if (!cancel) setEventsFailed(true);
      });
    return () => {
      cancel = true;
    };
  }, [storeSlug]);

  const lairQueries = digest
    ? digest.secretLairs.flatMap((drop) => (drop.names[0] ? [drop.names[0]] : []))
    : [];
  const lairArt = useScryfallArt(lairQueries);
  const partnerQueries = digest
    ? digest.commanders.slice(0, 30).flatMap((commander) => commander.name.split(/\s+\/\s+/).slice(1))
    : [];
  const partnerArt = useScryfallArt(partnerQueries);

  const page = mode === "light" ? CREAM : NAVY;
  const ink = mode === "light" ? INK : CREAM;
  const quiet = mode === "light" ? "#5c4636" : "#d9cbb6";
  const grain = mode === "light"
    ? "repeating-linear-gradient(0deg, rgba(43,28,16,0.05) 0 1px, transparent 1px 5px)"
    : "repeating-linear-gradient(0deg, rgba(246,210,122,0.06) 0 1px, transparent 1px 6px)";

  if (error) {
    return (
      <LedgerShell page={page} ink={ink} text>
        <EmptyScene grain={grain} tint={TINT.stories} title="Could not load" detail={error} />
      </LedgerShell>
    );
  }
  if (!digest) {
    return (
      <LedgerShell page={page} ink={ink} text>
        <p style={{ fontSize: 16 }}>Loading the board…</p>
      </LedgerShell>
    );
  }

  const baseStories = digest.briefing?.stories ?? [];
  const stories = shopStory && !baseStories.some((story) => story.sourceUrl === shopStory.sourceUrl)
    ? (baseStories.length ? [baseStories[0], shopStory, ...baseStories.slice(1)] : [shopStory])
    : baseStories;
  const rumors = rumorsStillOpen(stories, freshRumors ?? digest.rumors ?? []);
  const lead = stories[0];
  const latest = stories.slice(1, 5);
  const commanders = digest.commanders.slice(0, 30);
  const shown = commanders.slice(0, 6);
  const coming = comingRows(digest, lairArt);
  const lodge = events ? pickEvent(events) : null;
  const deckHref = storeSlug ? `/s/${encodeURIComponent(storeSlug)}/decks/new` : undefined;
  const calendarHref = storeSlug ? `/s/${encodeURIComponent(storeSlug)}/calendar` : undefined;

  return (
    <LedgerShell page={page} ink={ink} text>
      <header style={{ backgroundColor: page, backgroundImage: grain, padding: "28px 8px 20px" }}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <img src="/brand/tgl-logo-wreath.png" alt="The Game Lodge" className="h-28 w-28 shrink-0" />
          <div>
            <h1 style={{ fontFamily: DISPLAY, fontSize: "clamp(2rem, 4vw, 3rem)", lineHeight: 1, fontWeight: 600 }}>
              The Lodge Ledger
            </h1>
            <p style={{ marginTop: 8, fontSize: 16, color: quiet }}>{shopDateLabel()}</p>
            <div style={{ marginTop: 10, height: 1, background: GOLD }} />
            <div style={{ marginTop: 3, height: 1, background: PALE }} />
          </div>
        </div>
      </header>

      <style>{`.ledger-columns > div > section{position:relative;background:${mode === "light" ? "rgba(247,240,228,0.55)" : "rgba(11,13,20,0.42)"};backdrop-filter:blur(16px) saturate(1.25);-webkit-backdrop-filter:blur(16px) saturate(1.25);border:1px solid ${mode === "light" ? "rgba(43,28,16,0.14)" : "rgba(246,210,122,0.18)"};padding:16px}#lodge-card,#coming-soon{padding:26px 22px 22px}#cut-a-snowflake{background-color:${mode === "light" ? "rgba(247,240,228,0.55)" : "rgba(11,13,20,0.42)"};background-image:url("/brand/christmas-garland.png?v=3"),url("/brand/christmas-garland.png?v=3"),url("/brand/christmas-garland-v.png?v=3"),url("/brand/christmas-garland-v.png?v=3");background-repeat:repeat-x,repeat-x,repeat-y,repeat-y;background-position:top center,bottom center,left center,right center;background-size:auto 20px,auto 20px,20px auto,20px auto;border:none;padding:28px 26px 24px}.lodge-light{animation-name:lodge-light;animation-timing-function:ease-in-out;animation-iteration-count:infinite}@keyframes lodge-light{0%,40%{opacity:1}55%{opacity:.22}78%,100%{opacity:1}}@media (prefers-reduced-motion:reduce){.lodge-light{animation:none}}`}</style>
      <div className="ledger-columns relative mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <GarlandLights />
        <div className="flex flex-col gap-6">
          <section id="lodge-card">
            <SectionLabel light={mode === "light"} tint={GOLD} emblem={<LodgeMark className="h-6 w-6" />} label={lodge && !lodge.today ? "Next at the Lodge" : "Today at the Lodge"} />
            {eventsFailed ? (
              <EmptyScene grain={grain} tint={TINT.stories} title="Could not load" detail="The shop calendar did not answer." />
            ) : !events ? (
              <p style={{ marginTop: 16, fontSize: 16 }}>Checking the calendar…</p>
            ) : lodge ? (
              <LodgeBand
                lodge={lodge}
                ink={ink}
                quiet={quiet}
                calendarHref={calendarHref}
                ground={mode === "light" ? "#E4D5BC" : "#1A1612"}
                mark={mode === "light" ? INK : GOLD}
                link={mode === "light" ? "#6B3410" : ORANGE}
              />
            ) : (
              <EmptyScene grain={grain} tint={TINT.stories} title="Nothing on at the Lodge this week" detail="The calendar has no upcoming event." />
            )}
          </section>

          <section>
            <SectionLabel light={mode === "light"} tint={TINT.stories} emblem={<StoriesMark className="h-6 w-6" />} label="Lead story" />
            {lead ? (
              <LeadStory
                story={lead}
                ink={ink}
                quiet={quiet}
                open={reading === (lead.sourceUrl || lead.title)}
                onRead={() => setReading(lead.sourceUrl || lead.title)}
                onClose={() => setReading(null)}
              />
            ) : (
              <EmptyScene grain={grain} tint={TINT.stories} title="No news yet today" detail="The next briefing is at noon or 6pm." />
            )}
          </section>

          <section>
            <SectionLabel light={mode === "light"} tint={TINT.stories} emblem={<StoriesMark className="h-6 w-6" />} label="Latest" />
            {latest.length ? (
              <ul className="mt-4 flex flex-col gap-4">
                {latest.map((story) => {
                  const key = story.sourceUrl || story.title;
                  return (
                    <LatestRow
                      key={key}
                      story={story}
                      ink={ink}
                      link={mode === "light" ? "#6B3410" : ORANGE}
                      plate={page}
                      open={reading === key}
                      onRead={() => setReading(reading === key ? null : key)}
                    />
                  );
                })}
              </ul>
            ) : (
              <p style={{ marginTop: 16, fontSize: 16, color: quiet }}>No further stories in this briefing.</p>
            )}
          </section>
          {storeSlug ? (
            <SnowflakeBench page={page} ink={ink} quiet={quiet} tool={mode === "light" ? "#efe4d2" : "#1a1f30"} edge={mode === "light" ? "#c9b79a" : "#343b55"} />
          ) : null}
        </div>

        <div className="flex flex-col gap-6">
          <section>
            <SectionLabel light={mode === "light"} tint={TINT.commanders} emblem={<CommandersMark className="h-6 w-6" />} label="Cut commanders" />
            <p style={{ marginTop: 12, fontSize: 16 }}>These commanders cannot be used at the Lodge.</p>
            {shown.length ? (
              <>
                <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {shown.map((commander, index) => (
                    <CommanderCard
                      key={`${commander.name}-${index}`}
                      name={commander.name}
                      images={commanderImages(commander, partnerArt)}
                      rank={index + 1}
                      href={deckHref ?? commander.href}
                      detail={`${commander.topCuts.toLocaleString()} finishes`}
                      largeStamp
                    />
                  ))}
                </ul>
                <OrangeButton className="mt-4" onClick={() => setCutsOpen((open) => !open)}>
                  {cutsOpen ? "Hide the list" : `Full list of ${commanders.length}`}
                </OrangeButton>
                {cutsOpen ? (
                  <ol className="mt-4 flex flex-col">
                    {commanders.map((commander, index) => (
                      <li key={`${commander.name}-${index}`} className="flex items-center gap-3 border-b py-3" style={{ borderColor: quiet }}>
                        <RankToken rank={index + 1} small />
                        <div className="relative h-14 w-[4.6rem] shrink-0 overflow-hidden" style={{ background: TINT.commanders }}>
                          <CommanderFaces images={commanderImages(commander, partnerArt)} />
                          <CutStamp small />
                        </div>
                        <a href={deckHref ?? commander.href} className="min-w-0 flex-1 font-semibold" style={{ fontSize: 16, color: ink }}>
                          {commander.name}
                        </a>
                      </li>
                    ))}
                  </ol>
                ) : null}
              </>
            ) : (
              <EmptyScene grain={grain} tint={TINT.commanders} title="No cut list yet" detail="The rankings have not come in." />
            )}
          </section>

          <section id="coming-soon" className="min-w-0 overflow-x-clip">
            <SectionLabel light={mode === "light"} tint={TINT.releases} emblem={<ReleasesMark className="h-6 w-6" />} label="Coming soon" />
            {coming.length ? (
              <ul className="mt-4 flex flex-col gap-4">
                {coming.map((row) => (
                  <ComingRow key={row.key} row={row} ink={ink} quiet={quiet} />
                ))}
              </ul>
            ) : (
              <p style={{ marginTop: 16, fontSize: 16, color: quiet }}>Nothing dated ahead of today.</p>
            )}
          </section>

          <section>
            <SectionLabel light={mode === "light"} tint={TINT.rumor} emblem={<MagpieMark className="h-6 w-6" />} label="Rumour mill" />
            {rumors.length ? (
              <ul className="mt-4 flex flex-col gap-4">
                {rumors.map((rumor, index) => (
                  <li key={`${rumor.sourceUrl || rumor.claim}-${index}`}>
                    <p style={{ fontSize: 16, fontWeight: 600 }}>{rumor.claim}</p>
                    {rumor.detail ? <p style={{ marginTop: 4, fontSize: 16, color: quiet }}>{rumor.detail}</p> : null}
                    <p style={{ marginTop: 6, fontSize: 13, letterSpacing: "0.08em", textTransform: "uppercase", color: TINT.rumor }}>
                      Unconfirmed
                    </p>
                    {rumor.sourceUrl ? (
                      <a href={rumor.sourceUrl} style={{ display: "inline-block", marginTop: 8, fontSize: 16, color: mode === "light" ? "#6B3410" : ORANGE }}>
                        Read the source
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ marginTop: 16, fontSize: 16, color: quiet }}>No sourced rumors today.</p>
            )}
          </section>
        </div>
      </div>

      <p style={{ marginTop: 36, padding: "12px 8px", fontSize: 13, color: quiet, background: mode === "light" ? "rgba(247,240,228,0.55)" : "rgba(11,13,20,0.42)", backdropFilter: "blur(16px) saturate(1.25)" }}>
        Commanders from EDHTop16. Sets from Scryfall. Standard from What&apos;s in Standard
        {digest.nextRotation ? ` · next rotation ${digest.nextRotation}` : ""}. Stories and rumors refresh at noon and 6pm.
      </p>
    </LedgerShell>
  );
}

function LedgerShell({
  page,
  ink,
  text,
  children,
}: {
  page: string;
  ink: string;
  text?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="relative h-full" style={{ background: page, color: ink, fontFamily: text ? TEXT : undefined }}>
      <canvas id="snow" aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 h-full w-full" />
      <div className="relative z-10 h-full overflow-y-auto px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </div>
    </div>
  );
}

function SnowflakeBench({ page, ink, quiet, tool, edge }: { page: string; ink: string; quiet: string; tool: string; edge: string }) {
  const toolButton = { fontWeight: 600, fontSize: 15, color: ink, background: tool, border: `1px solid ${edge}`, borderRadius: 8, padding: "11px 16px", minHeight: 44 } as const;
  return (
    <section id="cut-a-snowflake" className="px-2 py-4 text-center" style={{ color: ink }}>
      <style>{`#bScissors.on{border-color:#F2B544;box-shadow:inset 0 0 0 2px rgba(242,181,68,.35)}#stage.cutting{cursor:none}#bUndo:disabled,#bScissors:disabled,#bClear:disabled,#bDone:disabled{opacity:.45}`}</style>
      <h2 style={{ fontFamily: DISPLAY, fontSize: "clamp(1.6rem, 4vw, 2.4rem)", fontWeight: 600, letterSpacing: "0.04em" }}>
        Cut a Snowflake
      </h2>
      <div style={{ width: 220, height: 4, borderTop: `1px solid ${GOLD}`, borderBottom: `1px solid ${GOLD}`, margin: "8px auto 10px" }} />
      <p style={{ color: quiet, fontSize: 16, maxWidth: 520, margin: "0 auto 6px" }}>
        Your paper is folded in quarters. Snip pieces out, unfold it, and it joins the snow falling over the news page for everyone.
      </p>
      <canvas id="stage" role="img" aria-label="A square of paper folded in quarters, ready to cut" className="mx-auto block w-full max-w-[640px] touch-none" style={{ aspectRatio: "1" }} />
      <div id="msg" aria-live="polite" style={{ minHeight: 26, margin: "2px 0 10px", color: GOLD, fontSize: 15 }}>
        Pick up the scissors, then hold and drag across the paper to cut.
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button id="bScissors" type="button" aria-pressed="false" title="Scissors" style={{ ...toolButton, display: "inline-flex", alignItems: "center", gap: 8 }}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="6" cy="6.5" r="2.8" />
            <circle cx="6" cy="17.5" r="2.8" />
            <path d="M8.3 8.2 20 18M8.3 15.8 20 6" />
          </svg>
          Scissors
        </button>
        <button id="bUndo" type="button" disabled style={toolButton}>Undo cut</button>
        <button id="bClear" type="button" style={toolButton}>Start over</button>
        <button id="bDone" type="button" style={{ fontWeight: 600, fontSize: 15, color: INK, background: ORANGE, border: `1px solid ${ORANGE}`, borderRadius: 8, padding: "11px 16px", minHeight: 44 }}>Done — unfold it</button>
      </div>
      <p style={{ marginTop: 16, color: quiet, fontSize: 13 }}>
        <label><input type="checkbox" id="snowOn" defaultChecked /> Show falling snow</label>
        {" · "}Everyone&apos;s snowflakes fall here. Six cuts a day.
      </p>
    </section>
  );
}

const BULB_COLORS = ["#e23b3b", "#f2b544", "#3caf6e", "#4aa3e8", "#f27a3d"];

function GarlandLights() {
  const svgRef = useRef<SVGSVGElement>(null);
  const [wire, setWire] = useState("");
  const [bulbs, setBulbs] = useState<{ x: number; y: number; color: string; duration: number; delay: number }[]>([]);

  useEffect(() => {
    const svg = svgRef.current;
    const root = svg?.parentElement;
    if (!svg || !root) return;

    const measure = () => {
      const rootBox = root.getBoundingClientRect();
      const sections = [...root.querySelectorAll("#lodge-card, #coming-soon, #cut-a-snowflake")];
      const rects = sections.flatMap((section) => {
        const box = section.getBoundingClientRect();
        const rect = {
          x: box.left - rootBox.left + 10,
          y: box.top - rootBox.top + 10,
          r: box.right - rootBox.left - 10,
          b: box.bottom - rootBox.top - 10,
        };
        return rect.r - rect.x > 40 && rect.b - rect.y > 40 ? [rect] : [];
      });
      const d = rects.map((rect) => `M ${rect.x} ${rect.y} L ${rect.r} ${rect.y} L ${rect.r} ${rect.b} L ${rect.x} ${rect.b} Z`).join(" ");
      setWire(d);
      if (!d) {
        setBulbs([]);
        return;
      }
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
      const length = path.getTotalLength();
      const placed: { x: number; y: number }[] = [];
      const next: { x: number; y: number; color: string; duration: number; delay: number }[] = [];
      for (let distance = 8; distance < length; distance += 24) {
        const point = path.getPointAtLength(distance);
        if (placed.some((spot) => (spot.x - point.x) ** 2 + (spot.y - point.y) ** 2 < 196)) continue;
        placed.push(point);
        const index = next.length;
        next.push({
          x: point.x,
          y: point.y,
          color: BULB_COLORS[index % BULB_COLORS.length],
          duration: 1.35 + (index % 4) * 0.42,
          delay: -((index * 0.29) % 2.8),
        });
      }
      path.remove();
      setBulbs(next);
    };

    const observer = new ResizeObserver(measure);
    const watch = () => {
      observer.disconnect();
      observer.observe(root);
      root.querySelectorAll(":scope > div, :scope > div > section").forEach((node) => observer.observe(node));
    };
    measure();
    watch();
    const later = window.setTimeout(measure, 600);
    window.addEventListener("resize", measure);
    return () => {
      window.clearTimeout(later);
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  return (
    <svg ref={svgRef} className="pointer-events-none absolute inset-0 z-20 overflow-visible" aria-hidden="true">
      <path d={wire} fill="none" stroke="#1e4a2c" strokeWidth="1.5" />
      {bulbs.map((bulb, index) => (
        <g key={index} className="lodge-light" style={{ animationDuration: `${bulb.duration}s`, animationDelay: `${bulb.delay}s` }}>
          <circle cx={bulb.x} cy={bulb.y} r="6" fill={bulb.color} opacity="0.38" />
          <circle cx={bulb.x} cy={bulb.y} r="3" fill={bulb.color} />
        </g>
      ))}
    </svg>
  );
}

function SectionLabel({ tint, emblem, label, light }: { tint: string; emblem: ReactNode; label: string; light?: boolean }) {
  return (
    <div>
      <div className="flex items-center gap-2" style={{ color: light ? INK : tint }}>
        {emblem}
        <h2 style={{ fontFamily: DISPLAY, fontSize: 13, letterSpacing: "0.16em", textTransform: "uppercase", fontWeight: 700 }}>
          {label}
        </h2>
      </div>
      <div style={{ marginTop: 8, height: 1, background: light ? "#6B4E16" : GOLD }} />
    </div>
  );
}

function OrangeButton({
  children,
  onClick,
  href,
  className,
  type = "button",
  target,
}: {
  children: ReactNode;
  onClick?: () => void;
  href?: string;
  className?: string;
  type?: "button" | "submit";
  target?: "_top" | "_blank";
}) {
  const style = {
    background: ORANGE,
    color: INK,
    fontSize: 16,
    fontWeight: 700,
    padding: "8px 14px",
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    maxWidth: "100%",
  } as const;
  if (href) {
    return <a href={href} target={target} className={className} style={style}>{children}</a>;
  }
  return <button type={type} className={className} style={style} onClick={onClick}>{children}</button>;
}

function NotifyControl({ id }: { id: string }) {
  const storageKey = `lodge-ledger-notify:${id}`;
  const [saved, setSaved] = useState(false);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  useEffect(() => {
    setSaved(window.localStorage.getItem(storageKey) != null);
  }, [storageKey]);
  if (saved) {
    return (
      <span className="inline-flex items-center gap-2" style={{ color: ORANGE, fontSize: 16, fontWeight: 700 }}>
        <BellTick className="h-5 w-5" />
        You&apos;re on the list
      </span>
    );
  }
  if (!open) {
    return (
      <OrangeButton onClick={() => setOpen(true)}>
        <BellOutline className="h-5 w-5" />
        Notify me
      </OrangeButton>
    );
  }
  return (
    <form
      className="flex min-w-0 max-w-full flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const value = email.trim();
        if (!value.includes("@")) return;
        window.localStorage.setItem(storageKey, value);
        setSaved(true);
      }}
    >
      <input
        type="email"
        required
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="Email"
        aria-label="Email for a reminder"
        style={{ background: "transparent", color: "inherit", border: `1px solid ${GOLD}`, fontSize: 16, padding: "8px 10px", width: "100%", maxWidth: 220 }}
      />
      <OrangeButton type="submit">Notify me</OrangeButton>
    </form>
  );
}

function LodgeBand({
  lodge,
  ink,
  quiet,
  calendarHref,
  ground,
  mark,
  link,
}: {
  lodge: { event: LodgeEvent; today: boolean };
  ink: string;
  quiet: string;
  calendarHref?: string;
  ground: string;
  mark: string;
  link: string;
}) {
  const picture =
    lodge.event.flyers?.landscape?.imageUrl ||
    lodge.event.flyers?.portrait?.imageUrl ||
    (/rift\s*bound/i.test(lodge.event.title) ? "/news-art/riftbound.png?v=4" : undefined);
  const when = lodge.today
    ? clockLabel(lodge.event.startAt)
    : `${monthDayLabel(lodge.event.startAt)} · ${clockLabel(lodge.event.startAt)}`;
  return (
    <article className="mt-2 grid grid-cols-1 items-stretch gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
      <div>
        <p style={{ fontFamily: DISPLAY, fontSize: 13, letterSpacing: "0.08em", textTransform: "uppercase", color: quiet }}>
          {lodge.today ? "Today" : weekdayName(lodge.event.startAt)}
        </p>
        <h3 style={{ marginTop: 2, fontSize: 20, fontWeight: 700, color: ink, lineHeight: 1.15 }}>{lodge.event.title}</h3>
        <p style={{ marginTop: 2, fontSize: 16, color: quiet }}>
          {when}
        </p>
        {lodge.event.description ? (
          <p style={{ marginTop: 4, fontSize: 16 }}>{plain(lodge.event.description)}</p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <OrangeButton href={lodge.event.signupUrl || calendarHref}>Register</OrangeButton>
          <NotifyControl id={`event-${lodge.event.id}`} />
          {calendarHref ? (
            <a href={calendarHref} style={{ fontSize: 16, color: link, fontWeight: 700 }}>Open the calendar</a>
          ) : null}
        </div>
      </div>
      <div className="grid min-h-[168px] place-items-center overflow-hidden" style={{ background: ground, color: mark }}>
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={picture} alt="" className="h-full w-full object-cover" style={{ objectPosition: picture.includes("riftbound") ? "center" : "center 30%" }} />
        ) : (
          <KindArt kind="store" className="h-24 w-24" />
        )}
      </div>
    </article>
  );
}

function LeadStory({
  story,
  ink,
  quiet,
  open,
  onRead,
  onClose,
}: {
  story: MagicNewsStory;
  ink: string;
  quiet: string;
  open: boolean;
  onRead: () => void;
  onClose: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const showPhoto = Boolean(story.imageUrl) && !failed;
  return (
    <article className="mt-4">
      {showPhoto ? (
        <div className="relative aspect-video overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={story.imageUrl ?? ""}
            alt=""
            className="h-full w-full object-cover"
            style={{ objectPosition: "center 30%" }}
            onError={() => setFailed(true)}
          />
          <div
            className="absolute inset-x-0 bottom-0 flex items-end"
            style={{ height: "45%", background: "linear-gradient(to top, rgba(0,0,0,0.7), rgba(0,0,0,0))" }}
          >
            <h3 className="px-4 pb-4" style={{ fontFamily: DISPLAY, fontSize: "clamp(1.5rem, 3vw, 2.25rem)", lineHeight: 1.1, color: "#ffffff" }}>
              {story.title}
            </h3>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_42%]">
          <div className="grid aspect-[4/3] place-items-center sm:order-2" style={{ background: TINT.stories, color: INK }}>
            <KindArt kind={storyKind(story)} className="h-28 w-28" />
          </div>
          <div className="p-4 sm:order-1">
            <h3 style={{ fontFamily: DISPLAY, fontSize: "clamp(1.5rem, 3vw, 2.25rem)", lineHeight: 1.1, color: ink }}>
              {story.title}
            </h3>
          </div>
        </div>
      )}
      <p style={{ marginTop: 12, fontSize: 16, color: quiet }}>{story.summary}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <OrangeButton onClick={open ? onClose : onRead}>{open ? "Close" : "Read"}</OrangeButton>
        <OrangeButton onClick={() => shareStory(story)}>Share</OrangeButton>
      </div>
      {open ? (
        <div className="mt-4" style={{ fontSize: 16 }}>
          {story.bullets.length ? (
            <ul className="list-disc pl-5">
              {story.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
            </ul>
          ) : null}
          <p style={{ marginTop: 8, color: quiet }}>{[story.published, story.source].filter(Boolean).join(" · ")}</p>
          {story.sourceUrl ? (
            <a href={story.sourceUrl} style={{ display: "inline-block", marginTop: 8, color: ORANGE }}>Read the source</a>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function latestPicture(story: MagicNewsStory): string | null {
  if (storyKind(story) === "store" && story.imageUrl) return story.imageUrl;
  const title = story.title.toLowerCase();
  if (title.includes("nauctis")) return "/news-art/nau.png";
  if (title.includes("darkhold")) return "/news-art/mdd.png";
  return null;
}

function LatestRow({
  story,
  ink,
  link,
  plate,
  open,
  onRead,
}: {
  story: MagicNewsStory;
  ink: string;
  link: string;
  plate: string;
  open: boolean;
  onRead: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const photo = !failed ? latestPicture(story) : null;
  return (
    <li className="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
      <div className="relative aspect-[4/3] w-24 overflow-hidden" style={{ background: plate, color: ink }}>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" className="h-full w-full object-cover" style={{ objectPosition: "center 30%" }} onError={() => setFailed(true)} />
        ) : (
          <div className="grid h-full place-items-center">
            <KindArt kind={storyKind(story)} className="h-12 w-12" />
          </div>
        )}
      </div>
      <div>
        <p style={{ fontSize: 16, fontWeight: 700, color: ink }}>{story.title}</p>
        <div className="mt-2 flex gap-3">
          <button type="button" style={{ fontSize: 16, color: link, fontWeight: 700 }} onClick={onRead}>{open ? "Close" : "Read"}</button>
          <button type="button" style={{ fontSize: 16, color: link, fontWeight: 700 }} onClick={() => shareStory(story)}>Share</button>
        </div>
        {open ? <p style={{ marginTop: 8, fontSize: 16 }}>{story.summary}</p> : null}
      </div>
    </li>
  );
}

function commanderImages(
  commander: { name: string; imageUrl: string | null; imageUrls?: string[] },
  extra: Record<string, string>,
): string[] {
  const stored = (commander.imageUrls ?? []).filter((url) => url && url !== commander.imageUrl);
  if (commander.imageUrl && stored.length) return [commander.imageUrl, stored[0]];
  const partners = commander.name.split(/\s+\/\s+/).map((part) => part.trim()).filter(Boolean);
  const second = partners[1] ? extra[partners[1]] : "";
  if (commander.imageUrl && second && second !== commander.imageUrl) return [commander.imageUrl, second];
  return commander.imageUrl ? [commander.imageUrl] : [];
}

function CommanderFaces({ images }: { images: string[] }) {
  if (images.length >= 2) {
    return (
      <div className="grid h-full grid-cols-2">
        {images.slice(0, 2).map((url) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={url} src={url} alt="" className="h-full w-full object-cover" style={{ objectPosition: "center 30%" }} />
        ))}
      </div>
    );
  }
  if (images[0]) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={images[0]} alt="" className="h-full w-full object-cover" style={{ objectPosition: "center 30%" }} />
    );
  }
  return (
    <div className="grid h-full place-items-center" style={{ color: INK }}>
      <CommandersMark className="h-8 w-8" />
    </div>
  );
}

function CommanderCard({
  name,
  images,
  rank,
  href,
  detail,
  largeStamp,
}: {
  name: string;
  images: string[];
  rank: number;
  href?: string;
  detail: string;
  largeStamp?: boolean;
}) {
  return (
    <li>
      <a href={href} className="block">
        <div className="relative aspect-[4/3] overflow-hidden" style={{ background: TINT.commanders, containerType: "size" }}>
          <CommanderFaces images={images} />
          <RankToken rank={rank} />
          <CutStamp small={!largeStamp} />
        </div>
        <p style={{ marginTop: 8, fontSize: 16, fontWeight: 700 }}>{name}</p>
        <p style={{ fontSize: 13, color: TINT.commanders }}>{detail}</p>
      </a>
    </li>
  );
}

function RankToken({ rank, small }: { rank: number; small?: boolean }) {
  const size = small ? 28 : 40;
  return (
    <span
      className="absolute left-2 top-2 grid place-items-center"
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        background: TINT.commanders,
        color: INK,
        fontFamily: DISPLAY,
        fontSize: small ? 13 : 16,
        fontWeight: 700,
      }}
    >
      {rank}
    </span>
  );
}

function CutStamp({ small }: { small?: boolean }) {
  return (
    <span
      className="pointer-events-none absolute left-1/2 grid place-items-center font-black uppercase"
      style={{
        bottom: small ? 2 : "12%",
        width: small ? 42 : "66%",
        transform: "translateX(-50%) rotate(-12deg)",
        border: `${small ? 2 : 4}px solid ${STAMP}`,
        boxShadow: `inset 0 0 0 ${small ? 1 : 2}px ${STAMP}, 0 0 0 1px ${CREAM}`,
        background: "rgba(247,240,228,0.94)",
        color: STAMP,
        fontFamily: DISPLAY,
        fontSize: small ? 11 : "clamp(1.15rem, 15cqi, 2.4rem)",
        letterSpacing: small ? "0.04em" : "0.1em",
        padding: small ? "1px 2px" : "4px 4px",
        lineHeight: 1,
      }}
    >
      CUT
    </span>
  );
}

const NAUCTIS_PRERELEASE =
  "https://thegamelodge.store/products/nauctis-the-sunken-realm-prerelease-ticket-in-store-only";

type Coming = {
  key: string;
  kind: "release" | "lair";
  title: string;
  day: string;
  imageUrl?: string;
  orderHref?: string;
};

const RELEASE_POSTERS: Record<string, string> = {
  nau: "/news-art/nau.png",
  nac: "/news-art/nac.png",
  mdd: "/news-art/mdd.png",
  mdc: "/news-art/mdc.png",
};

function releasePoster(code: string): string | undefined {
  return RELEASE_POSTERS[code.toLowerCase()];
}

function comingRows(digest: MagicNewsDigest, art: Record<string, string>): Coming[] {
  const today = shopDate();
  const releases = collapseReleaseSets(digest.releases)
    .filter((drop) => drop.releasedAt.slice(0, 10) >= today)
    .map((drop) => ({
      key: `release-${drop.code}-${drop.name}`,
      kind: "release" as const,
      title: drop.name,
      day: drop.releasedAt,
      imageUrl: releasePoster(drop.code),
      orderHref: /nauctis/i.test(drop.name) ? NAUCTIS_PRERELEASE : undefined,
    }));
  const lairs = digest.secretLairs
    .filter((drop) => drop.releasedAt.slice(0, 10) >= today)
    .map((drop: SecretLairDrop) => ({
      key: `lair-${drop.releasedAt}-${drop.names[0] ?? "lair"}`,
      kind: "lair" as const,
      title: drop.names.slice(0, 2).join(" · ") || "Secret Lair",
      day: drop.releasedAt,
      imageUrl: drop.names[0] ? art[drop.names[0]] : undefined,
    }));
  return [...releases, ...lairs].sort((a, b) => a.day.localeCompare(b.day));
}

function ComingRow({ row, ink, quiet }: { row: Coming; ink: string; quiet: string }) {
  const parts = dateParts(row.day);
  const days = daysUntil(row.day);
  const tint = row.kind === "release" ? TINT.releases : TINT.lair;
  return (
    <li className="min-w-0">
      <div className="flex min-w-0 items-center gap-3">
        {row.kind === "release" ? (
          <>
            {row.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={row.imageUrl} alt="" className="h-[72px] w-24 shrink-0 object-cover" style={{ objectPosition: "center 30%" }} />
            ) : null}
            <div className="grid h-[72px] w-14 shrink-0 place-items-center text-center" style={{ background: tint, color: CREAM }}>
              <span>
                <span style={{ display: "block", fontSize: 13, letterSpacing: "0.08em", textTransform: "uppercase" }}>{parts.month}</span>
                <span style={{ display: "block", fontFamily: DISPLAY, fontSize: 28, lineHeight: 1 }}>{parts.date}</span>
              </span>
            </div>
          </>
        ) : (
          <div className="h-24 w-24 shrink-0 p-1" style={{ border: `2px solid ${tint}` }}>
            {row.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={row.imageUrl} alt="" className="h-full w-full object-cover" style={{ objectPosition: "center 30%" }} />
            ) : (
              <div className="grid h-full place-items-center" style={{ background: tint, color: CREAM }}>
                <LairMark className="h-10 w-10" />
              </div>
            )}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p style={{ fontSize: 13, letterSpacing: "0.08em", textTransform: "uppercase", color: tint }}>
            {row.kind === "release" ? "Release" : "Secret Lair"}
          </p>
          <p style={{ fontSize: 16, fontWeight: 700, color: ink, overflowWrap: "anywhere" }}>{row.title}</p>
          <p style={{ fontFamily: DISPLAY, fontSize: 22, color: quiet }}>{days <= 0 ? "Today" : `${days} days`}</p>
        </div>
      </div>
      <div className="mt-3 max-w-full">
        {row.orderHref ? (
          <OrangeButton href={row.orderHref} target="_top">Prerelease</OrangeButton>
        ) : (
          <NotifyControl id={`${row.kind}-${row.key}`} />
        )}
      </div>
    </li>
  );
}

function EmptyScene({ grain, tint, title, detail }: { grain: string; tint: string; title: string; detail: string }) {
  return (
    <div className="mt-4 grid grid-cols-[96px_minmax(0,1fr)] items-center gap-3 p-3" style={{ backgroundImage: grain }}>
      <div className="grid h-16 place-items-center" style={{ color: tint }}>
        <LanternMark className="h-12 w-12" />
      </div>
      <div>
        <p style={{ fontSize: 16, fontWeight: 700 }}>{title}</p>
        <p style={{ fontSize: 16 }}>{detail}</p>
      </div>
    </div>
  );
}

async function shareStory(story: MagicNewsStory) {
  const url = story.sourceUrl || window.location.href;
  if (navigator.share) {
    try {
      await navigator.share({ title: story.title, url });
      return;
    } catch {
      return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // Sharing is optional. The story stays on the page.
  }
}
