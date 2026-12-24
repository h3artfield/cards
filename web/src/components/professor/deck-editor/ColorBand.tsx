import { deckSmoke, smokePercentages } from "@/lib/professor-deck-editor/deck-smoke";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import type { CSSProperties } from "react";
import { deckColorIdentityV1, type EditableDeckV1 } from "@/lib/professor-deck-editor/types-v1";

// Each lane has equal width. This represents allowed colors, not source counts.
export const pigment: Record<string, [string, string, string, string, string]> = {
  W: [
    "White",
    "#ffedbb",
    "#ded8b8",
    "#46351f",
    "M12 1l2 5 5-1-1 5 5 2-5 2 1 5-5-1-2 5-2-5-5 1 1-5-5-2 5-2-1-5 5 1zM12 8a4 4 0 1 0 .01 0",
  ],
  U: [
    "Blue",
    "#52bcff",
    "#16599c",
    "#effaff",
    "M13 1C12 7 4 10 4 15a8 8 0 0 0 16 0Q20 10 13 1ZM16 14q1 4-4 5",
  ],
  B: [
    "Black",
    "#574267",
    "#1e1829",
    "#faf0ff",
    "M4 11a8 8 0 1 1 16 0q0 4-4 5v5H8v-5q-4-1-4-5ZM8 10l2 2m6-2-2 2m-2 9v-3",
  ],
  R: [
    "Red",
    "#f6684c",
    "#9c2d29",
    "#ffefe1",
    "M12 22C0 19 6 9 10 7l-1 5Q15 7 13 1c10 8 10 19-1 21ZM12 22q-5-2 2-9 4 8-2 9",
  ],
  G: [
    "Green",
    "#37b484",
    "#145846",
    "#edfff1",
    "M9 21h6l-2-6q8 3 8-4 0-4-4-4-1-5-5-5T7 7q-5 0-4 5t8 3zM12 16v-6m-3 2 3 2 3-2",
  ],
  C: ["Colorless", "#ccccda", "#5a6676", "#101827", "M12 1 21 12 12 23 3 12ZM12 6l5 6-5 6-5-6Z"],
};
type Tuning = {expanded?:boolean; toggle?:()=>void};
export function ColorBand({ deck, cards,expanded,toggle }: Tuning & { deck: Pick<EditableDeckV1, "commander" | "partner">; cards?:Piece[] }) {
  if (
    !Array.isArray(deck.commander.colorIdentity) ||
    (deck.partner && !Array.isArray(deck.partner.colorIdentity))
  )
    return null;
  const identity=deckColorIdentityV1(deck);
  const mix=cards?.some(c=>!c.isCommander)?deckSmoke(cards,identity):[];
  const percentages=smokePercentages(mix);
  const breakdown=mix.map(({color},i)=>pigment[color][0]+" "+percentages[i]+"%").join(" · ");
  return <ColorIdentityBand identity={identity} breakdown={breakdown} expanded={expanded} toggle={toggle} />;
}

export function ColorIdentityBand({ identity, compact = false, breakdown, expanded,toggle }: Tuning & { identity?: readonly string[]; compact?: boolean; breakdown?:string }) {
  if (!Array.isArray(identity)) return null;
  const colors = new Set(identity.map((code) => code.toUpperCase()));
  const lanes = ["W", "U", "B", "R", "G"].filter((code) => colors.has(code));
  if (!lanes.length) {
    if (colors.size && !colors.has("C")) return null;
    lanes.push("C");
  }
  const description = "Deck color identity: " + lanes.map((c) => pigment[c][0]).join(", ") + (breakdown?"\nLibrary color mix: "+breakdown:"");
  const ribbon=lanes.map((code) => {
        const [name, bright, deep, ink, shape] = pigment[code];
        return (
          <span key={code} data-mana={code} style={{ "--bright": bright, "--deep": deep, color: ink } as CSSProperties}>
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <path d={shape} />
            </svg>
            {!compact && name}
          </span>
        );
      });
  if(toggle)return <button type="button" className="vd-color-band" title={description} aria-expanded={expanded}
    aria-label={"Mana tuning. "+description} onClick={toggle}>
    {ribbon}<b>Mana tuning {expanded?"▴":"▾"}</b>
  </button>;
  return <div className={compact?"shelf-color-band":"vd-color-band"} title={description} role="img" aria-label={description}>{ribbon}</div>;
}
