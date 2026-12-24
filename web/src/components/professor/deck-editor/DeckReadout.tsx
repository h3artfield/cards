import { type ReactNode } from "react";
import { BRACKET_NAMES } from "@/lib/bracket-policy/december-2026";
import type { Target } from "@/lib/professor-deck-editor/workshop";
import type { summarizeBracket } from "./bracket-summary";
import "./deck-readout.css";

type Assessment = ReturnType<typeof summarizeBracket>;
export function DeckReadout({
  result,
  score,
  warning,
  loaded,
  inspect,
  report,
  fit,
}: {
  result: Assessment;
  score: number | null;
  warning?: string;
  loaded: boolean;
  inspect: () => void;
  report: () => void;
  fit?: ReactNode;
}) {
  return (
    <div className="dr-readout">
      <button
        type="button"
        className="dr-bracket"
        aria-label={result.label + " " + (result.number ?? "") + " " + result.title + ". View evidence"}
        onClick={inspect}
      >
        <span className="vd-mobile-only dr-compact">Bracket <b>{result.number??"—"}</b></span>
        <span className="dr-gem" aria-hidden>
          <svg viewBox="0 0 50 58" focusable="false">
            <text x="25" y="23.5" textAnchor="middle" dominantBaseline="central">
              {result.number ?? "–"}
            </text>
          </svg>
        </span>
        <span>
          <small>{result.label}</small>
          <strong>{result.title}</strong>
          <span>{result.number ? "See evidence" : "View details"} ↗</span>
        </span>
      </button>
      <button
        type="button"
        className="dr-score"
        disabled={!loaded}
        onClick={report}
        aria-label={"Structure " + (score == null ? "unavailable" : score + " out of 100") + ". Open report"}
      >
        <span className="vd-mobile-only dr-compact">Structure <b>{score??"—"}</b></span>
        <span className="dr-meter" aria-hidden>
          <svg viewBox="0 0 64 64">
            <circle cx="32" cy="32" r="27" />
            {score != null && (
              <circle cx="32" cy="32" r="27" pathLength="100" strokeDasharray={score + " 100"} />
            )}
          </svg>
          <b aria-hidden="true">✦</b>
        </span>
        <span>
          <small>Deck structure</small>
          <strong>{score == null ? "Review" : score + " / 100"}</strong>
          <span>{warning || "View report"} ↗</span>
        </span>
      </button>
      {fit}
    </div>
  );
}

export function TuningGoal({
  target,
  change,
  disabled,
  result,
  children,
}: {
  target: Target;
  change: (value: Target) => void;
  disabled: boolean;
  result: Assessment;
  children?: ReactNode;
}) {
  return (
    <section className="dr-goal">
      <div>
        <label>
          Build for
          <select
            aria-label="Build for bracket"
            value={target}
            disabled={disabled}
            onChange={(e) => change(Number(e.target.value) as Target)}
          >
            {([1, 2, 3, 4, 5] as const).map((n) => (
              <option key={n} value={n}>
                Bracket {n} · {BRACKET_NAMES[n]}
              </option>
            ))}
          </select>
        </label>
        {children}
      </div>
      <p>
        {result.number ? result.label + " " + result.number + " · " + result.title + ". " : ""}This goal
        guides suggestions for this session. Only editing the deck can change its card-based estimate.
      </p>
    </section>
  );
}
