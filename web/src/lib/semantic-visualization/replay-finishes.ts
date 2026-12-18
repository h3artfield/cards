import type { Story } from "./compositions";

// These are observed paths. Keep the conditions with the example and never
// treat a matching deck as proof that the player has executed the sequence.
export const replayFinishes: (Omit<Story, "source"> & { commander?: string })[] = [
  {
    names: ["Ishai, Ojutai Dragonspeaker", "Silence"],
    commander: "Ishai, Ojutai Dragonspeaker",
    title: "Two opponents, two commander damage totals",
    steps: [
      "Leave Ishai in play as opponents cast spells. In the replay, hits of 3, 5, 7 and 10 dealt 25 commander damage to the first opponent.",
      "Silence resolved during the survivor’s upkeep, limiting development for that turn. Ishai later connected for 10 and 11 against that player, reaching exactly 21."
    ],
    caveat: "Forge replay · Silence does not prevent responses, activated abilities or later turns of removal. Damage from your partner counts separately."
  },
  {
    names: ["Wrenn and Seven", "Beastmaster Ascension", "Unnatural Growth", "Kessig Wolf Run"],
    title: "Trample for 42 through an indestructible blocker",
    steps: [
      "Create the Treefolk, then keep making land drops. Each land increases its base power before combat.",
      "Build to seven quest counters on previous attacks. With fourteen lands and the +5/+5 boost, the token is 19/19.",
      "Double its power to 38 at the beginning of combat. Let blockers commit before choosing where to spend your mana.",
      "Pay six plus RG and tap Wolf Run. With 44 power and trample, assign two to the 2/2 and 42 to its controller."
    ],
    caveat: "Forge replay · Selfless Spirit gave the blocker indestructible, but that does not increase how much damage must be assigned to it. The 42 damage is from a token, not a commander."
  },
  {
    names: ["Purphoros, God of the Forge", "Impact Tremors", "Myr Battlesphere", "Kiki-Jiki, Mirror Breaker"],
    title: "Copy the token maker for 30 damage",
    steps: [
      "Keep Purphoros in play to deal two per creature entering under your control.",
      "Tremors adds a third point to each opponent for every entry.",
      "Cast Battlesphere. Its body and four Myr produce five entries for 15 damage to each opponent.",
      "Copy it before combat with an untapped Kiki-Jiki. The second group can deal another 15 to everyone still alive."
    ],
    caveat: "Forge replay · The game ended during the second wave. Thirty is the ceiling for both batches, not the amount every player took. Another untap can add fifteen more."
  },
  {
    names: ["Agate Instigator", "Purphoros, God of the Forge", "Impact Tremors", "Kiki-Jiki, Mirror Breaker", "Burnished Hart"],
    title: "Copy the payoff instead of the attacker",
    steps: [
      "Keep Instigator on the field. It triggers on other creatures entering under your control.",
      "Purphoros adds two damage to each opponent per entry.",
      "Add one more damage per entry from Tremors.",
      "Copy Instigator. The original sees its copy arrive, which deals four total with your other triggers.",
      "Cast Hart while both Instigators are present. Two Instigators, Tremors and Purphoros can deal five more, lethal from nine without attacking."
    ],
    caveat: "Forge replay · Kiki-Jiki copied Instigator on four different turns. The last opponent died before all the final triggers resolved."
  },
];
