"use client";
import { OracleExplain } from "../OracleExplain";
import { RelationshipTour } from "./RelationshipTour";
import { landSupply, accessReport } from "@/lib/semantic-visualization/access";
import { profile, type Signal } from "@/lib/semantic-visualization/compositions";

import { jobsOf, jobs } from "@/lib/professor-deck-editor/workshop";
import { useMemo, useState } from "react";
import type { Piece, Plan, Evidence } from "@/lib/professor-deck-editor/workshop";
import type { DeckLink } from "@/lib/semantic-visualization/deck-links";
import type { Story } from "@/lib/semantic-visualization/compositions";
import { routeAccess } from "@/lib/semantic-visualization/route-access";
import { DeckSky } from "./DeckSky";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import "./sky.css";

export function WorkshopNetwork({
  slug,
  cards,
  proposals, review, archive, compareCut,
  links,
  chosen,
  select,
  routes,
  route,
  activate,
  protect,
  locked,
  explore,
  stageIndex,
  setStage,
}: {
  slug: string;
  cards: Piece[];
  archive?:Evidence["archive"]; compareCut?:(name:string)=>void;
  proposals?: Plan[]; review?:(p:Plan)=>void;
  links: DeckLink[];
  chosen: Piece;
  select: (s: string) => void;
  routes: Story[];
  route: number;
  activate: (n: number) => void;
  protect: (names: string[]) => void;
  locked: string[];
  explore?: () => void;
  stageIndex: number;
  setStage: (n: number) => void;
}) {
  const [bookmark, remember] = useState({ route: 0, step: 0 });
  const [history, back] = useState<string[]>([]);
  const [signal, compare] = useState<Signal | null>(null);
  const stats = useMemo(
    () =>
      accessReport(
        cards,
        cards.reduce((n, c) => n + (c.isCommander ? 0 : c.quantity), 0),
      ),
    [cards],
  );
  const extra =
    cards.reduce((n, c) => n + (c.isCommander ? 0 : c.quantity), 0) === 99
      ? landSupply(
          cards.find((c) => c.isCommander)?.oracleText ?? "",
          cards.filter((c) => c.land || c.flexLand).reduce((n, c) => n + c.quantity, 0),
        )
      : undefined;
  const lens = stats.find((x) => x.signal === signal);
  const highlights = useMemo(
    () =>
      lens
        ? new Map(
            cards.map((c) => {
              const p = profile(c);
              return [
                c.name,
                Number(p.makes.has(lens.signal)) + 2 * Number(p.uses.has(lens.signal)),
              ] as const;
            }),
          )
        : undefined,
    [lens, cards],
  );
  const story = routes[route];
  const [menu, setMenu] = useState<"wins" | "other" | null>(null);
  const wins = routes.flatMap((s, index) => s.source === "Win line" ? [index] : []);
  const other = routes.flatMap((s, index) => s.source !== "Win line" ? [index] : []);
  const isWin = wins.includes(route);
  const [seen, setSeen] = useState(13);
  const odds = useMemo(() => {
    const options = routes.filter(s => s.source === "Win line");
    const current = routes[route];
    if (!current || current.source !== "Win line") return null;
    const any = routeAccess(cards, options, seen);
    const exact = routeAccess(cards, [current], seen);
    if (any === null || exact === null) return null;
    return { any, exact, options };
  }, [cards, routes, route, seen]);
  const group = isWin ? wins : other;
  const position = group.indexOf(route);
  const names = story?.names ?? [];
  const i = names[stageIndex] ? stageIndex : 0;
  const focus = names[i] ?? chosen.name;
  const [role, filter] = useState("All cards"),
    [curve, cost] = useState("Any cost"),
    [pauseId, pauseTour] = useState(0);
  const visible = useMemo(
    () =>
      cards.filter((c) => {
        if (c.name === focus || story?.names.includes(c.name)) return true;
        const rolePass =
          role === "All cards" ||
          (role === "Linked to focus" &&
            links.some(
              (l) => (l.from === focus && l.to === c.name) || (l.to === focus && l.from === c.name),
            )) ||
          (role === "Event only" && !!highlights?.get(c.name)) ||
          (role === "Lands" && c.land) ||
          jobsOf(c).some((j) => j === role);
        return (
          rolePass &&
          (curve === "Any cost" ||
            (!c.land &&
              c.mv != null &&
              (curve === "0–2" ? c.mv <= 2 : curve === "3–4" ? c.mv >= 3 && c.mv <= 4 : c.mv >= 5)))
        );
      }),
    [role, curve, cards, story, focus, links, highlights],
  );
  const restore = () => {
    const s = routes[bookmark.route];
    if (!s) return choose(0);
    activate(bookmark.route);
    setStage(bookmark.step);
    select(s.names[bookmark.step] ?? s.names[0]);
  };
  const pinned = cards.find((c) => c.name === focus) ?? chosen;
  const related = useMemo(() => links.filter((l) => l.from === focus || l.to === focus), [links, focus]);
  const fork = story?.title.startsWith("Two uses for ");
  const keep = names.filter((n) => cards.some((c) => c.name === n && !c.isCommander) && !locked.includes(n));
  function jump(n: number) {
    pauseTour(v=>v+1);
    setStage(n);
    select(names[n]);
  }
  function choose(n: number) {
    pauseTour(v=>v+1);
    setMenu(null);
    activate(n);
    setStage(0);
    select(routes[n]?.names[0] ?? focus);
  }
  function pin(n: string) {
    setMenu(null);
    pauseTour(v=>v+1);
    const index = names.indexOf(n);
    if (index >= 0) return jump(index);
    if (story) remember({ route, step: i });
    back((h) => [...h.slice(-14), focus]);
    activate(-1);
    select(n);
  }
  return (
    <section className="sky-panel" data-winning={isWin}>
      {wins.length > 0 && (
        <nav className="sky-choose" aria-label="Choose a play">
          {(["wins", "other"] as const).map((kind) => {
            const options = kind === "wins" ? wins : other;
            if (!options.length) return null;
            return (
              <button type="button" key={kind} data-active={options.includes(route)}
                aria-expanded={menu === kind}
                onClick={() => {
                  pauseTour(v=>v+1);
                  if (options.length === 1) choose(options[0]);
                  else setMenu(menu === kind ? null : kind);
                }}>
                {kind === "wins" ? "Win lines" : "Other plays"} · {options.length}
                {options.length > 1 && <span aria-hidden="true">{menu === kind ? " ▴" : " ▾"}</span>}
              </button>
            );
          })}
          {menu && (
            <div className="sky-options">
              {(menu === "wins" ? wins : other).map((index) => {
                const option = routes[index];
                return (
                  <button type="button" key={index} aria-pressed={index === route} onClick={() => choose(index)}>
                    <b>{option.title}</b>
                    <span>{option.names.map((n) => n.split(" // ")[0]).join(" → ")}</span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>
      )}
      <div className="sky-title">
        <div>
          <small>
            {story ? story.source + "  /  " + (position + 1) + " of " + group.length : "Explore your deck"}
          </small>
          <h3>{story?.title.replace(/(\d)-(\w)/g, "$1‑$2") ?? focus}</h3>
        </div>
        <div className="sky-pager">
          {story && group.length > 1 && (
            <>
              <button
                aria-label={isWin ? "Previous win line" : "Previous discovery"}
                onClick={() => choose(group[(position + group.length - 1) % group.length])}
              >
                ‹
              </button>
              <button aria-label={isWin ? "Next win line" : "Next discovery"} onClick={() => choose(group[(position + 1) % group.length])}>
                ›
              </button>
            </>
          )}
        </div>
      </div>

      <div className="sky-controls">
        <select value={role} onChange={(e) => filter(e.target.value)} aria-label="Card role">
          {["All cards", "Linked to focus", ...(lens ? ["Event only"] : []), ...jobs, "Lands"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select value={curve} onChange={(e) => cost(e.target.value)} aria-label="Mana value">
          {["Any cost", "0–2", "3–4", "5+"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <span>
          {visible.length} / {cards.length} unique names · focus kept
        </span>
      </div>
      <RelationshipTour slug={slug} compareCut={compareCut} flexible={cards.filter(c=>!c.land&&!c.isCommander&&c.quantity===1&&!locked.includes(c.name)&&!routes.some(r=>r.source==="Win line"&&r.names.includes(c.name))).map(c=>c.name).sort()} archive={archive} proposals={proposals} review={review} key={story?.title ?? focus} cards={visible} links={links} story={story} routes={routes} focus={focus} choose={choose} pin={pin} pauseId={pauseId} stage={setStage}>
      <DeckSky
        stories={routes}
        highlights={highlights}
        cards={visible}
        links={links}
        names={names}
        focus={focus}
        onPin={pin}
        fork={fork}
      />
      </RelationshipTour>
      {story ? (
        <>
          <div
            className="sky-rail"
            data-count={names.length}
          >
            {names.map((n, k) => (
              <button type="button" aria-pressed={i === k} data-done={k < i} key={n + k} onClick={() => jump(k)}>
                <span>{k + 1}</span>
                <b>{n.split(" // ")[0]}</b>
              </button>
            ))}
          </div>
          <article className="sky-step" aria-live="polite" aria-atomic="true">
            <div className="sky-card" key={focus}>
              <span>
                {focus
                  .split(/[ ,]+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join("")}
                <small>{pinned.manaCost}</small>
              </span>
              <img
                alt=""
                key={focus}
                src={scryfallNamedImageUrl(focus)}
                onError={(e) => {
                  e.currentTarget.hidden = true;
                }}
              />
              <OracleExplain slug={slug} name={pinned.name} oracleId={pinned.oracleId} image />
            </div>
            <div>
              <small>
                {fork ? "Connection" : "Step"} {i + 1} / {names.length} · {pinned.manaCost || pinned.typeLine}
              </small>
              <strong>{focus}</strong>
              <p className="sky-instruction" key={focus + i}>{story.steps[i]}</p>
              {i > 0 && <button className="pw-chip" onClick={() => jump(i - 1)}>← Back</button>}
              <button className="pw-chip" onClick={() => jump((i + 1) % names.length)}>
                {i === names.length - 1 ? "Replay ↺" : "Next step →"}
              </button>
              <details key={focus}>
                <summary onClick={() => pauseTour(v=>v+1)}>Read card text</summary>
                <OracleExplain slug={slug} name={pinned.name} oracleId={pinned.oracleId} text={pinned.oracleText || pinned.typeLine} />
              </details>
            </div>
          </article>
          <p className="sky-condition">{isWin && <b>What to check · </b>}{story.caveat}</p>
          {odds && <div className="sky-odds">
            <div>
              <small>Named cards in your first {seen} draws, including the opening hand</small>
              <p><b>{(odds.exact*100).toPrecision(3)}%</b> this route · <b>{(odds.any*100).toPrecision(3)}%</b> at least one route</p>
              <input aria-label="Cards seen including opening hand" type="range" min="7" max={Math.min(35,cards.reduce((n,c)=>n+(c.isCommander?0:c.quantity),0))} value={seen} onChange={e=>{pauseTour(v=>v+1);setSeen(Number(e.target.value))}} />
              <small>Random draws with commanders available. Overlap counted once. Excludes tutors, mulligans, costs and board conditions. These are access odds only.</small>
            </div>
            <div>
              <small>If {focus} is unavailable</small>
              {odds.options.every(s=>s.names.includes(focus)) ?
                <p>Every mapped finish needs this card. Protect it or build another route.</p> :
                odds.options.filter(s=>!s.names.includes(focus)).map(s=><button className="pw-chip" key={s.title} onClick={()=>choose(routes.indexOf(s))}>Pivot to {s.title} →</button>)}
            </div>
          </div>}
          <div className="sky-actions">
            <button className="pw-chip" disabled={!keep.length} onClick={() => protect(keep)}>
              {keep.length ? "Keep these cards" : "Cards protected ✓"}
            </button>
            {explore ? (
              <button className="pw-chip" onClick={explore}>
                Explore connections ↗
              </button>
            ) : (
              <button
                className="pw-chip"
                onClick={() => {
                  remember({ route, step: i });
                  choose(-1);
                }}
              >
                Trace this card
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="sky-actions">
          <b>{focus}</b> <span>{related.length} inferred links</span>
          {related[0] && (
            <p>
              {related[0].from} → {related[0].to} · {related[0].reason}
            </p>
          )}
          {history.length > 0 && (
            <button
              className="pw-chip"
              onClick={() => {
                select(history.at(-1)!);
                back((h) => h.slice(0, -1));
              }}
            >
              ← Previous card
            </button>
          )}
          {routes.length > 0 && (
            <button className="pw-chip" onClick={restore}>
              Return to play {bookmark.route + 1} · Step {bookmark.step + 1}
            </button>
          )}
        </div>
      )}
      {extra && (
        <div className="sky-setup">
          <b>Can you use every land play?</b> With {extra.lands} land options, your first ten cards contain at
          least {extra.need} lands {extra.ten}% of the time. Two more land slots would raise that to{" "}
          {extra.plusTwo}%. Before mulligans or extra draws. Check for ways to play lands from the library or
          graveyard.
        </div>
      )}
      {!!stats.length && (
        <details
          className="sky-jump"
          onToggle={(e) => {
            compare(e.currentTarget.open ? stats[0].signal : null);
            if (!e.currentTarget.open && role === "Event only") filter("All cards");
          }}
        >
          <summary>Where can the plan stall? · Test the odds</summary>
          {lens && (
            <div className="sky-lens">
              <div className="sky-walk">
                <select
                  aria-label="Explore an event"
                  value={lens.signal}
                  onChange={(e) => compare(e.target.value as Signal)}
                >
                  {stats.map((x) => (
                    <option key={x.signal} value={x.signal}>
                      {x.signal === "attack" ? "Extra combat → attack" : x.signal}
                    </option>
                  ))}
                </select>
              </div>
              <p>
                <b>{lens.ten}%</b> by card ten{" "}
                {lens.thirteen != null && (
                  <>
                    → <b>{lens.thirteen}%</b> by card thirteen
                  </>
                )}
              </p>
              <meter min={0} max={100} value={lens.ten} aria-label="Two different cards by card ten" />
              <p>
                <span style={{ color: "#6ee7d5" }}>
                  {lens.producers} {lens.producers === 1 ? "source" : "sources"}
                </span>{" "}
                ·{" "}
                <span style={{ color: "#ddaaff" }}>
                  {lens.payoffs} {lens.payoffs === 1 ? "payoff" : "payoffs"}
                </span>{" "}
                · {lens.overlap} in both groups in the library.{" "}
                {lens.commander && "Commander available as " + lens.commander + "."}
              </p>
              {lens.add && (
                <p>
                  Replacing one unrelated card with one more {lens.add} adds{" "}
                  <b>{lens.gain} percentage points</b> by card ten.
                </p>
              )}
              <div className="pw-row">
                {[...new Set([...lens.from, ...lens.to])].map((n) => (
                  <button key={n} className="pw-chip" onClick={() => pin(n)}>
                    {n}
                  </button>
                ))}
              </div>
              <small>
                Two distinct cards, before mulligans. Inferred roles only. Check mana, timing and targets.
                Gold marks your active play.
              </small>
            </div>
          )}
        </details>
      )}
      <details className="sky-jump">
        <summary>Browse {routes.length} plays or focus a card</summary>
        <div className="sky-walk">
          {!!routes.length && (
            <select aria-label="Choose a discovery" value="" onChange={(e) => choose(+e.target.value)}>
              <option disabled value="">
                Choose a play
              </option>
              <option value={-1}>Explore individual cards</option>
              {routes.map((s, k) => (
                <option key={k} value={k}>
                  {k + 1}. {s.source} · {s.title}
                </option>
              ))}
            </select>
          )}
          <select aria-label="Focus card" value="" onChange={(e) => pin(e.target.value)}>
            <option value="" disabled>
              Focus a card
            </option>
            {[...cards]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((c) => (
                <option key={c.key}>{c.name}</option>
              ))}
          </select>
        </div>
      </details>
    </section>
  );
}
