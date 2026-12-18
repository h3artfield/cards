import { createHash } from "node:crypto";
import records from "./forge-evidence.json";
import type { Piece, GameRecord } from "./workshop";
// Always match the full authenticated list before sending a replay summary.
// Only the card identities, quantities and command-zone membership matter.
export function gameSignature(cards: Piece[]) {
  return createHash("sha256")
    .update(
      JSON.stringify(
        cards
          .map((c) => [c.isCommander ? 1 : 0, c.oracleId, c.quantity])
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), "en")),
      ),
    )
    .digest("hex");
}
export function replayEvidence(cards: Piece[], archive: GameRecord[] = records) {
  if (cards.some((c) => !c.oracleId || c.unknown)) return [];
  const id = gameSignature(cards);
  return archive.filter((row) => row.before === id);
}
