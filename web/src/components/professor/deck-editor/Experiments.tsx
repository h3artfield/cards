"use client";
import { useMemo, useEffect, useState, type ReactNode } from "react";
import { lanes } from "@/lib/professor-deck-editor/matchup";
import {
  decision,
  candidates,
  runExperiments,
  primaryMetric,
  fingerprint,
  sampleSize,
  type Lane,
} from "@/lib/professor-deck-editor/experiments";
import {
  jobs,
  type Evidence,
  type Goal,
  type Plan,
  type Target,
  type Piece,
} from "@/lib/professor-deck-editor/workshop";
import { budgetBasket } from "@/lib/professor-deck-editor/deck-priorities";
import { quoteTrials } from "./DeckBridge";
import type { CollectionCard } from "@/lib/types";
import type { CartLine } from "@/lib/store-inventory/cart";
import type { ProfessorDeckInventoryEntryV43 as Stock } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import { deckBridge, planCart, type BridgeRow } from "@/lib/professor-deck-editor/deck-bridge";
import { TableChoices } from "./TrainingTable";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { GameRecord } from "@/lib/professor-deck-editor/workshop";
import "./experiments.css";
const goals: Goal[] = ["Balance", "Connections", "Bracket", ...jobs];
type Profile = { goal: Goal; budget: string; lane: Lane; locked: string[] };
function readPref(key: string): Profile | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      saved &&
      goals.includes(saved.goal) &&
      lanes.includes(saved.lane) &&
      typeof saved.budget === "string" &&
      Array.isArray(saved.locked) &&
      saved.locked.every((n: unknown) => typeof n === "string")
    )
      return saved;
  } catch {}
}
export function useStyle(scope: string, apply: (p: Profile) => void) {
  const [budget, setBudget] = useState("25");
  const [lane, setLane] = useState<Lane>("Sweepers");
  const [status, note] = useState("");
  const key = "professor:playstyle:1:" + scope;
  useEffect(() => {
    const saved = readPref(key);
    if (saved) {
      const id = requestAnimationFrame(() => {
        setBudget(saved.budget);
        setLane(saved.lane);
        apply(saved);
        note("Saved preferences loaded");
      });
      return () => cancelAnimationFrame(id);
    }
    // Restore only when changing decks. Edits after loading are intentionally local until saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  function remember(goal: Goal, locked: string[]) {
    try {
      localStorage.setItem(key, JSON.stringify({ lane, goal, budget, locked }));
      note("Saved on this device for this deck");
    } catch {
      note("Device storage unavailable");
    }
  }
  function forget() {
    try {
      localStorage.removeItem(key);
      note("Saved preferences cleared");
    } catch {
      note("Storage unavailable");
    }
  }
  return { lane, setLane, budget, setBudget, remember, forget, status };
}
const money = (v: number) => "$" + v.toFixed(2);
const pct = (n: number) => ((100 * n) / sampleSize).toFixed(1) + "%";
type Result = ReturnType<typeof runExperiments>[number];
function Face({ card, images }: { card: Piece; images?: Record<string, string> }) {
  return (
    <span className="ex-face">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={card.key}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        src={images?.[card.name] || scryfallNamedImageUrl(card.name)}
        onError={(e) => {
          e.currentTarget.hidden = true;
        }}
      />
    </span>
  );
}
function GameEvidence({ data, result }: { data: Evidence; result: Result }) {
  const [record, show] = useState<GameRecord>();
  useEffect(() => {
    const pool = (data.replays ?? []).filter(
      (e) => e.add === result.plan.add.name && e.out === result.plan.out?.name,
    );
    if (!pool.length || !globalThis.crypto?.subtle) return;
    let active = true;
    Promise.all([fingerprint(data.cards), fingerprint(result.cards)])
      .then(([before, after]) => {
        if (active) show(pool.find((e) => e.before === before && e.after === after));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [data, result]);
  if (!record)
    return <p className="ex-note">No matched multiplayer replay on file for this exact swap and list.</p>;
  return <GameNote record={record} />;
}
function GameNote({ record }: { record: GameRecord }) {
  const format = (row: typeof record.base) =>
    row.wins +
    (row.wins === 1 ? " win in " : " wins in ") +
    row.valid +
    (row.valid === 1 ? " valid game" : " valid games");
  return (
    <div className="ex-games">
      <small>
        Forge · {record.out} → {record.add}
      </small>
      <p>
        Against {record.opponents.join(" · ")}. Original had {format(record.base)}. Revised had{" "}
        {format(record.variant)}. Excluded pairs · {record.variant.excluded}.
      </p>
      <p>{record.note}</p>
    </div>
  );
}
type Props = {
  blockedReason?:string;
  checkpoint?:(turn:number)=>void;
  initialTurn?:number;
  budgetRequest: boolean;
  data: Evidence;
  goal: Goal;
  plans: Plan[];
  target: Target;
  locked: string[];
  lock: (names: string[]) => void;
  setGoal: (g: Goal) => void;
  style: ReturnType<typeof useStyle>;
  rows: BridgeRow[];
  storeReady: boolean;
  review: (plan: Plan) => void;
  slug: string;
  lines: CartLine[];
  records?: CollectionCard[] | null;
  shop: (names: string[], limit: number, extra?: BridgeRow[]) => void;
  images?: Record<string, string>;
  allowed: boolean;
  rematch: (p: Plan[]) => ReactNode;
  focus: string;
};
export function Experiments({
  blockedReason,
  checkpoint,
  initialTurn,
  budgetRequest,
  data,
  goal,
  plans,
  target,
  locked,
  lock,
  setGoal,
  style,
  rows,
  storeReady,
  review,
  slug,
  lines,
  records,
  shop,
  images,
  allowed,
  rematch,
  focus,
}: Props) {
  const [selected, choose] = useState("");
  const [turn, move] = useState(initialTurn??4);
  const [offset, more] = useState(0);
  const [forced, force] = useState(false);
  const [filter, restrict] = useState(budgetRequest);
  const eligible = useMemo(() => candidates(plans, locked, 24), [plans, locked]);
  const adds = useMemo(() => eligible.map((p) => p.add), [eligible]);
  const price = Number(style.budget);
  const valid =
    style.budget.trim() !== "" &&
    Number.isFinite(price) &&
    price >= 0 &&
    price <= 9999 &&
    /^\d+(\.\d{1,2})?$/.test(style.budget);
  const basket = useMemo(() => budgetBasket(rows, valid ? price : 0, goal), [rows, price, valid, goal]);
  const [quotes, setQuotes] = useState<{ key: string; stock: Record<string, Stock> | null }>();
  const quoteKey = JSON.stringify([slug, adds.map((c) => [c.name, c.oracleId])]);
  useEffect(() => {
    if (!allowed || !adds.length || !records) return;
    let active = true;
    const timer = setTimeout(() => {
      void quoteTrials(slug, adds)
        .then((stock) => {
          if (active) setQuotes({ key: quoteKey, stock });
        })
        .catch(() => {
          if (active) setQuotes({ key: quoteKey, stock: null });
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [allowed, slug, adds, quoteKey, records]);
  const stock = quotes?.key === quoteKey ? quotes.stock : undefined;
  const trialRows = useMemo(
    () => deckBridge(adds, records ?? [], stock ?? {}, {}, {}, lines),
    [adds, records, stock, lines],
  );
  const options = useMemo(
    () =>
      filter
        ? eligible.filter((p, i) => {
            const row = trialRows[i];
            if (!records || !row || !valid) return false;
            if (row.owned) return true;
            const offer = planCart([row], true);
            return offer.covered > 0 || (offer.count > 0 && offer.price <= price);
          })
        : eligible,
    [filter, eligible, trialRows, valid, price, records],
  );
  const start = offset < options.length ? offset : 0;
  const batch = useMemo(() => options.slice(start, start + 3), [options, start]);
  const results = useMemo(
    () => (allowed && batch.length ? runExperiments(data, batch, target, style.lane, turn, forced) : []),
    [allowed, batch, data, target, style.lane, turn, forced],
  );
  const result = results.find((r) => r.plan.add.key === selected) ?? results[0];
  function quote(name: string) {
    const row = trialRows.find((r) => r.card.name === name);
    if (!row || !records) return { label: "Binder unavailable" };
    if (row.owned) return { label: "In your binder · $0" };
    if (!stock) return { label: stock === null ? "Stock unavailable" : "Checking stock…" };
    const offer = planCart([row], true);
    if (offer.covered) return { label: "In your cart" };
    if (!offer.count) return { label: "No copy at this shop" };
    if (!valid || offer.price > price)
      return { label: money(offer.price) + (valid ? " · over budget" : " · enter budget") };
    return { label: money(offer.price) + " · within budget", row };
  }
  const pickOffer = result ? quote(result.plan.add.name) : undefined;
  const [pick, setPick] = useState("");
  return (
    <section className="ex" aria-label="Deck experiments">
      <header>
        <small>Professor’s workbench · Bracket {target}</small>
        <h2>Deck experiments</h2>
        <p>
          {focus ? "Keeping the cut fixed at " + focus + ". " : ""}Compare one change at a time against your
          current list. Each version sees the same shuffled slots.
        </p>
      </header>
      <div className="ex-settings">
        <label>
          Improve
          <select
            value={goal}
            onChange={(e) => {
              more(0);
              setGoal(e.target.value as Goal);
            }}
          >
            {goals.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label>
          Prepare for
          <select value={style.lane} onChange={(e) => style.setLane(e.target.value as Lane)}>
            {lanes.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          Checkpoint
          <select value={turn} onChange={(e) => {move(+e.target.value);checkpoint?.(+e.target.value)}}>
            {[3, 4, 5, 6].map((t) => (
              <option key={t} value={t}>
                Turn {t}
              </option>
            ))}
          </select>
        </label>
        <label>
          Budget · USD
          <input value={style.budget} inputMode="decimal" onChange={(e) => style.setBudget(e.target.value)} />
        </label>
      </div>
      <details className="ex-prefs">
        <summary>
          My playstyle · {locked.length} protected · {style.status || "Remember my choices"}
        </summary>
        <p>
          Save the goal, matchup, budget and protected cards on this device. Protected cards stay out of
          recommended cuts.
        </p>
        <div className="ex-row">
          <select value={pick} aria-label="Protect a card" onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose a card to keep</option>
            {data.cards
              .filter((c) => !c.isCommander && !locked.includes(c.name))
              .map((c) => (
                <option key={c.key}>{c.name}</option>
              ))}
          </select>
          <button
            type="button"
            disabled={!pick}
            onClick={() => {
              more(0);
              lock([...new Set([...locked, pick])]);
              setPick("");
            }}
          >
            Protect
          </button>
          {locked.map((n) => (
            <button
              type="button"
              key={n}
              onClick={() => {
                lock(locked.filter((x) => x !== n));
                more(0);
              }}
            >
              {n} ×
            </button>
          ))}
        </div>
        <div className="ex-row">
          <button type="button" disabled={!valid} onClick={() => style.remember(goal, locked)}>
            Remember for this deck
          </button>
          <button type="button" onClick={style.forget}>
            Forget saved settings
          </button>
        </div>
      </details>
      {allowed && !!eligible.length && (
        <label className="ex-filter">
          <input
            type="checkbox"
            checked={filter}
            onChange={(e) => {
              restrict(e.target.checked);
              more(0);
              choose("");
            }}
          />
          Within budget · binder, cart or shop{" "}
          {filter && "(" + options.length + " of " + eligible.length + ")"}
        </label>
      )}
      {allowed && !!eligible.length && (
        <label className="ex-filter">
          <input type="checkbox" checked={forced} onChange={(e) => force(e.target.checked)} />
          Start every hand with the changed card
        </label>
      )}
      {forced && (
        <p className="ex-risk">
          Stress test · Each swap uses six random cards plus the original or replacement. Percentages only
          describe these forced hands.
        </p>
      )}
      {result ? (
        <>
          <div className="ex-grid">
            {results.map((r, i) => {
              const m = primaryMetric(goal, r.metrics);
              return (
                <button
                  key={r.plan.add.key}
                  type="button"
                  aria-pressed={r === result}
                  onClick={() => choose(r.plan.add.key)}
                >
                  <small>
                    Trial {String.fromCharCode(65 + i)} · {r.warning ? "Check tradeoff" : "Single swap"}
                  </small>
                  <span className="ex-pair">
                    <Face card={r.plan.out!} images={images} />
                    <i>→</i>
                    <Face card={r.plan.add} images={images} />
                  </span>
                  <span className="ex-out">− {r.plan.out!.name}</span>
                  <b>+ {r.plan.add.name}</b>
                  <span className="ex-quote">{quote(r.plan.add.name).label}</span>
                  <span className="ex-result">
                    {m.plus + m.minus === 0 ? "No measured change" : m.label}
                    <strong>
                      {pct(m.before)} → {pct(m.after)}
                    </strong>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="ex-row">
            <small>{sampleSize.toLocaleString("en-US")} matched draws per version</small>
            {options.length > 3 && (
              <button
                type="button"
                onClick={() => {
                  choose("");
                  more(start + 3 < options.length ? start + 3 : 0);
                }}
              >
                {start + 3 < options.length ? "Next alternatives →" : "First three ↺"}
              </button>
            )}
          </div>
          <div className="ex-study">
            <div>
              <h3>By turn {turn}</h3>
              <p>
                {forced
                  ? "The changed slot was guaranteed."
                  : "The changed slot appeared in " +
                    result.seen +
                    " of " +
                    sampleSize +
                    " deals. Percentages use all deals."}{" "}
                These checks cover mana for the printed spell. Role checks include recognized level and
                activation payments. Verify targets and triggers separately.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Check</th>
                    <th>Original</th>
                    <th>Trial</th>
                    <th>Net hands</th>
                  </tr>
                </thead>
                <tbody>
                  {result.metrics.map((m) => (
                    <tr key={m.label}>
                      <th>{m.label==="Draw"?"Draw access":m.label}</th>
                      <td>{pct(m.before)}</td>
                      <td>{pct(m.after)}</td>
                      <td data-dir={Math.sign(m.plus - m.minus)}>
                        {m.plus > m.minus ? "+" : ""}
                        {m.plus - m.minus}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <details>
                <summary>What do these numbers measure?</summary>
                <p>
                  Opening seven plus one card per turn. No mulligans or spells resolved. Spell rows check
                  printed cost against direct land sources, one mana per land, ignoring tap timing and
                  restrictions. Modal lands count as lands. Fetches, ramp and alternate costs are not modeled.
                  Role checks test the first matching ability and can miss extra costs. Matchup rows only test
                  the base spell. A commander row appears when the printed cost fits the turn limit. Net hands
                  counts gains minus losses. Advice flags changes of at least 0.5 percentage points beyond an
                  approximate paired 95% simulation margin. Multiple checks can produce chance findings.
                </p>
              </details>
            </div>
            <div>
              <small>What changes</small>
              <h3>{result.plan.add.name}</h3>
              {result.warning && (
                <p className="ex-risk">
                  {result.warning}
                  {result.warning.endsWith(".") ? "" : "."} {result.losses[0]?.question}
                </p>
              )}
              <p>
                <strong>{decision(result, goal)}</strong>
              </p>
              <p>{result.plan.reason.split("Giving up")[0].trim()}</p>
              {result.gated.map((s) => (
                <p key={s} className="ex-risk">
                  {s}. Check whether the target or trigger is available.
                </p>
              ))}
              <p>
                <b>{result.gained.length} new partners</b> {result.gained.slice(0, 3).join(", ")}
              </p>
              <p>
                <b>{result.lost.length} lost partners</b> {result.lost.slice(0, 3).join(", ")}
              </p>
              <p>
                {style.lane} · {result.tip}
              </p>
              <button type="button" className="ex-primary" onClick={() => review(result.plan)}>
                Review this swap →
              </button>
              {pickOffer?.row && (
                <button
                  className="ex-purchase"
                  type="button"
                  onClick={() => shop([result.plan.add.name], price, [pickOffer.row!])}
                >
                  Preview purchase · {pickOffer.label.split(" · ")[0]}
                </button>
              )}
            </div>
          </div>
          {result.examples.length > 0 && (
            <details className="ex-draws">
              <summary>See hands where the result changed</summary>
              {result.examples.map((e) => (
                <article key={e.seed}>
                  <small>Deal {e.seed - 16}</small>
                  <p>
                    {e.names
                      .map((n) =>
                        n === result.plan.out?.name ? "[" + n + " → " + result.plan.add.name + "]" : n,
                      )
                      .join(" · ")}
                  </p>
                  <b>
                    {e.gained
                      .map((s) => "+ " + s)
                      .concat(e.lost.map((s) => "− " + s))
                      .join(" · ")}
                  </b>
                </article>
              ))}
            </details>
          )}
          <GameEvidence
            key={data.revision + result.plan.add.key + result.plan.out!.key}
            data={data}
            result={result}
          />
          <TableChoices cards={data.cards} cut={result.plan.out!.name} add={result.plan.add.name} />
          {rematch([result.plan])}
        </>
      ) : (
        <p role="status">
          {blockedReason || (allowed && filter
            ? stock === undefined && records && eligible.length
              ? "Checking shop inventory…"
              : "No confirmed upgrades fit. Check your limit or clear the filter."
            : allowed
              ? "No eligible one-card change for this focus. Try another goal or release a pin."
              : "Experiments need a current, complete and legal deck without active ban alerts.")}
          {offset > 0 && <button onClick={() => more(0)}>Start over</button>}
        </p>
      )}
      {!!data.replays?.length && (
        <details className="ex-draws">
          <summary>All multiplayer trials on this list · {data.replays.length}</summary>
          <p>
            Includes earlier proposals. Opponents and seats were held fixed. Draws and decisions can diverge.
            A single win cannot establish an upgrade.
          </p>
          {data.replays.map((r, i) => (
            <GameNote record={r} key={i} />
          ))}
        </details>
      )}
      <section className="ex-buy">
        <small>Shop · complete the current list</small>
        <h3>{valid ? money(basket.price) + " of " + money(price) : "Enter a budget from $0 to $9,999"}</h3>
        <p>
          Excludes binder and cart copies. Groups the available copies of each name. The plan favors
          commanders, your chosen role and links to cards you have. Prices exclude tax and shipping.
        </p>
        {!storeReady ? (
          <p>Waiting for binder and shop data.</p>
        ) : basket.items.length ? (
          <>
            <ul>
              {basket.items.map((i) => (
                <li key={i.name}>
                  <b>
                    {i.offer.count} × {i.name}
                  </b>
                  <span>{i.why}</span>
                  <strong>{money(i.offer.price)}</strong>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() =>
                shop(
                  basket.items.map((i) => i.name),
                  price,
                )
              }
            >
              Review {basket.items.length} picks in cart preview
            </button>
          </>
        ) : (
          <p>
            {basket.available
              ? "No complete group fits the budget."
              : "No eligible missing copies found at this shop."}
          </p>
        )}
      </section>
    </section>
  );
}
