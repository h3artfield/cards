"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import {PlayerDraft} from "./PlayerDraft";
import { useRouter } from "next/navigation";
import { CommanderPickerV1, type CommanderPickResultV1 } from "./CommanderPickerV1";
import type { CardSearchHitV1 as Hit } from "@/lib/professor-deck-editor/card-search-v1";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import { BRACKET_NAMES } from "@/lib/bracket-policy/december-2026";
type Choice = { id: string; name: string; reason: string; colors: string[]; text: string };
type Preview = {
  hash: string;
  draft: {
    support: { name: string; count: number; partners: string[] }[];
    gamePlan?: {
      label: string;
      goal: number;
      count: number;
      why: string;
      examples: string[];
      seen: number | null;
    }[];
    opening: string[];
    protect: string[];
    examples: { from: string; to: string; reason: string }[];
    list: string[];
    floor: number;
    score: number;
    lands: number;
    roles: [string, number][];
    comboChecked: boolean;
  };
};
export function BuildAround({ slug, inline=false }: { slug: string; inline?:boolean }) {
  const [q, query] = useState(""),
    [hits, show] = useState<Hit[]>([]),
    [seeds, set] = useState<Pick<Hit,"name"|"oracleId"|"colorIdentity">[]>([]),
    [choices, suggest] = useState<Choice[]>([]),
    [leader, choose] = useState<CommanderPickResultV1 | null>(null),
    [preview, view] = useState<Preview | null>(null),
    [target, aim] = useState(3),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const route = useRouter(),
    seq = useRef(0);
  const url = "/api/store/" + encodeURIComponent(slug) + "/professor/deck-editor/around";
  const call=useCallback(async (args: object, signal?:AbortSignal) => {
    const res = await fetch(url, {
      method: "POST", signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    const body = await res.json();
    if (!res.ok) throw Error(body.error || "Try again.");
    return body;
  },[url]);
  useEffect(() => {
    const ctl=new AbortController();
    if (q.trim().length < 2) return;
    const timer = setTimeout(() => {
      call({ q },ctl.signal)
        .then((r) => {
          if (!ctl.signal.aborted) show(r.hits);
        })
        .catch((e) => {
          if (!ctl.signal.aborted) fail(e.message);
        });
    }, 250);
    return () => {
      ctl.abort();
      clearTimeout(timer);
    };
  }, [q, call]);
  const colors = [...new Set(seeds.flatMap((s) => s.colorIdentity))];
  function reset() {
    seq.current++;
    wait(false);
    view(null);
    fail("");
  }
  function change(cards: typeof seeds) {
    reset();
    set(cards);
    suggest([]);
    query("");
    show([]);
    choose(null);
  }
  async function run(mode: "suggest" | "preview" | "save") {
    const id = ++seq.current;
    wait(true);
    fail("");
    try {
      const r = await call({
        ids: seeds.map((s) => s.oracleId),
        name: mode === "suggest" ? undefined : leader?.name,
        target,
        save: mode === "save" ? preview?.hash : undefined,
      });
      if (seq.current !== id) return;
      if (r.deckId)
        route.push(
          "/s/" + encodeURIComponent(slug) + "/decks/" + encodeURIComponent(r.deckId) + "?workshop=1",
        );
      else if (r.choices) {
        suggest(r.choices);
        if (!r.choices.length) fail("No compatible single commander found. Check your colors.");
      } else view(r);
    } catch (e) {
      if (seq.current === id) fail(e instanceof Error ? e.message : "Try again.");
    } finally {
      if (seq.current === id) wait(false);
    }
  }
  const btn = "professor-mtg-btn professor-mtg-btn--primary px-4 py-3 text-sm disabled:opacity-50";
  return (
    <details open={inline||undefined} className={inline?"nd-around":"professor-mtg-card mt-5 p-5 text-left"}>
      <summary hidden={inline} className="cursor-pointer">
        <b className="professor-mtg-title text-xl">Build around cards</b>
        <span className="professor-mtg-muted block text-sm mt-1">
          Start with a favorite, a combo or a whole package. Find the commander next.
        </span>
      </summary>
      <PlayerDraft slug={slug} kind="around" disabled={busy}
        draft={{commander:leader,seeds:seeds.map(({name,oracleId,colorIdentity})=>({name,oracleId,colorIdentity})),target}}
        resume={saved=>{change(saved.seeds);choose(saved.commander);aim(saved.target)}}/>
      <fieldset disabled={busy} className="mt-4 min-w-0 space-y-4">
        <label className="professor-mtg-label block">
          01 · Keep these cards
          <input
            className="professor-mtg-input block mt-2 w-full p-3 normal-case text-base tracking-normal"
            placeholder="Search any card, e.g. Scute Swarm"
            value={q}
            onChange={(e) => {query(e.target.value); show([]); fail("")}}
          />
        </label>
        {!!hits.length && (
          <div className="max-h-64 overflow-y-auto">
            {hits.map((h) => (
              <button
                key={h.oracleId}
                disabled={
                  !h.commanderLegal || seeds.length >= 30 || seeds.some((s) => s.oracleId === h.oracleId)
                }
                onClick={() => change([...seeds, h])}
                className="block w-full border-b border-white/10 py-2 text-left text-sm disabled:opacity-40"
              >
                {h.commanderLegal ? "+" : "Unavailable"} {h.name} · {h.manaCost || h.typeLine}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2 flex-wrap">
          {seeds.map((s) => (
            <button
              key={s.oracleId}
              onClick={() => change(seeds.filter((c) => c !== s))}
              className="rounded-lg border border-amber-300/40 px-3 py-2 text-sm"
            >
              {s.name} ×
            </button>
          ))}
        </div>
        {!!seeds.length && (
          <>
            <p className="text-sm">
              {seeds.length} of 30 · Required colors {colors.join(" / ") || "Any"} · Favorites start locked in
              the workshop.
            </p>
            <p className="professor-mtg-label">02 · Choose who leads</p>
            <button className={btn} onClick={() => run("suggest")}>
              Suggest commanders
            </button>
            <div className="grid gap-2 sm:grid-cols-2">
              {choices.map((c) => (
                <button
                  key={c.id}
                  aria-pressed={leader?.name === c.name}
                  onClick={() => {
                    reset();
                    choose({ name: c.name, slug: c.id, colorIdentity: c.colors });
                  }}
                  className="rounded-xl border border-white/20 p-3 text-left text-sm aria-pressed:border-amber-300 aria-pressed:bg-amber-400/10"
                >
                  {!inline&&<img
                    loading="lazy"
                    alt=""
                    src={scryfallNamedImageUrl(c.name)}
                    style={{ width: 72, float: "left", marginRight: 12, marginBottom: 8, borderRadius: 5 }}
                    onError={(e) => {
                      e.currentTarget.hidden = true;
                    }}
                  />}
                  <strong>
                    {c.name} · {c.colors.join("") || "C"}
                  </strong>
                  <p className="mt-2">{c.reason}</p>
                  <p className="professor-mtg-muted mt-2 text-xs">{c.text.slice(0, 220)}</p>
                </button>
              ))}
            </div>
            <CommanderPickerV1
              slug={slug}
              inputId="around-commander"
              placeholder="Or pick your own commander…"
              value={leader}
              onChange={(c) => {
                reset();
                choose(c);
              }}
            />
            {leader && (
              <>
                <p className="professor-mtg-label">03 · Draft with {leader.name}</p>
                <select
                  className="professor-mtg-input w-full p-3"
                  aria-label="Target bracket"
                  value={target}
                  onChange={(e) => {
                    reset();
                    aim(Number(e.target.value));
                  }}
                >
                  {Object.entries(BRACKET_NAMES).map(([b, n]) => (
                    <option key={b} value={b}>
                      B{b} · {n}
                    </option>
                  ))}
                </select>
                <button className={btn} onClick={() => run("preview")}>
                  Preview 100 cards
                </button>
              </>
            )}
            {preview && (
              <div className="space-y-3 text-sm">
                <b>
                  Structure {preview.draft.score}/100 · Estimated floor B{preview.draft.floor} ·{" "}
                  {preview.draft.lands} land options
                </b>
                <p>{preview.draft.roles.map(([k, n]) => k + " " + n).join(" · ")}</p>
                {!!preview.draft.gamePlan?.length && (
                  <section className="space-y-2">
                    <h3 className="professor-mtg-label">Why these cards made the cut</h3>
                    {preview.draft.gamePlan.map((g) => (
                      <div className="rounded-lg border border-white/20 p-3" key={g.label}>
                        <strong>
                          {g.label} · {g.count} in the 99
                        </strong>
                        <p>{g.why}</p>
                        {g.seen !== null && (
                          <p className="text-sm">
                            {g.seen}% chance to see at least one in the first ten cards before mulligans.
                          </p>
                        )}
                        {g.count < g.goal && (
                          <p className="text-amber-300">
                            Below the planning target of {g.goal}. Test this package before committing.
                          </p>
                        )}
                        {g.examples.length > 0 && (
                          <p className="mt-1 font-medium">{g.examples.join(" · ")}</p>
                        )}
                      </div>
                    ))}
                  </section>
                )}
                <h3 className="professor-mtg-label">How to play the first turns</h3>
                {preview.draft.opening.length > 0 && (
                  <p>
                    Look for early mana from {preview.draft.opening.join(" or ")}. Check that you have the
                    right colors to cast it.
                  </p>
                )}
                {preview.draft.protect.length > 0 && (
                  <p>
                    Before committing a key permanent, check whether {preview.draft.protect.join(" or ")} can
                    cover the removal you expect.
                  </p>
                )}
                {preview.draft.support.map((c) => (
                  <div className="rounded-lg border border-white/20 p-3" key={c.name}>
                    <b>
                      {c.name} · {c.count} potential partners
                    </b>
                    <p>
                      {c.partners.join(" · ") ||
                        "No clear partner yet. Check this card manually before saving."}
                    </p>
                  </div>
                ))}
                {preview.draft.examples.map((l) => (
                  <p key={l.from + l.to}>
                    <strong>
                      {l.from} → {l.to}
                    </strong>
                    <br />
                    {l.reason}
                  </p>
                ))}
                <p>
                  Check table expectations and prices before buying.{" "}
                  {preview.draft.comboChecked ? "" : "Combo index unavailable."}
                </p>
                <details>
                  <summary className="cursor-pointer">Inspect the 99</summary>
                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap">
                    {preview.draft.list.join("\n")}
                  </pre>
                </details>
                <button className={btn} onClick={() => run("save")}>
                  Save and tune with the Professor
                </button>
              </div>
            )}
          </>
        )}
      </fieldset>
      <p role="status" className="mt-2 text-sm">
        {busy ? "Checking the catalog and your deck…" : error}
      </p>
    </details>
  );
}
