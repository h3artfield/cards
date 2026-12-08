import { callOpenAiJsonWithUsage } from "@/lib/card-flow-v2/openai-json";
import {
  loadRc8OracleTextByName,
  normalizeCardNameKey,
} from "@/lib/card-oracle-text/rc8-oracle-text-index";
import { classifyCommanderBracketV1, type BracketRubricCard } from "@/lib/commander-bracket-rubric/v1";
import { comboSummaryForDeck } from "@/lib/commander-bracket-rubric/v1/combos-server";
import {
  gameChangerOracleIdSet,
  loadCommanderGameChangerSnapshot,
} from "@/lib/commander-strategy/model-c/game-changer-snapshot-v1";
import { PROFESSOR_MODEL } from "./professor";

/**
 * The deck card at the end of a build: the measured bracket, and a name plus a
 * few short lines about the deck. The bracket comes from the rubric, never the
 * model; the model only writes words, grounded in the counts it is given.
 */

export type WarTableVerdict = {
  name: string;
  bracket: number | null;
  bracketName: string | null;
  bracketWhy: string[];
  pitch: string;
  strengths: string[];
  watchOut: string;
};

type VerdictInput = {
  commander: string;
  cards: Array<{ name: string; rank?: string; mv?: number }>;
  ranks?: Array<{ name: string; job: string; count: number; target: number }>;
  armyName?: string;
};

async function measureBracket(commander: string, names: string[]) {
  const byName = await loadRc8OracleTextByName();
  const cards: BracketRubricCard[] = [];
  const push = (name: string, isCommander: boolean) => {
    const entry = byName.get(normalizeCardNameKey(name));
    if (!entry) return;
    cards.push({
      oracleId: entry.oracleId,
      name: entry.name,
      typeLine: "",
      oracleText: entry.oracleText,
      quantity: 1,
      isCommander,
    });
  };
  push(commander, true);
  names.forEach((name) => push(name, false));
  if (cards.length < 2) return null;
  const combos = await comboSummaryForDeck({ cards });
  return classifyCommanderBracketV1({
    cards,
    gameChangerOracleIds: gameChangerOracleIdSet(loadCommanderGameChangerSnapshot()),
    combos,
  });
}

const PROMPT = `You write the short card a Commander player sees when they finish building a deck with the Professor.
Reply with JSON only:
{"name":"2-4 word deck name","pitch":"one sentence under 30 words: what the deck does and how it wins","strengths":["short phrase","short phrase"],"watchOut":"one sentence under 20 words: its main weakness"}
Rules: plain words, no hype, no wagers. Ground every claim in the cards and counts given; never mention a card that is not in the list. If the player already named the deck, use their name.`;

export async function deckVerdict(input: VerdictInput): Promise<WarTableVerdict> {
  const names = input.cards.map((c) => c.name).filter(Boolean).slice(0, 110);
  const bracket = await measureBracket(input.commander, names).catch(() => null);
  const avg = input.cards.length
    ? input.cards.reduce((sum, c) => sum + (c.mv ?? 0), 0) / input.cards.length
    : 0;

  let words: { name?: unknown; pitch?: unknown; strengths?: unknown; watchOut?: unknown } = {};
  try {
    const { parsed } = await callOpenAiJsonWithUsage<typeof words>(
      PROMPT,
      [
        {
          type: "text",
          text: JSON.stringify({
            commander: input.commander,
            playerName: input.armyName || null,
            cards: input.cards.slice(0, 110).map((c) => `${c.name}${c.rank ? ` (${c.rank})` : ""}`),
            ranks: input.ranks ?? [],
            averageManaValue: Number(avg.toFixed(2)),
            bracket: bracket ? `${bracket.assignedBracket} (${bracket.assignedBracketName})` : null,
          }),
        },
      ],
      { model: PROFESSOR_MODEL, maxTokens: 400, temperature: 0.5 },
    );
    words = parsed ?? {};
  } catch {
    words = {};
  }

  const text = (v: unknown, max: number) => {
    if (typeof v !== "string") return "";
    const s = v.trim();
    return s.length <= max ? s : `${s.slice(0, s.lastIndexOf(" ", max - 1))}…`;
  };
  return {
    name: input.armyName?.trim() || text(words.name, 40) || `${input.commander.split(",")[0]}'s army`,
    bracket: bracket?.assignedBracket ?? null,
    bracketName: bracket?.assignedBracketName ?? null,
    bracketWhy: (bracket?.determiningSignals ?? []).map((s) => s.detail).slice(0, 2),
    pitch: text(words.pitch, 240),
    strengths: Array.isArray(words.strengths)
      ? words.strengths.filter((s): s is string => typeof s === "string").map((s) => s.slice(0, 80)).slice(0, 3)
      : [],
    watchOut: text(words.watchOut, 160),
  };
}
