import {
  BRACKET_LIMITS as HARD_RULES,
  BRACKET_SOURCE as AUTHORITATIVE_SOURCE_URL,
} from "@/lib/bracket-policy/december-2026";
/**
 * Commander Bracket Policy v4.9 — client-safe bracket targets for Professor Council.
 * Do NOT import bracket-policy-v1.ts here — it pulls server-only catalog/Firebase deps.
 */
import type { CommanderBracket } from "@/lib/bracket-policy/commander-bracket-snapshot-v1";
import { COMMANDER_BRACKET_META_V1 } from "@/lib/bracket-policy/commander-bracket-snapshot-v1";

export const PROFESSOR_V4_9_BRACKET_DECISION_V1 =
  "PROFESSOR_V4_9_BRACKET_TARGETED_DECK_CONSTRUCTION_V1_AUTHORIZED";

export const PROFESSOR_BRACKET_POLICY_V4_9_V1_VERSION = "professor-bracket-policy-v4-9-v1";

/** Mirrors commander-bracket-policy-snapshot-v1 hard rules — keep in sync with bracket-policy-v1.ts */
export const COMMANDER_BRACKET_POLICY_SNAPSHOT_VERSION = "commander-bracket-policy-2026-12-14";

export type CommanderBracketPolicyV49 = {
  policyVersion: string;
  authoritativeSourceUrl: string;
  bracketNumber: CommanderBracket;
  name: string;
  philosophy: string;
  gameplayExpectation: string;
  expectedTurnWindow: string;
  gameChangerPolicy: string;
  comboPolicy: string;
  extraTurnPolicy: string;
  massLandDenialPolicy: string;
  relevantOfficialNotes: string[];
  gameChangerMax: number | null;
  gameChangerMin: number;
};

export function loadCommanderBracketPolicyV49(bracket: CommanderBracket): CommanderBracketPolicyV49 {
  const hard = HARD_RULES[bracket];
  const meta = COMMANDER_BRACKET_META_V1[bracket];
  const turns = [0, 9, 8, 7, 5, 0][bracket];
  const gcMax = hard.gameChangerMax;
  return {
    policyVersion: COMMANDER_BRACKET_POLICY_SNAPSHOT_VERSION,
    authoritativeSourceUrl: AUTHORITATIVE_SOURCE_URL,
    bracketNumber: bracket,
    name: meta.name,
    philosophy: meta.intentPhilosophy,
    gameplayExpectation: meta.intentPhilosophy,
    expectedTurnWindow: turns ? `About ${turns} setup turns.` : "Games can end on any turn.",
    gameChangerPolicy:
      gcMax === 0
        ? "No Game Changers"
        : gcMax === 3
          ? "Up to 3 Game Changers, excluding Permanent Fast Mana"
          : gcMax === 6
            ? "Up to 6 Game Changers, including up to 3 Permanent Fast Mana"
            : "Unlimited Game Changers",
    comboPolicy:
      bracket < 4 ? "Avoid intentional two-card loops, locks or wins." : "Two-card combos allowed.",
    extraTurnPolicy: bracket < 4 ? "Plan at most one extra turn." : "Extra turns allowed.",
    massLandDenialPolicy: bracket < 5 ? "Avoid mass land denial." : "Mass land denial allowed.",
    relevantOfficialNotes: ["Discuss expectations with the table before playing."],
    gameChangerMax: gcMax,
    gameChangerMin: hard.gameChangerMin,
  };
}

export function bracketPowerWeightV49(bracket: CommanderBracket): number {
  return bracket <= 2 ? 0.35 : bracket === 3 ? 0.65 : bracket === 4 ? 1 : 1.15;
}
