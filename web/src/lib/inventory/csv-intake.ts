import { commanderIntakeSplit, isCommanderStaple } from "./commander-staples";
import type { CombinedRowV1 } from "./combined-list";

export type IntakeChannelCounts = {
  shelfAndOnline: number;
  onlineOnly: number;
  inStoreOnly: number;
};

/**
 * A TCGplayer export does not say which copies sit on the shelf. The 500
 * most-played Commander cards are stocked in the shop and online. Everything
 * else from that export is online only. A store sheet that already has In
 * Store and Online numbers is left as the store counted it. Binder scans of
 * a top Commander card are also marked online.
 */
export function applyCommanderIntakeChannels(rows: CombinedRowV1[]): {
  rows: CombinedRowV1[];
  counts: IntakeChannelCounts;
} {
  for (const row of rows) {
    const fromKiosk = row.source === "tcgplayer" && row.inStore === 0 && row.online > 0;
    const binderStaple =
      row.source === "tcgplayer" && row.inStore > 0 && row.online === 0 && isCommanderStaple(row.productName);
    if (fromKiosk) {
      const split = commanderIntakeSplit(row.productName, row.online);
      row.inStore = split.inStore;
      row.online = split.online;
    } else if (binderStaple) {
      row.online = row.inStore;
    }
  }
  const counts: IntakeChannelCounts = { shelfAndOnline: 0, onlineOnly: 0, inStoreOnly: 0 };
  for (const row of rows) {
    if (row.inStore > 0 && row.online > 0) counts.shelfAndOnline += 1;
    else if (row.online > 0) counts.onlineOnly += 1;
    else if (row.inStore > 0) counts.inStoreOnly += 1;
  }
  return {
    rows: [...rows].sort((a, b) => a.fileOrder - b.fileOrder || a.productName.localeCompare(b.productName)),
    counts,
  };
}
