/** Hand-checked examples. Each step belongs to the card at the same index.
 * Require every named card in the deck and display the caveat alongside the line. */
export const expertLines: { names: string[]; title: string; steps: string[]; caveat: string }[] = [
  {
    names: ["Agate Instigator", "Zinnia, Valley's Voice", "Siege-Gang Commander"],
    title: "Sixteen damage to each opponent from one creature spell",
    steps: [
      "Start with the original Instigator and its offspring token already in play.",
      "Keep Zinnia on the battlefield so Siege-Gang Commander gains offspring {2} as you cast it.",
      "Cast Siege-Gang Commander for {5}{R}{R} including offspring so the original, its copy and six Goblin tokens trigger each Instigator eight times.",
    ],
    caveat: "Keep both Instigators on the battlefield through all eight entries and let the offspring trigger resolve.",
  },
  {
    names: ["Zinnia, Valley's Voice", "Devilish Valet", "Blade Splicer"],
    title: "Four entries turn a 1-power attacker into a 16-power trampler",
    steps: [
      "Start your precombat main phase with Zinnia in play.",
      "Have the Valet on the battlefield at 1 power before the next spell resolves.",
      "Cast Blade Splicer for {4}{W} including offspring so two Splicers and two Golems each trigger one doubling.",
    ],
    caveat: "Resolve all four doublings before combat and attack this turn because the power boost expires.",
  },
  {
    names: ["Plumecreed Escort", "Agate Instigator", "Tetsuko Umezawa, Fugitive", "Jazal Goldmane"],
    title: "Sneak four attackers through for 37 damage",
    steps: [
      "Start with the 2/1 Escort and its 1/1 offspring token ready to attack.",
      "Attack one player with the 1/3 Instigator, both Escorts and Tetsuko, leaving Jazal back.",
      "Wait for blockers to be declared while Tetsuko makes all four attackers unblockable because each has power or toughness 1.",
      "Before damage, pay {3}{W}{W} twice for Jazal to give each attacker +8/+8 in total and deal 10 + 9 + 9 + 9 damage.",
    ],
    caveat: "Pumping before blocks can lose evasion, and all four attackers must remain attacking as each activation resolves for the full bonus.",
  },
  {
    names: ["Zinnia, Valley's Voice", "Agate Instigator", "Arthur, Marigold Knight", "Inferno Titan"],
    title: "Arthur can turn a Titan hit into 22 damage",
    steps: [
      "Begin with Zinnia ready to attack and no other power modifiers.",
      "Have both Instigator and its offspring ready to attack, making Zinnia a 3/3.",
      "Cast Arthur for {2}{U}{R}{W}, deal two from the Instigators and attack one player with all four creatures.",
      "If Titan is in the top six, put it in attacking that player for two more Instigator pings, three entry damage and fifteen unblocked combat damage across the team.",
    ],
    caveat: "Titan was never declared as an attacker, so it gets no attack trigger and returns to hand at end of combat if still present.",
  },
  {
    names: ["Azusa, Lost but Seeking", "Scute Swarm", "Fabled Passage"],
    title: "One Swarm becomes sixteen across three land plays",
    steps: [
      "Begin your main phase with Azusa, five lands and all three land plays available.",
      "Have one Scute Swarm in play with two Forests in hand and a basic land left in the library.",
      "Play Passage as land six, let the Swarm copy itself, fetch the basic to reach four Swarms and play the Forests separately to reach eight then sixteen.",
    ],
    caveat: "Wait for each batch of copies before the next land enters and keep six lands through each trigger’s resolution.",
  },
  {
    names: ["Titania, Protector of Argoth", "Zuran Orb", "Splendid Reclamation"],
    title: "Turn four lands into four 5/3s and recover the lands",
    steps: [
      "Begin your main phase with Titania already in play and tap four lands for {3}{G}.",
      "Sacrifice those four lands to the Orb for eight life and resolve Titania’s four Elemental triggers.",
      "Spend the floating mana in that same phase to return all four land cards tapped.",
    ],
    caveat: "The lands must reach and stay in the graveyard until Reclamation resolves, and the fresh Elementals lack haste.",
  },
  {
    names: ["Ophiomancer", "Yahenni, Undying Partisan", "Blood Artist"],
    title: "A fresh sacrifice on every player’s upkeep",
    steps: [
      "With all three creatures in play and no Snake, resolve Ophiomancer’s upkeep trigger to create one.",
      "Sacrifice the Snake to Yahenni for indestructible until end of turn.",
      "Target a player with Blood Artist for one life lost and gain one life as that trigger resolves.",
    ],
    caveat: "Have no Snake at both the start and resolution of each upkeep trigger, and remember that your own Snake’s death gives Yahenni no counter.",
  },
  {
    names: ["Reassembling Skeleton", "Ashnod's Altar", "Pitiless Plunderer", "Blood Artist"],
    title: "Repeat a Skeleton sacrifice for drain and colorless mana",
    steps: [
      "Start with all four permanents on the battlefield, even if the Skeleton is tapped.",
      "Sacrifice the Skeleton to the Altar for two colorless mana.",
      "Resolve the Plunderer trigger to make a Treasure that can supply black mana.",
      "Resolve the Artist trigger against an opponent, then spend one colorless and the Treasure’s black mana to return the Skeleton tapped with one colorless left over.",
    ],
    caveat: "Choose a finite number of repeats and allow responses each time, since graveyard exile or removing an engine piece can interrupt the loop.",
  },
  {
    names: ["Buried Alive", "Zetalpa, Primal Dawn", "Sire of Seven Deaths", "Kathril, Aspect Warper"],
    title: "Nine keyword counters set up 24 commander damage",
    steps: [
      "Cast Buried Alive and choose the next two creatures from your library.",
      "Put Zetalpa in your graveyard for flying, double strike, vigilance, trample and indestructible.",
      "Put Sire there as well for four additional keywords covering first strike, menace, reach and lifelink.",
      "Cast Kathril, put all nine keyword counters on it and add nine +1/+1 counters for a 12/12 with double strike.",
    ],
    caveat: "Keep both cards in the graveyard through the entry trigger and connect unblocked twice in one combat after Kathril can attack.",
  },
  {
    names: ["Zetalpa, Primal Dawn", "Kathril, Aspect Warper", "Lightning Greaves", "Odric, Lunarch Marshal"],
    title: "Share haste and double strike across the team",
    steps: [
      "Have Zetalpa in the graveyard before Kathril’s entry trigger resolves.",
      "Give Kathril all five of Zetalpa’s supported keyword counters, including double strike and flying.",
      "Equip Greaves to Kathril in your precombat main phase for haste.",
      "At the beginning of combat resolve Odric’s trigger to give your current creatures haste, double strike, flying, vigilance, trample and indestructible for the turn.",
    ],
    caveat: "Odric must be on the battlefield as combat begins and Kathril must still have those abilities on resolution, while shroud is never shared.",
  },
  {
    names: ["Dragon Tempest", "Hellkite Courser", "The Ur-Dragon"],
    title: "Two hasty Dragons, four direct damage and two cards",
    steps: [
      "Begin before combat with Dragon Tempest, no Dragons on the battlefield and The Ur-Dragon as your commander in the command zone.",
      "Cast Courser for {3}{R}{R} after eminence and resolve its commander trigger before the Tempest damage trigger.",
      "Bring in The Ur-Dragon, resolve both damage triggers for two each, then attack with both Dragons to draw two and optionally put a permanent from hand into play.",
    ],
    caveat: "Keep both Dragons through the triggers and return the commander to the command zone at the beginning of the next end step.",
  },
  {
    names: ["The Ur-Dragon", "Dragon Tempest", "Miirym, Sentinel Wyrm", "Dragonlord Dromoka"],
    title: "Stack a copy above Dragon Tempest for six damage",
    steps: [
      "Leave The Ur-Dragon in the command zone to reduce the next Dragon spell by one generic mana.",
      "Start with Dragon Tempest in play before casting the incoming Dragon.",
      "Have Miirym as your only Dragon so its copy ability will trigger when another nontoken Dragon enters.",
      "Cast Dromoka for {3}{G}{W} and put Miirym’s trigger on top so the nonlegendary copy enters before both damage triggers count three Dragons.",
    ],
    caveat: "If you resolve the original damage trigger before creating the copy, the two hits total five instead of six.",
  },
  {
    names: ["Marchesa, the Black Rose", "Iron Apprentice", "Goblin Bombardment"],
    title: "Recycle one counter and one damage each turn",
    steps: [
      "Keep Marchesa in play to see a creature die with a +1/+1 counter.",
      "Use the +1/+1 counter the Apprentice enters with so the first sacrifice needs no attack.",
      "Sacrifice Apprentice to Bombardment before the end step, put its counter on Marchesa and deal one damage before it returns with a fresh counter.",
    ],
    caveat: "The Apprentice must stay in your graveyard until the return resolves, and sacrificing it during an end step delays the next return until the following end step.",
  },
  {
    names: ["Marchesa, the Black Rose", "Atsushi, the Blazing Sky", "Unspeakable Symbol", "Ashnod's Altar"],
    title: "Trade three life for mana now and a returning Dragon",
    steps: [
      "Keep Marchesa in play and begin before the end step.",
      "Have Atsushi on the battlefield and plan to choose its three-Treasure death mode.",
      "Pay three life to put a +1/+1 counter on Atsushi and wait for that ability to resolve.",
      "Sacrifice Atsushi for two colorless mana, create three Treasures and return Atsushi at the beginning of the next end step.",
    ],
    caveat: "Start above three life and spend the colorless mana before the step or phase ends, since only the Treasures carry over.",
  },
];
