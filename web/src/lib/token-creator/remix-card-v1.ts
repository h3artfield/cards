import { tokenManaCostV1, type TokenCardV1 } from "./design-v1";

/** The parts of a Scryfall card a remix uses. Only words and numbers: no image is taken from it. */
export type RemixSourceCardV1 = {
  name?: string;
  mana_cost?: string;
  type_line?: string;
  oracle_text?: string;
  flavor_text?: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  colors?: string[];
  card_faces?: RemixSourceCardV1[];
};

export const TOKEN_REMIX_CHANGE_MAX_CHARS = 400;

const WUBRG = ["W", "U", "B", "R", "G"];

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/** A two-faced card remixes its front face. */
function frontFace(card: RemixSourceCardV1): RemixSourceCardV1 {
  const face = Array.isArray(card.card_faces) && card.card_faces[0] && typeof card.card_faces[0] === "object" ? card.card_faces[0] : null;
  if (!face) return card;
  return { ...card, ...face, colors: face.colors ?? card.colors };
}

/**
 * A real card's words on the customer's card: name, cost, type line, rules, flavour and P/T. The
 * look (frame, fonts, layout) stays whatever the customer has picked; the art is theirs to make.
 * Returns null when there is no usable card.
 */
export function remixCardFromSourceV1(current: TokenCardV1, source: RemixSourceCardV1 | null | undefined): TokenCardV1 | null {
  if (!source || typeof source !== "object") return null;
  const face = frontFace(source);
  const name = text(face.name, 60).split(" // ")[0]!.trim();
  if (!name) return null;
  const typeLine = text(face.type_line, 80).trim();
  const power = text(face.power, 4);
  const toughness = text(face.toughness, 4);
  const loyalty = text(face.loyalty, 4);
  const creature = Boolean(power || toughness);
  const colors = (Array.isArray(face.colors) ? face.colors : []).filter((c): c is string => typeof c === "string" && WUBRG.includes(c));
  const next: TokenCardV1 = {
    ...current,
    kindId: creature ? "creature" : "artifact",
    name,
    typeLine,
    rulesText: text(face.oracle_text, 700),
    flavorText: text(face.flavor_text, 300),
    rulesSource: "official",
    power: creature ? power : loyalty,
    toughness: creature ? toughness : "",
    colors,
    pt: { ...current.pt, show: creature || Boolean(loyalty) },
  };
  delete next.subtitle;
  delete next.manaCost;
  const cost = tokenManaCostV1(text(face.mana_cost, 80));
  return cost ? { ...next, manaCost: cost } : next;
}

/**
 * What the artist is told for a remix: a new picture for this card, changed the way the customer
 * asked. The card's words are set in type by us afterwards, so the picture has none.
 */
export function remixArtPromptV1(card: Pick<TokenCardV1, "name" | "typeLine">, change: string): string {
  const how = change.replace(/\s+/g, " ").trim().slice(0, TOKEN_REMIX_CHANGE_MAX_CHARS);
  const what = `${card.name.trim()}${card.typeLine.trim() ? `, ${card.typeLine.trim()}` : ""}`;
  if (!how) return `A new illustration of ${what}.`;
  return `A new illustration of ${what}, reimagined: ${how}`;
}
