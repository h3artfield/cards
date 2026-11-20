"use client";

import { useEffect, useMemo, useState } from "react";
import type { TokenCardV1 } from "@/lib/token-creator/design-v1";
import { TOKEN_SET_INDEX_V1 } from "@/lib/token-creator/set-index-v1";
import { searchTokenSetsV1 } from "@/lib/token-creator/set-search-v1";
import { applyTokenSetTemplateV1, type TokenSetIndexEntryV1 } from "@/lib/token-creator/set-templates-v1";
import { TokenCardCanvasV1 } from "./TokenCardCanvasV1";
import { TokenSetBlankV1 } from "./TokenSetBlankV1";
import { TokenSetComboV1 } from "./TokenSetComboV1";
import { useTokenSetSampleV1 } from "./useTokenSetSampleV1";

const ERA_LABEL: Record<string, string> = {
  "2015": "Modern token frame",
  "2003": "2003-era token frame",
  "1997": "Classic frame",
  "1993": "Classic frame",
};

const FIRST_ROWS = 12;

function SetTile({
  set,
  card,
  on,
  onChange,
}: {
  set: TokenSetIndexEntryV1;
  card: TokenCardV1;
  on: boolean;
  onChange: (card: TokenCardV1) => void;
}) {
  const sample = useTokenSetSampleV1(set.code, card);
  const styled = applyTokenSetTemplateV1({ ...card, frameColors: sample?.colors ?? null }, set);
  return (
    <button
      type="button"
      className={`token-set${on ? " token-set--on" : ""}`}
      aria-pressed={on}
      onClick={() => onChange(styled)}
      title={set.setting ? `${set.name}: ${set.setting}` : set.name}
    >
      <span className="token-set__preview" title={sample?.name ? `A real ${set.name} ${sample.name}, art removed` : undefined}>
        {sample ? (
          <TokenSetBlankV1 set={set} sample={sample} width={104} />
        ) : (
          <TokenCardCanvasV1 card={styled} width={104} label={`Your token in the ${set.name} template`} />
        )}
      </span>
      <span className="token-set__name">{set.name}</span>
      <span className="token-set__meta">
        {set.released.slice(0, 4)} · {set.effect === "fullart" ? "Full-art tokens" : ERA_LABEL[set.era]}
      </span>
    </button>
  );
}

/**
 * A set picked from the list is applied at once; when its real token's colours arrive, the
 * bars are recoloured to match, once, the same as picking its tile.
 */
function SetColours({ set, card, onChange }: { set: TokenSetIndexEntryV1; card: TokenCardV1; onChange: (card: TokenCardV1) => void }) {
  const sample = useTokenSetSampleV1(set.code, card);
  const colours = sample?.colors ?? null;
  const key = colours ? colours.join("") : null;
  const has = (card as { frameColors?: string[] | null }).frameColors;
  useEffect(() => {
    if (key === null || !colours || card.setCode !== set.code) return;
    if (has !== null && has !== undefined) return;
    onChange(applyTokenSetTemplateV1({ ...card, frameColors: colours }, set));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, set.code, card.setCode, has === null || has === undefined]);
  return null;
}

/**
 * Styles the card after a Magic set's tokens, so a custom token can sit next to
 * the cards that make it: the set's frame era, layout and art direction.
 */
export function TokenSetPickerV1({
  card,
  onChange,
  tiles = "open",
  bare = false,
}: {
  card: TokenCardV1;
  onChange: (card: TokenCardV1) => void;
  /** "folded" keeps the sample tiles (and their Scryfall lookups) behind a click. */
  tiles?: "open" | "folded";
  /** Just the set box: no heading, blurb or footnote. */
  bare?: boolean;
}) {
  const [unfolded, setUnfolded] = useState(false);
  const showTiles = tiles === "open" || unfolded;
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const current = card.setCode ? TOKEN_SET_INDEX_V1.find((s) => s.code === card.setCode) : undefined;

  const matches = useMemo(() => (query.trim() ? searchTokenSetsV1(query) : TOKEN_SET_INDEX_V1), [query]);
  const shown = all || query.trim() ? matches : matches.slice(0, FIRST_ROWS);

  if (bare) {
    return (
      <>
      <div>
        <TokenSetComboV1
          value={current ?? null}
          onQuery={setQuery}
          preview={(set) => (
            <TokenCardCanvasV1
              card={applyTokenSetTemplateV1({ ...card, frameColors: null }, set)}
              width={168}
              label={`Your token in the ${set.name} template`}
            />
          )}
          onPick={(set) => onChange(applyTokenSetTemplateV1({ ...card, frameColors: null }, set))}
        />
      </div>
      {current ? <SetColours set={current} card={card} onChange={onChange} /> : null}
      </>
    );
  }

  return (
    <section>
      <h3 className="token-section-title">Pick a set&apos;s design</h3>
      <p className="professor-mtg-muted mb-3 text-[12px]">
        Any set works for any token. Type a set&apos;s name or open the list to see every set; pick one and your token
        is built in that design.
        {showTiles ? " Each tile shows a real token from that set with its art removed, so you can see its frame." : ""}
        {current ? (
          <>
            {" "}
            Using the <strong>{current.name}</strong> design.
          </>
        ) : null}
      </p>
      <div className="mb-3">
        <TokenSetComboV1
          value={current ?? null}
          onQuery={setQuery}
          preview={(set) => (
            <TokenCardCanvasV1
              card={applyTokenSetTemplateV1({ ...card, frameColors: null }, set)}
              width={168}
              label={`Your token in the ${set.name} template`}
            />
          )}
          onPick={(set) => onChange(applyTokenSetTemplateV1({ ...card, frameColors: null }, set))}
        />
      </div>
      {current ? <SetColours set={current} card={card} onChange={onChange} /> : null}
      {showTiles ? (
        <>
      <div className="token-set-grid">
        {shown.map((set) => (
          <SetTile key={set.code} set={set} card={card} on={card.setCode === set.code} onChange={onChange} />
        ))}
      </div>
      {matches.length === 0 ? <p className="professor-mtg-muted text-[12px]">No set matches “{query}”.</p> : null}
      {!query.trim() && !all && matches.length > FIRST_ROWS ? (
        <button type="button" className="token-link mt-2" onClick={() => setAll(true)}>
          Show all {matches.length} sets
        </button>
      ) : null}
        </>
      ) : (
        <button type="button" className="token-link" onClick={() => setUnfolded(true)}>
          Browse sets as sample cards
        </button>
      )}
      <p className="professor-mtg-muted mt-2 text-[10px]">
        Real tokens from Scryfall, shown for reference only. Your printed card is drawn by us in the same layout; no
        Wizards of the Coast artwork, set symbols or logos are printed.
      </p>
    </section>
  );
}
