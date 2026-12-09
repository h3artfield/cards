import staples from "./commander-staples-v1.json";
import { normalizeCardName } from "../collection/owned-index";
import type { ManualStockChannel } from "./manual-add";

/**
 * The 500 most-played cards in Commander, by EDHREC rank on Scryfall
 * (`legal:commander`, `order:edhrec`). Checked in so an order does not call Scryfall.
 */
const NAMES = new Set(staples.map((row) => normalizeCardName(row.name)));
const ORACLE_IDS = new Set(staples.map((row) => row.oracleId));

export function isCommanderStaple(name?: string | null, oracleId?: string | null): boolean {
  if (oracleId && ORACLE_IDS.has(oracleId)) return true;
  const key = normalizeCardName(name ?? undefined);
  return key.length > 0 && NAMES.has(key);
}

/** A staple stays in the case. Everything else can sell online and in the store. */
export function defaultBuybackStockChannel(card: {
  detectedName?: string | null;
  oracleId?: string | null;
}): ManualStockChannel {
  return isCommanderStaple(card.detectedName, card.oracleId) ? "instore" : "both";
}

/**
 * Where a new CSV copy goes when the file itself does not say.
 * The 500 most-played Commander cards sit on the shelf and sell online.
 * Every other card is online only.
 */
export function commanderIntakeSplit(
  name: string | null | undefined,
  copies: number,
): { inStore: number; online: number } {
  const qty = Math.max(0, Math.trunc(copies));
  if (isCommanderStaple(name)) return { inStore: qty, online: qty };
  return { inStore: 0, online: qty };
}

export function buybackChannelMap(value: unknown): Map<string, ManualStockChannel> {
  const map = new Map<string, ManualStockChannel>();
  if (!value || typeof value !== "object") return map;
  for (const [id, channel] of Object.entries(value as Record<string, unknown>)) {
    if (channel === "instore" || channel === "both") map.set(id, channel);
  }
  return map;
}

/** The toggle on the order wins. Otherwise a saved choice, otherwise the staple default. */
export function chosenBuybackStockChannel(
  card: { id: string; detectedName?: string | null; stockChannel?: string | null },
  overrides: Map<string, ManualStockChannel>,
): ManualStockChannel {
  const override = overrides.get(card.id);
  if (override) return override;
  if (card.stockChannel === "instore" || card.stockChannel === "both") return card.stockChannel;
  return defaultBuybackStockChannel(card);
}
