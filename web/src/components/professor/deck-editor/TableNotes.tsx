"use client";
import { useEffect, useState } from "react";
import { listKey } from "@/lib/professor-deck-editor/matched-hands";
import type { Goal, Piece } from "@/lib/professor-deck-editor/workshop";
type Game = { version: string; won: boolean; turn: number; players: number; lesson: string; at: string };
const lessons = [
  [
    "The deck did its job",
    "Balance",
    "Try the same list again. One game is a weak reason to change a working plan.",
  ],
  [
    "I missed early land drops",
    "Ramp",
    "Compare land options and tapped sources first. A mana rock still needs mana to cast.",
  ],
  [
    "I ran out of cards",
    "Draw",
    "Look for a repeatable draw engine that works before your commander resolves.",
  ],
  [
    "I could not stop a threat",
    "Answers",
    "Compare what the answers can target. A creature removal spell may leave the problem untouched.",
  ],
  [
    "My commander kept dying",
    "Protection",
    "Try holding up protection on the same turn you cast your commander.",
  ],
  [
    "I could not rebuild",
    "Recovery",
    "Keep a way to recover after a sweep. Check that the card you bring back is an eligible target.",
  ],
  [
    "My pieces never came together",
    "Connections",
    "Try a card that works with more than one part of the deck. Test it without your commander.",
  ],
] as const;
export function TableNotes({
  cards,
  scope,
  tune,
  recap,
}: {
  cards: Piece[];
  scope: string;
  tune: (g: Goal) => void;
  recap: (s: string) => void;
}) {
  const [games, show] = useState<Game[]>([]),
    [loaded, ready] = useState(false),
    [issue, warning] = useState("");
  const [players, seats] = useState(4),
    [turn, end] = useState(8),
    [won, win] = useState(false),
    [choice, pick] = useState(0);
  const version = listKey(cards);
  const store = "professor:notes:v1:" + scope;
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(store) ?? "[]");
      if (Array.isArray(saved))
        show(
          saved
            .filter(
              (g) =>
                g &&
                typeof g.version === "string" &&
                typeof g.won === "boolean" &&
                Number.isInteger(g.turn) &&
                Number.isInteger(g.players) &&
                lessons.some((l) => l[0] === g.lesson),
            )
            .slice(0, 150),
        );
    } catch {
      warning("Storage unavailable. Notes stay in this tab.");
    }
    ready(true);
  }, [store]);
  const cohort = games.filter((g) => g.players === players);
  const previous = cohort.find((g) => g.version !== version)?.version;
  const current = cohort.filter((g) => g.version === version);
  const recurring = lessons
    .map((l) => ({ l, n: current.filter((g) => g.lesson === l[0]).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)[0];
  const common = recurring?.l ?? lessons[choice];
  const brief =
    current.length +
    " logged games at " +
    players +
    " players with this version. " +
    (recurring ? recurring.n + " reports of " + common[0] + "." : "");
  useEffect(() => {
    recap(current.length ? brief : "");
  }, [brief, recap, current.length]);
  function save(rows: Game[]) {
    const next = rows.slice(0, 150);
    show(next);
    try {
      localStorage.setItem(store, JSON.stringify(next));
    } catch {
      warning("Storage unavailable. Notes stay in this tab.");
    }
  }
  function record(label: string, list: Game[]) {
    return (
      <div>
        <small>{label}</small>
        <b>
          {list.filter((g) => g.won).length} wins · {list.length} games
        </b>
        <p>
          {list.length
            ? "Average last turn " + (list.reduce((s, g) => s + g.turn, 0) / list.length).toFixed(1)
            : "No games logged yet"}
        </p>
      </div>
    );
  }
  return (
    <details className="pw-trial">
      <summary>After a game · Log what happened</summary>
      <p>
        Compare the last two lists you played at the same table size. These are your observations. Opponents
        and play order can change the outcome.
      </p>
      <div className="pw-row">
        <label>
          Players{" "}
          <select value={players} onChange={(e) => seats(+e.target.value)}>
            {[2, 3, 4, 5, 6].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Last turn{" "}
          <input
            style={{ width: 72 }}
            type="number"
            min={1}
            max={99}
            value={turn || ""}
            onChange={(e) => end(+e.target.value)}
          />
        </label>
        <select aria-label="Game result" value={Number(won)} onChange={(e) => win(!!+e.target.value)}>
          <option value={0}>Loss</option>
          <option value={1}>Win</option>
        </select>
      </div>
      <select aria-label="What happened?" value={choice} onChange={(e) => pick(+e.target.value)}>
        {lessons.map(([title], i) => (
          <option key={title} value={i}>
            {title}
          </option>
        ))}
      </select>
      <div className="pw-row">
        <button
          className="pw-primary"
          disabled={!loaded || !Number.isInteger(turn) || turn < 1 || turn > 99}
          onClick={() =>
            save([
              { version, won, turn, players, lesson: lessons[choice][0], at: new Date().toISOString() },
              ...games,
            ])
          }
        >
          Log game
        </button>
        {games.length > 0 && <button onClick={() => save(games.slice(1))}>Undo last log</button>}
      </div>
      <div className="trial-pair">
        {record("Current list", current)}
        {record("Last other list", previous ? cohort.filter((g) => g.version === previous) : [])}
      </div>
      {recurring && (
        <>
          <b>
            {recurring.n} of {current.length} · {common[0]}
          </b>
          <p>{common[2]}</p>
          {common[1] !== "Balance" && (
            <button className="pw-chip" onClick={() => tune(common[1])}>
              Tune for {common[1].toLowerCase()} →
            </button>
          )}
        </>
      )}
      <p className="pw-fine">
        {issue || "Last 150 games in this browser. The Professor can use this summary in chat."}
      </p>
    </details>
  );
}
