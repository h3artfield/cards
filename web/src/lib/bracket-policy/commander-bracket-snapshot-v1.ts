import { BRACKET_NAMES } from "./december-2026";
/**
 * Commander bracket snapshot — client-safe metadata (no Node/Firebase deps).
 */
export const COMMANDER_BRACKET_SNAPSHOT_V1_VERSION = "commander-bracket-snapshot-2026-12-14";

export type CommanderBracket = 1 | 2 | 3 | 4 | 5;

export type CommanderBracketMetaV1 = {
  name: string;
  intentPhilosophy: string;
};

export const COMMANDER_BRACKET_META_V1: Record<CommanderBracket, CommanderBracketMetaV1> = {
  1: {
    name: BRACKET_NAMES[1],
    intentPhilosophy: "Theme and novelty first. About nine setup turns. No Game Changers.",
  },
  2: {
    name: BRACKET_NAMES[2],
    intentPhilosophy: "Build toward a visible win over about eight setup turns. No Game Changers.",
  },
  3: {
    name: BRACKET_NAMES[3],
    intentPhilosophy:
      "Consistent plans and disruption. About seven setup turns. Up to three Game Changers, excluding Permanent Fast Mana.",
  },
  4: {
    name: BRACKET_NAMES[4],
    intentPhilosophy:
      "Explosive play after about five setup turns. Up to six Game Changers, including up to three Permanent Fast Mana. No mass land denial.",
  },
  5: {
    name: BRACKET_NAMES[5],
    intentPhilosophy:
      "Wins can come at any time. Includes cEDH. No bracket restrictions beyond Commander legality.",
  },
};
