import type { Story } from "./compositions";
export const observed: Story[] = [
  {
    source: "Forge replay",
    names: ["Utvara Hellkite", "Scourge of Valkas"],
    title: "Four Dragons land before combat damage",
    steps: [
      "Start with nine Dragons, including Utvara Hellkite and Scourge of Valkas. Attack with four. Utvara triggers once for each attacker that’s a Dragon. Resolve the first trigger to make a Dragon token.",
      "Each token triggers Scourge. Count Dragons as each damage trigger resolves. The replay goes from 9 → 10 → 11 → 12 → 13 Dragons. The tokens dealt 35 damage to players and 11 to a creature.",
    ],
    caveat:
      "Removing Scourge stops future entry triggers. Removing Utvara after attacks won’t cancel its triggers, but losing a Dragon changes the damage. With just four starting Dragons and no further changes, the hits would be 5, 6, 7 and 8.",
  },
  {
    source: "Forge replay",
    names: ["Brago, King Eternal", "Solemn Simulacrum", "Loran of the Third Path"],
    title: "One hit reuses ramp and removal",
    steps: [
      "Deal combat damage to a player with Brago. Target both of your nonland permanents with the same trigger.",
      "Solemn Simulacrum returns and can fetch a basic land tapped. Exiling it does not trigger its death draw.",
      "Loran returns too. In the replay she destroyed Gold Myr, removing an opposing mana source.",
    ],
    caveat: "Both creatures return together. Choose the trigger order and any targets before resolving them.",
  },
  {
    source: "Forge replay",
    names: ["Titania, Nature's Force", "Forest"],
    title: "Turn a land drop into a 5/3",
    steps: [
      "Have Titania in play. Keep an extra Forest for after she resolves.",
      "Play a Forest. Its entry makes a 5/3 Elemental token. Titania also permits playing Forests from your graveyard.",
    ],
    caveat: "The land must have the Forest subtype. Playing from the graveyard still uses a land play.",
  },
  {
    source: "Forge replay",
    names: ["Beetleback Chief", "Goblin Sledder", "Pashalik Mons", "Krenko, Mob Boss"],
    title: "Turn a Goblin into damage and a combat trick",
    steps: [
      "Beetleback Chief has already made its tokens. In the replay, Scourge of Valkas blocked Krenko.",
      "After blocks, sacrifice the Chief to Goblin Sledder and target Krenko. The Chief no longer deals combat damage.",
      "Pashalik sees the Goblin die. Its trigger dealt one damage to a different opponent before the pump resolved.",
      "Krenko received +1/+1 and dealt four damage to Scourge of Valkas.",
    ],
    caveat: "The sacrifice is a cost. Losing the target does not refund it.",
  },
  {
    source: "Forge replay",
    names: ["Miirym, Sentinel Wyrm", "Twinflame Tyrant"],
    title: "Six power becomes 24 damage",
    steps: [
      "Start with Miirym ready to attack. Before combat, let the nontoken Twinflame Tyrant enter under your control.",
      "Copy Twinflame Tyrant with Miirym. The original and the copy each double damage. In the replay, unblocked Miirym dealt 6 × 2 × 2 = 24.",
    ],
    caveat: "Both Tyrants must survive to damage. The token entering does not create another copy.",
  },
  {
    source: "Forge replay",
    names: ["Light-Paws, Emperor's Voice", "Angelic Gift"],
    title: "One Aura gives you two triggers",
    steps: [
      "Keep Light-Paws in play and cast Angelic Gift on a legal target.",
      "The Gift draws a card. Light-Paws can find a differently named Aura costing two or less and attach it to Light-Paws.",
    ],
    caveat:
      "The searched Aura was never cast. It cannot repeat this trigger. Choose the trigger order before resolving either.",
  },
  {
    source: "Forge replay",
    names: ["Marwyn, the Nurturer", "Reclamation Sage"],
    title: "Removal that grows your mana source",
    steps: [
      "Keep Marwyn on the battlefield. She gets a counter when another Elf enters.",
      "Reclamation Sage is an Elf. Its optional removal and Marwyn’s counter come from the same entry. Let the counter resolve before tapping Marwyn.",
    ],
    caveat: "The counter works even without a legal removal target. Marwyn must be able to tap.",
  },
  {
    source: "Forge replay",
    names: ["Impact Tremors", "Krenko, Mob Boss"],
    title: "Deal damage before Krenko can tap",
    steps: [
      "Resolve Impact Tremors before bringing in your commander.",
      "Krenko entering is already one damage to each opponent. Later, each Goblin token can trigger Tremors separately.",
    ],
    caveat: "The entry was observed. Activating Krenko immediately also requires haste.",
  },
];
