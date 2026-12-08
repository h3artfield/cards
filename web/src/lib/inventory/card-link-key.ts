/**
 * The permanent key a card's QR label and Shopify barcode carry, built only
 * from the TCGplayer product and condition so a label printed today still
 * matches after re-imports, restocks and price changes. Example:
 * 593337 + "Near Mint Foil" -> "593337-nm-f".
 */
const CONDITIONS: Array<[RegExp, string]> = [
  [/\bnear mint\b|\bnm\b/, "nm"],
  [/\blightly played\b|\blp\b/, "lp"],
  [/\bmoderately played\b|\bmp\b/, "mp"],
  [/\bheavily played\b|\bhp\b/, "hp"],
  [/\bdamaged\b|\bdmg\b/, "dmg"],
  [/\bunopened\b|\bsealed\b/, "sealed"],
];

const LANGUAGES: Array<[RegExp, string]> = [
  [/japanese/, "ja"],
  [/chinese/, "zh"],
  [/korean/, "ko"],
  [/german/, "de"],
  [/french/, "fr"],
  [/italian/, "it"],
  [/spanish/, "es"],
  [/portuguese/, "pt"],
  [/russian/, "ru"],
];

export function isFoilConditionV1(condition: string): boolean {
  return /\bfoil\b/i.test(condition) && !/\bnon[- ]?foil\b/i.test(condition);
}

/**
 * Traditional foil stays "f", which is what already-printed labels encode.
 * A named treatment gets its own ending so surge and etched never share a
 * barcode with traditional foil just because the condition says "foil".
 */
const TREATMENTS: Array<[RegExp, string]> = [
  [/\bsurge\s+foil\b/i, "surge"],
  [/\bgalaxy\s+foil\b/i, "galaxy"],
  [/\btextured\s+foil\b/i, "textured"],
  [/\bconfetti\s+foil\b/i, "confetti"],
  [/\bripple\s+foil\b/i, "ripple"],
  [/\braised\s+foil\b/i, "raised"],
  [/\bhalo\s+foil\b/i, "halo"],
  [/\bstep[\s-]?and[\s-]?compleat\b/i, "step"],
  [/\bdouble\s+rainbow\b/i, "rainbow"],
  [/\b(?:etched(?:\s+foil)?|foil[\s-]?etched)\b/i, "etched"],
];

const FINISH_ENDING = "(?:-f|-etched|-surge|-galaxy|-textured|-confetti|-ripple|-raised|-halo|-step|-rainbow)";

export function finishKeyEndingV1(condition: string): string | null {
  const named = TREATMENTS.find(([re]) => re.test(condition));
  if (named) return named[1];
  return isFoilConditionV1(condition) ? "f" : null;
}

export function cardLinkKeyV1(tcgplayerProductId: string, condition: string): string | null {
  const id = tcgplayerProductId.trim();
  if (!/^\d+$/.test(id)) return null;
  return [id, ...suffixes(condition)].join("-");
}

function suffixes(condition: string): string[] {
  const c = condition.toLowerCase();
  const parts = [CONDITIONS.find(([re]) => re.test(c))?.[1] ?? "nm"];
  const lang = LANGUAGES.find(([re]) => re.test(c))?.[1];
  if (lang) parts.push(lang);
  const finish = finishKeyEndingV1(condition);
  if (finish) parts.push(finish);
  return parts;
}

/**
 * The key for a card added by hand when the printing has no TCGplayer product
 * id to build one from: "m-" and ten hex characters taken from the row's own
 * id, so it never changes for the life of that row, then the same condition,
 * language and foil endings. Example: "m-3f9a1c2b7d-nm-f". Two such rows are
 * never the same card by key.
 */
export function manualCardLinkKeyV1(inventoryItemId: string, condition: string): string {
  const id = inventoryItemId.trim().toLowerCase();
  // A UUID gives its first ten hex digits. Any other id is spelled out as character codes so it still gives ten.
  const hex = id.replace(/[^a-f0-9]/g, "") + [...id].map((ch) => ch.charCodeAt(0).toString(16)).join("");
  return [`m-${hex.padEnd(10, "0").slice(0, 10)}`, ...suffixes(condition)].join("-");
}

export function isManualCardLinkKeyV1(value: string): boolean {
  return new RegExp(`^m-[a-f0-9]{10}-(nm|lp|mp|hp|dmg|sealed)(-[a-z]{2})?${FINISH_ENDING}?$`).test(value);
}

export function isCardLinkKeyV1(value: string): boolean {
  return new RegExp(`^\\d+-(nm|lp|mp|hp|dmg|sealed)(-[a-z]{2})?${FINISH_ENDING}?$`).test(value) || isManualCardLinkKeyV1(value);
}

/** The address a label's QR code opens; also the Shopify barcode POS scans. */
export function cardLinkUrlV1(baseUrl: string, storeSlug: string, key: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/s/${encodeURIComponent(storeSlug)}/c/${key}`;
}
