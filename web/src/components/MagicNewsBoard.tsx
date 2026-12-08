"use client";

import { useEffect, useState } from "react";
import { adminFetch } from "@/lib/api-client";
import { shopDate } from "@/lib/magic-news/parse";
import type { MagicNewsDigest } from "@/lib/magic-news/types";

function percent(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function dayLabel(day: string): string {
  if (!day) return "";
  const date = new Date(`${day}T12:00:00Z`);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function MagicNewsBoard({
  variant,
  href,
  admin = false,
}: {
  variant: "dark" | "light";
  href: string;
  admin?: boolean;
}) {
  const [digest, setDigest] = useState<MagicNewsDigest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [commandersOpen, setCommandersOpen] = useState(false);
  const [storiesOpen, setStoriesOpen] = useState(false);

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

  const muted = variant === "dark" ? "text-[var(--text-lo)]" : "text-slate-500";
  const card = variant === "dark" ? "border-[var(--line)] bg-[var(--ink-800)]" : "border-slate-200 bg-white";
  const title = variant === "dark" ? "text-[var(--text-hi)]" : "text-slate-900";

  if (error) return <p className="text-sm text-red-500">{error}</p>;
  if (!digest) return <p className={`text-sm ${muted}`}>Loading the board…</p>;

  const updated = new Date(digest.updatedAt).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const briefing = digest.briefing;
  const visibleStories = briefing ? (storiesOpen ? briefing.stories : briefing.stories.slice(0, 3)) : [];

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className={`text-2xl font-semibold ${title}`}>
            MTG News Today{briefing ? ` — ${briefing.dateLabel}` : ""}
          </h1>
          <p className={`mt-1 text-xs ${muted}`}>Updated {updated}.</p>
        </div>
        <span className="rounded-full bg-[#3b6fd8] px-3 py-1.5 text-xs font-medium text-white">
          top news in MTG today
        </span>
      </header>

      {briefing && visibleStories.length ? (
        <section>
          <h2 className={`text-lg font-semibold ${title}`}>Today&apos;s biggest stories</h2>
          <ol className="mt-3 divide-y divide-white/10">
            {visibleStories.map((story, index) => (
              <li key={story.sourceUrl} className="flex gap-3 py-4">
                {story.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={story.imageUrl} alt="" className="h-16 w-12 shrink-0 rounded object-cover" />
                ) : (
                  <span className={`h-16 w-12 shrink-0 rounded ${card}`} />
                )}
                <div className="min-w-0">
                  <a href={story.sourceUrl} className={`font-medium underline-offset-2 hover:underline ${title}`}>
                    {index + 1}. {story.title}
                  </a>
                  <p className={`mt-1 text-sm ${muted}`}>{story.summary}</p>
                  {story.bullets.length ? (
                    <ul className={`mt-2 list-disc pl-5 text-sm ${muted}`}>
                      {story.bullets.map((bullet) => (
                        <li key={bullet}>{bullet}</li>
                      ))}
                    </ul>
                  ) : null}
                  <p className={`mt-2 text-xs ${muted}`}>
                    {story.published ? `${story.published} · ` : ""}
                    {story.source}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          {briefing.stories.length > 3 ? (
            <button
              type="button"
              className={`text-sm font-medium underline-offset-2 hover:underline ${title}`}
              onClick={() => setStoriesOpen((open) => !open)}
            >
              {storiesOpen ? "Show the top 3" : `Show all ${briefing.stories.length}`}
            </button>
          ) : null}
        </section>
      ) : null}

      <section>
        <h2 className={`text-lg font-semibold ${title}`}>Top 30 commanders</h2>
        <p className={`mt-1 text-sm ${muted}`}>{digest.commanderWindow}</p>
        <ol className="mt-3 space-y-2">
          {(commandersOpen ? digest.commanders : digest.commanders.slice(0, 3)).map((commander, index) => (
            <li key={commander.href} className={`flex gap-3 rounded-lg border p-3 ${card}`}>
              <span className={`w-6 text-sm ${muted}`}>{index + 1}</span>
              {commander.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={commander.imageUrl} alt="" className="h-12 w-16 rounded object-cover" />
              ) : null}
              <div className="min-w-0 flex-1">
                <a href={commander.href} className={`font-medium underline-offset-2 hover:underline ${title}`}>
                  {commander.name}
                </a>
                <p className={`text-xs ${muted}`}>{commander.colors}</p>
              </div>
              <div className={`text-right text-xs ${muted}`}>
                <p className={`text-sm font-semibold ${title}`}>{percent(commander.conversionRate)} convert</p>
                <p>{commander.topCuts.toLocaleString()} top cuts · {commander.entries.toLocaleString()} entries</p>
                <p>{percent(commander.metaShare)} of the field</p>
              </div>
            </li>
          ))}
        </ol>
        {digest.commanders.length > 3 ? (
          <button
            type="button"
            className={`mt-3 text-sm font-medium underline-offset-2 hover:underline ${title}`}
            onClick={() => setCommandersOpen((open) => !open)}
          >
            {commandersOpen ? "Show the top 3" : `Show all ${digest.commanders.length}`}
          </button>
        ) : null}
      </section>

      <section>
        <h2 className={`text-lg font-semibold ${title}`}>Upcoming releases</h2>
        <ul className="mt-3 space-y-1 text-sm">
          {digest.releases.filter((drop) => drop.releasedAt > shopDate()).map((drop) => (
            <li key={`${drop.code}-${drop.name}`} className={title}>
              <span className={muted}>{dayLabel(drop.releasedAt)} · </span>
              {drop.name}
              {drop.code ? <span className={muted}> ({drop.code})</span> : null}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className={`text-lg font-semibold ${title}`}>Secret Lair</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {digest.secretLairs.map((drop) => (
            <li key={drop.releasedAt}>
              <p className={`font-medium ${title}`}>{dayLabel(drop.releasedAt)}</p>
              <p className={muted}>{drop.names.join(" · ")}</p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className={`text-lg font-semibold ${title}`}>Standard right now</h2>
        {digest.nextRotation ? (
          <p className={`mt-1 text-sm ${muted}`}>The next sets leave in {digest.nextRotation}.</p>
        ) : null}
        <ul className="mt-3 columns-1 gap-6 text-sm sm:columns-2">
          {digest.standard.map((set) => (
            <li key={set.name} className={`mb-1 break-inside-avoid ${title}`}>
              {set.name}
              {set.rotates ? <span className={muted}> · through {set.rotates}</span> : null}
            </li>
          ))}
        </ul>
      </section>

      {digest.errors.length ? (
        <p className="text-sm text-amber-600">{digest.errors.join(" ")}</p>
      ) : null}

      <p className={`text-xs ${muted}`}>
        Commander standings are tournament results published by{" "}
        <a href="https://edhtop16.com/" className="underline">EDHTop16</a>. The Game Lodge is not affiliated with
        them. Set dates are from Scryfall. Standard legality is from{" "}
        <a href="https://whatsinstandard.com/" className="underline">What&apos;s in Standard</a>.
        This board refreshes at noon and 6pm. It does not follow social accounts.
      </p>
    </div>
  );
}
