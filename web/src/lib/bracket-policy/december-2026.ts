/** Pure December 14, 2026 Commander guidance. A floor is a conversation prompt, never a format ban. */
import type { CommanderBracket } from "./commander-bracket-snapshot-v1";

export const BRACKET_SOURCE =
  "https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026";
export const BRACKET_CHART =
  "https://media.wizards.com/2026/images/daily/Commander%20Brackets_12.14.2026_Hsdj38dhhD.pdf";
export const BRACKET_NAMES = {
  1: "Exhibition",
  2: "Battlecruiser",
  3: "Clash",
  4: "High-Power",
  5: "Unlimited",
} as const;
export const GAME_CHANGER_CATEGORIES = {
  Disruption: [
    "Aura Shards",
    "Braids, Cabal Minion",
    "Cyclonic Rift",
    "Drannith Magistrate",
    "Farewell",
    "Fierce Guardianship",
    "Force of Will",
    "Glacial Chasm",
    "Grand Arbiter Augustin IV",
    "Humility",
    "Narset, Parter of Veils",
    "Notion Thief",
    "Opposition Agent",
    "Orcish Bowmasters",
    "Teferi's Protection",
    "Tergrid, God of Fright",
    "The Tabernacle at Pendrell Vale",
  ],
  Tutors: [
    "Crop Rotation",
    "Demonic Consultation",
    "Demonic Tutor",
    "Enlightened Tutor",
    "Entomb",
    "Gamble",
    "Gifts Ungiven",
    "Imperial Seal",
    "Intuition",
    "Mystical Tutor",
    "Natural Order",
    "Survival of the Fittest",
    "Tainted Pact",
    "Vampiric Tutor",
    "Worldly Tutor",
  ],
  "Resource Advantage": [
    "Bolas's Citadel",
    "Field of the Dead",
    "Griselbrand",
    "Jeska's Will",
    "Mana Drain",
    "Necropotence",
    "Rhystic Study",
    "Seedborn Muse",
    "Smothering Tithe",
    "Sylvan Primordial",
    "The One Ring",
  ],
  "Permanent Fast Mana": [
    "Ancient Tomb",
    "Chrome Mox",
    "Gaea's Cradle",
    "Gemstone Caverns",
    "Grim Monolith",
    "Lion's Eye Diamond",
    "Mana Vault",
    "Mishra's Workshop",
    "Mox Amber",
    "Mox Diamond",
    "Mox Opal",
    "Serra's Sanctum",
  ],
  "Combo Pieces": ["Ad Nauseam", "Displacer Kitten", "Thassa's Oracle", "Underworld Breach"],
} as const;
export const GAME_CHANGER_NAMES: readonly string[] = Object.values(GAME_CHANGER_CATEGORIES).flat();
export const BRACKET_LIMITS = {
  1: { gameChangerMax: 0, fastManaMax: 0, gameChangerMin: 0 },
  2: { gameChangerMax: 0, fastManaMax: 0, gameChangerMin: 0 },
  3: { gameChangerMax: 3, fastManaMax: 0, gameChangerMin: 0 },
  4: { gameChangerMax: 6, fastManaMax: 3, gameChangerMin: 0 },
  5: { gameChangerMax: null, fastManaMax: null, gameChangerMin: 0 },
} as const;

export function cardKey(name: string) {
  return name.split("//")[0].trim().toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ");
}
const keys = (names: readonly string[]) => new Set(names.map(cardKey));
const gcKeys = keys(GAME_CHANGER_NAMES);
const fastKeys = keys(GAME_CHANGER_CATEGORIES["Permanent Fast Mana"]);
export const isGameChanger = (name: string) => gcKeys.has(cardKey(name));
export const isFastMana = (name: string) => fastKeys.has(cardKey(name));

// These are illustrative checks. Full deck analysis also uses Oracle text and complete Spellbook routes.
const denial = keys([
  "Armageddon",
  "Ravages of War",
  "Catastrophe",
  "Jokulhaups",
  "Obliterate",
  "Devastation",
  "Decree of Annihilation",
  "Wildfire",
  "Burning of Xinye",
  "Impending Disaster",
  "Global Ruin",
  "Death Cloud",
  "Epicenter",
  "Winter Orb",
  "Static Orb",
  "Rising Waters",
  "Stasis",
  "Hokori, Dust Drinker",
  "Back to Basics",
  "Blood Moon",
  "Magus of the Moon",
  "Sunder",
  "Ruination",
  "Worldfire",
  "Boom",
  "Fall of the Thran",
  "Destructive Force",
]);
const turns = keys([
  "Rise of the Eldrazi",
  "Time Warp",
  "Time Stretch",
  "Temporal Manipulation",
  "Capture of Jingzhou",
  "Temporal Mastery",
  "Temporal Trespass",
  "Expropriate",
  "Walk the Aeons",
  "Nexus of Fate",
  "Alrund's Epiphany",
  "Beacon of Tomorrows",
  "Karn's Temporal Sundering",
  "Part the Waterveil",
  "Time Sieve",
  "Final Fortune",
  "Last Chance",
  "Warrior's Oath",
  "Temporal Extortion",
  "Notorious Throng",
  "Savor the Moment",
  "Lighthouse Chronologist",
  "Magistrate's Scepter",
]);
export const isMassLandDenial = (name: string) => denial.has(cardKey(name));
export const isExtraTurn = (name: string) => turns.has(cardKey(name));
export const multipleTurnRisk = (names: readonly string[]) =>
  names.length > 1 || names.some((n) => cardKey(n) === "time stretch");

const pairs = [
  ["Thassa's Oracle", "Demonic Consultation"],
  ["Thassa's Oracle", "Tainted Pact"],
  ["Exquisite Blood", "Sanguine Bond"],
  ["Exquisite Blood", "Vito, Thorn of the Dusk Rose"],
  ["Exquisite Blood", "Marauding Blight-Priest"],
  ["Bloodthirsty Conqueror", "Enduring Tenacity"],
  ["Bloodthirsty Conqueror", "Sanguine Bond"],
  ["Heliod, Sun-Crowned", "Walking Ballista"],
  ["Mikaeus, the Unhallowed", "Triskelion"],
  ["Kiki-Jiki, Mirror Breaker", "Zealous Conscripts"],
  ["Kiki-Jiki, Mirror Breaker", "Pestermite"],
  ["Kiki-Jiki, Mirror Breaker", "Deceiver Exarch"],
  ["Splinter Twin", "Pestermite"],
  ["Splinter Twin", "Deceiver Exarch"],
  ["Painter's Servant", "Grindstone"],
  ["Rest in Peace", "Helm of Obedience"],
  ["Isochron Scepter", "Dramatic Reversal"],
  ["Basalt Monolith", "Rings of Brighthearth"],
  ["Basalt Monolith", "Forsaken Monument"],
  ["Basalt Monolith", "Power Artifact"],
  ["Grim Monolith", "Power Artifact"],
  ["Mindcrank", "Bloodchief Ascension"],
  ["Knowledge Pool", "Teferi, Mage of Zhalfir"],
  ["Knowledge Pool", "Drannith Magistrate"],
  ["Panoptic Mirror", "Time Warp"],
  ["Panoptic Mirror", "Time Stretch"],
  ["Niv-Mizzet, Parun", "Curiosity"],
  ["Niv-Mizzet, the Firemind", "Curiosity"],
];
export function knownComboPairs(names: readonly string[]) {
  const available = new Map(names.map((n) => [cardKey(n), n]));
  return pairs
    .filter((pair) => pair.every((n) => available.has(cardKey(n))))
    .map((pair) => pair.map((n) => available.get(cardKey(n))!));
}
export function gameChangerFloor(total: number, fast: number): CommanderBracket | null {
  if (total > 6 || fast > 3) return 5;
  if (total > 3 || fast > 0) return 4;
  return total > 0 ? 3 : null;
}

export function assessCommanderBracket(names: readonly string[], bracket: CommanderBracket) {
  const gameChangers = names.filter(isGameChanger);
  const fastMana = names.filter(isFastMana);
  const massLandDenial = names.filter(isMassLandDenial);
  const extraTurns = names.filter(isExtraTurn);
  const twoCardCombos = knownComboPairs(names);
  const { gameChangerMax, fastManaMax } = BRACKET_LIMITS[bracket];
  const countConflicts: string[] = [];
  if (gameChangerMax !== null && gameChangers.length > gameChangerMax)
    countConflicts.push(
      `${gameChangers.length} Game Changers exceed the ${BRACKET_NAMES[bracket]} limit of ${gameChangerMax}.`,
    );
  if (fastManaMax !== null && fastMana.length > fastManaMax)
    countConflicts.push(`Permanent Fast Mana (limit ${fastManaMax}): ${fastMana.join(", ")}.`);
  // Name matches cannot establish intent, available mana or other combo prerequisites.
  const conflicts = [...countConflicts];
  if (bracket < 5 && massLandDenial.length)
    conflicts.push(`Review possible mass land denial: ${massLandDenial.join(", ")}.`);
  if (bracket < 4 && multipleTurnRisk(extraTurns))
    conflicts.push(`Check for more than one planned extra turn: ${extraTurns.join(", ")}.`);
  if (bracket < 4)
    for (const pair of twoCardCombos)
      conflicts.push(`Check for an intentional loop, lock or win: ${pair.join(" + ")}.`);
  const countFloor = gameChangerFloor(gameChangers.length, fastMana.length);
  const minimumBracket = Math.max(
    bracket === 1 ? 1 : 2,
    countFloor ?? 1,
    massLandDenial.length ? 5 : 1,
    twoCardCombos.length || multipleTurnRisk(extraTurns) ? 4 : 1,
  ) as CommanderBracket;
  return {
    gameChangers, fastMana, massLandDenial, extraTurns, twoCardCombos, conflicts, minimumBracket,
    countFloor, countConflicts, reviewFlags: conflicts.slice(countConflicts.length),
  };
}
