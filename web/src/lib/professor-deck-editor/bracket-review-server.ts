import { cardKey } from "@/lib/bracket-policy/december-2026";
import type { CommanderBracket } from "@/lib/bracket-policy/commander-bracket-snapshot-v1";
import { loadRc8OracleTextByName, normalizeCardNameKey } from "@/lib/card-oracle-text/rc8-oracle-text-index";
import { classifyCommanderBracketV1 } from "@/lib/commander-bracket-rubric/v1";
import { comboSummaryForDeck } from "@/lib/commander-bracket-rubric/v1/combos-server";
import {
  gameChangerOracleIdSet,
  loadCommanderGameChangerSnapshot,
} from "@/lib/commander-strategy/model-c/game-changer-snapshot-v1";
import type { BracketRubricCard } from "@/lib/commander-bracket-rubric/v1";

type BracketRequestCard = { name?: string; copies?: number };
// Accept a front-face name only if it identifies one Oracle card in this snapshot.
let indexed: Awaited<ReturnType<typeof loadRc8OracleTextByName>> | undefined;
const aliases = new Map<string, string | null>();
function indexAliases(entries: Awaited<ReturnType<typeof loadRc8OracleTextByName>>) {
  if (indexed === entries) return;
  aliases.clear();
  for (const [key, entry] of entries) {
    const front = cardKey(entry.name);
    aliases.set(front, aliases.has(front) ? null : key);
  }
  indexed = entries;
}

export async function reviewBracket(
  commanderName: string,
  partner: string | undefined,
  requested: BracketRequestCard[],
  declared?: CommanderBracket,
) {
  const byName = await loadRc8OracleTextByName();
  indexAliases(byName);
  const cards: BracketRubricCard[] = [];
  const unresolved: string[] = [];

  const push = (name: string, copies: number, isCommander: boolean) => {
    const normalized = normalizeCardNameKey(name.replace(/[‘’]/g, "'"));
    const faces = name.split("//").map((face) => face.trim()).filter(Boolean);
    const sameFace =
      faces.length === 2 && cardKey(faces[0]) === cardKey(faces[1])
        ? normalizeCardNameKey(faces[0].replace(/[‘’]/g, "'"))
        : "";
    const entry =
      byName.get(normalized) ??
      (sameFace ? byName.get(sameFace) : undefined) ??
      (name.includes("//") ? undefined : byName.get(aliases.get(cardKey(name)) ?? ""));
    if (!entry) {
      unresolved.push(name);
      return;
    }
    cards.push({
      oracleId: entry.oracleId,
      name: entry.name,
      typeLine: "",
      oracleText: entry.oracleText,
      quantity: copies,
      isCommander,
    });
  };

  push(commanderName, 1, true);
  if (partner) push(partner, 1, true);
  for (const card of requested) {
    if (
      !card ||
      typeof card.name !== "string" ||
      !card.name.trim() ||
      (card.copies !== undefined && (!Number.isSafeInteger(card.copies) || card.copies < 1))
    )
      return { error: "Each card needs a name and positive whole copy count." } as const;
    const name = card.name.trim();
    push(name, card.copies ?? 1, false);
  }

  if (cards.length === 0) return { bracket: null, unresolved, provisional: true };

  let combos: Awaited<ReturnType<typeof comboSummaryForDeck>> | null = null;
  try {
    combos = await comboSummaryForDeck({ cards });
  } catch (err) {
    console.warn("[bracket] combo coverage unavailable:", err);
  }
  const resolved = cards.reduce((sum, c) => sum + c.quantity, 0);
  const missing = unresolved.length > 0 || resolved !== 100;
  const bracket = classifyCommanderBracketV1({
    cards,
    gameChangerOracleIds: gameChangerOracleIdSet(loadCommanderGameChangerSnapshot()),
    combos,
    declared: missing || !combos ? undefined : declared,
  });

  if (!combos)
    bracket.notes.unshift("Combo coverage did not finish, so this stays an estimate.");
  if (missing)
    bracket.notes.unshift(
      "Provisional estimate. " +
        resolved +
        " cards resolved including the command zone. Check the deck size and unresolved names.",
    );
  bracket.notes.push(
    "A card match cannot establish your intent, Commander legality or the pace of this deck.",
  );
  return { bracket, unresolved, provisional: missing || !combos };
}
