import type { ThemeConflict, ThemeChoice } from "@/lib/professor-deck-editor/retheme";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
const colors: Record<string, string> = { U: "Blue", R: "Red", G: "Green", W: "White", B: "Black" };
export function CommanderChoice({
  decision,
  choose,
  disabled,
}: {
  decision: ThemeConflict;
  choose: (choice?: ThemeChoice) => void;
  disabled: boolean;
}) {
  const other = decision.alternative;
  return (
    <section aria-label="Commander decision" className="rt-decision">
      {other && (
        <div className="rt-portraits" aria-hidden="true">
          {[decision.commander, other.name].map((name, i) => (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              key={name}
              alt=""
              src={i && other.picture ? other.picture : scryfallNamedImageUrl(name)}
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.hidden = true;
              }}
            />
          ))}
        </div>
      )}
      <div>
        <small>Command zone · No changes made</small>
        <h3>{other ? "Switch to " + other.name + "?" : "Your commander would lose support"}</h3>
        {other ? (
          <>
            <p>{other.ability}</p>
            <p>
              {other.identity.map((c) => colors[c] ?? c).join(" · ") || "Colorless"}
              {other.drops.length
                ? " · Loses " + other.drops.map((c) => colors[c] ?? c).join(" and ")
                : ""} · {other.changes} slots change, including {other.landChanges} lands.
            </p>
          </>
        ) : (
          <p>{decision.unavailable}</p>
        )}
        <details>
          <summary>Check {decision.commander.split(",")[0]}’s ability</summary>
          <p>{decision.ability}</p>
        </details>
        <div className="rt-commit">
          {other && (
            <button type="button" className="pw-primary" disabled={disabled} onClick={() => choose("switch")}>
              Preview with {other.name.split(",")[0]}
            </button>
          )}
          <button type="button" disabled={disabled} onClick={() => choose("keep")}>
            Keep {decision.commander.split(",")[0]} · preview tradeoff
          </button>
          <button type="button" onClick={() => choose()}>
            Leave deck unchanged
          </button>
        </div>
        {disabled && (
          <p role="alert">Your deck or protected cards changed. Ask again to refresh this choice.</p>
        )}
      </div>
    </section>
  );
}
