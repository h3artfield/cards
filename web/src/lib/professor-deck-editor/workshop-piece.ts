import { inferredRoles } from "../semantic-visualization/card-clouds";
import {
  combinedGoldenOracleText,
  type GoldenCatalogOracleCard,
} from "../../../scripts/lib/load-golden-catalog-index";
import { printedCardColors } from "./deck-smoke";
import type { Piece } from "./workshop";

// One conversion for both full Workshop evidence and the on-demand shelf score.
export function workshopPiece(
  c: GoldenCatalogOracleCard | null | undefined,
  name: string,
  key: string,
  quantity: number,
  isCommander: boolean,
  land: boolean,
  roles: string[],
): Piece {
  // A token or an art insert can share its exact English name with a playable card.
  // Never grade that object's rules as the physical card. Leave the saved row untouched for review.
  if(c&&(/^(?:art_series|token|double_faced_token|emblem|front_card)$/.test(c.layout??"")||
    /^(?:Token|Emblem)\b/.test(c.typeLine??"")))c=null;
  const oracleText = c
    ? combinedGoldenOracleText(c).split(c.layout === "modal_dfc" ? "\n//\n" : "\0")[0]
    : "";
  if (c) roles = [...new Set([...roles, ...inferredRoles({ name, typeLine: c.typeLine, oracleText })])];
  return {
    name,
    oracleId: c?.oracleId ?? "",
    typeLine: c?.typeLine ?? "",
    oracleText,
    flexLand: c?.layout === "modal_dfc" && /\bland\b/i.test(c.typeLine.split("//")[1] ?? ""),
    ...(c?.layout==="modal_dfc" && /\bland\b/i.test(c.typeLine.split("//")[1]??"") && !/\bland\b/i.test(c.typeLine.split("//")[0]) ? {
      landText:c.cardFaces?.[1]?.oracleText, landType:c.cardFaces?.[1]?.typeLine,
    } : {}),
    colorIdentity: c?.colorIdentity,
    mv: c?.manaValue ?? null,
    power: numericPower(c?.cardFaces?.[0]?.power ?? (c as { power?: unknown } | null)?.power),
    manaCost: c?.manaCost || c?.cardFaces?.[0]?.manaCost || "",
    produces: c?.producedMana ?? [],
    printedColors: c ? printedCardColors(c) : undefined,
    quantity,
    key,
    roles,
    isCommander,
    land: c ? /\bland\b/i.test(c.typeLine.split("//")[0]) : land,
    unknown: !c,
  };
}

function numericPower(value: unknown) {
  if (value == null || String(value).trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}
