export const finishesB: Array<{
  cleanup?: boolean; commander?: string;
  names: string[];
  title: string;
  steps: string[];
  caveat: string;
}> = [
  {
    names: [
      "Myr Battlesphere",
      "Chief of the Foundry",
      "Tezzeret, Master of the Bridge",
      "Cyberdrive Awakener",
    ],
    title: "Eleven damage to all, then 33 in the air",
    steps: [
      "Begin your turn with Battlesphere, its four Myr and four untapped noncreature artifacts. All nine must be able to attack once animated.",
      "Have Chief in play as artifact ten. Battlesphere is 5 power and each Myr token is 2.",
      "With Tezzeret in play, save his +2. Affinity reduces Awakener to one blue mana. Leave all nine attackers untapped.",
      "Cast Awakener, making four artifacts into flying 5/5s with Chief. Activate Tezzeret for 11 to each opponent. Attack one player with the four, Battlesphere and its tokens for 20 + 5 + 8 = 33.",
    ],
    caveat:
      "One opponent takes 44 if unblocked. Choose zero for Battlesphere’s attack trigger. Leave Chief and the newly cast Awakener out of combat.",
  },
  {
    names: ["Revel in Riches", "Toxic Deluge"],
    title: "Win at upkeep with ten Treasures",
    steps: [
      "Resolve Revel first. Look for ten opposing creatures, including tokens, that can die to the same toughness reduction.",
      "With more than four life and ten opposing creatures of toughness four or less, pay four life for X = 4. If all ten die, resolve ten Revel triggers and keep the Treasures.",
    ],
    caveat:
      "Revel must be present as upkeep starts. Keep ten Treasures through the win trigger. Rest in Peace prevents the deaths. Zur cannot fetch this five-mana enchantment.",
  },
  {
    names: ["Juri, Master of the Revue", "Pitiless Plunderer", "Marionette Master", "Goblin Bombardment"],
    title: "Six spare creatures cost one opponent 44 life",
    steps: [
      "Start with a 1-power Juri and six spare nonartifact creatures.",
      "Keep Plunderer in play to turn each spare creature’s death into a Treasure.",
      "Choose counters for fabricate. Master now has four power. Each Treasure sacrificed drains one opponent for four.",
      "Feed six creatures to Bombardment for six damage, then sacrifice all six Treasures for mana and 24 life loss. Resolve all twelve Juri counters before sacrificing Juri for 13 death damage and one final ping.",
    ],
    caveat:
      "Aim at one opponent for 6 + 24 + 13 + 1 = 44 life lost. All six creatures must die, and the Treasures must reach the graveyard.",
  },
  {
    names: ["Secure the Wastes", "Isshin, Two Heavens as One", "Shared Animosity"],
    title: "Five Warriors swing for 45",
    steps: [
      "Spend six mana at the previous end step for five Warrior tokens.",
      "Have Isshin on the battlefield when you declare attackers to double every Shared Animosity trigger.",
      "With Animosity in play, attack one opponent with just the five Warriors. Each sees four others twice, so each becomes 1 + 4 + 4 = 9 power.",
    ],
    caveat:
      "All five must connect for 45. A single blocked Warrior leaves only 36. Removing a Warrior before triggers resolve reduces the bonus.",
  },
  {
    names: ["Academy Manufactor", "Reckless Fireweaver", "The Underworld Cookbook", "Marionette Master"],
    title: "Three discards set up 41 life lost",
    steps: [
      "Have Manufactor ready to replace each Food creation with a Food, a Clue and a Treasure.",
      "Keep Fireweaver in play through all nine token entries for nine damage to each opponent.",
      "With Cookbook already in play, tap it and discard once on three different turns. Save all nine tokens.",
      "After Master resolves with three counters, sacrifice three Treasures for mana. Add seven more mana to sacrifice three Clues and two Foods. Eight artifacts reaching the graveyard drain one opponent for 32.",
    ],
    caveat:
      "Nine earlier damage plus 32 life loss beats 40. Keep Master at four power and have at least three cards to draw. The ten mana for Clues and Foods is separate from casting Master.",
  },
  {
    names: ["Syr Konrad, the Grim", "Damnation", "Torment of Hailfire"],
    title: "Ten deaths and ten unanswered repetitions take 40 life",
    steps: [
      "Have Konrad in play with ten other creatures on the battlefield across the table.",
      "Destroy all creatures. If ten others die alongside Konrad, his triggers deal ten to every opponent.",
      "Once the triggers resolve, spend twelve mana including two black to cast Torment for X = 10. With nothing to discard or sacrifice, each opponent loses another 30.",
    ],
    caveat:
      "This takes 16 mana in one turn with Konrad already in play. An opponent with one discard or nonland sacrifice can survive at three life. Check resources again if you split the spells across turns.",
  },
  {
    names: ["Zhulodok, Void Gorger", "Forsaken Monument", "Eldrazi Conscription"],
    commander: "Zhulodok, Void Gorger",
    title: "Nineteen more commander damage with trample",
    steps: [
      "Start with an attack-ready Zhulodok that already dealt this player at least two commander damage.",
      "Resolve Monument. Zhulodok grows from 7 to 9 power. Four sources that each tap for one colorless can now produce eight.",
      "Cast Conscription from hand on Zhulodok. Resolve both cascades, declining optional spells as needed. Attack at 19 power with annihilator 2.",
    ],
    caveat:
      "You need 19 damage through for 2 + 19 = 21. Annihilator does not force the defender to sacrifice blockers.",
  },
  {
    names: ["Myr Battlesphere", "Tezzeret, Master of the Bridge"],
    cleanup: true,
    title: "Five damage to everyone from one Battlesphere",
    steps: [
      "Resolve Battlesphere and its trigger. The body and four Myr tokens count as five artifacts.",
      "Resolve Tezzeret and activate +2. With those five artifacts, deal five to each opponent and gain five life total.",
    ],
    caveat:
      "This finishes opponents at five or less. Count artifacts as the ability resolves. Tezzeret does not discount its own cost.",
  },
  {
    names: ["Zur the Enchanter", "Blind Obedience", "Sol Ring", "Lotus Petal"],
    cleanup: true,
    title: "Extort the last two life from each opponent",
    steps: [
      "Attack with Zur while Blind Obedience is still in your library. You need three mana after combat, including two white or black.",
      "Put Blind Obedience onto the battlefield with the attack trigger. It was not cast, so there is no extort yet.",
      "Cast Sol Ring for one. Pay one white or black for extort to drain each opponent for one.",
      "Cast Lotus Petal for zero and pay the second extort with mana already available. Each opponent loses another life.",
    ],
    caveat:
      "Lethal at two life per opponent. Neither the colorless Ring mana nor the unresolved Petal can pay the second extort by itself.",
  },
  {
    names: ["Vraska, Betrayal's Sting", "Agent Frank Horrigan"],
    title: "Turn nine poison into eleven on attack",
    steps: [
      "Begin your first main phase with Vraska at nine or more loyalty. Activate −9 on a player below nine poison to put them at nine.",
      "Attack with an attack-ready Horrigan. Choose that player for proliferate twice. They reach eleven poison before blockers.",
    ],
    caveat:
      "One opponent loses at ten or more poison after the trigger resolves. Resolve Vraska before declaring attackers.",
  },
  {
    names: ["Odric, Lunarch Marshal", "Fencing Ace", "Mirror Entity"],
    title: "Forty damage with four double strikers",
    steps: [
      "Have Odric and three other creatures ready to attack, including the next two cards.",
      "Keep Fencing Ace in play through Odric’s beginning-of-combat trigger so all four gain double strike.",
      "Before damage, pay five into Mirror Entity. Four unblocked 5/5s deal 20 in each damage step.",
    ],
    caveat:
      "All four must connect twice with the same opponent to take them from 40. Double strike alone does not give trample.",
  },
  {
    names: ["Ketramose, the New Dawn", "Blackblade Reforged", "Kaldra Compleat"],
    commander: "Ketramose, the New Dawn",
    title: "A sixteen-power swing to reach 21 commander damage",
    steps: [
      "Have seven cards in exile and an attack-ready Ketramose. The defender needs at least five previous damage from this commander.",
      "Equip Blackblade for three. Seven lands add seven power to the base four.",
      "Move Kaldra from its Germ for seven mana. Attack with 16 power, menace and trample.",
    ],
    caveat:
      "These equips can span turns. Check exile before attacking and lands at damage. With five prior damage, all 16 must get through.",
  },
  {
    names: ["Juri, Master of the Revue", "Goblin Bombardment"],
    cleanup: true,
    title: "Turn four expendable bodies into ten damage",
    steps: [
      "Start with a 1-power Juri and four other creatures you can sacrifice.",
      "Sacrifice those four to Bombardment one at a time. Resolve each counter and ping. Sacrifice the now 5-power Juri last for five death damage and one final ping.",
    ],
    caveat:
      "Aim all damage at the same opponent at ten or less. Juri’s own sacrifice does not increase its last known power.",
  },
  {
    names: ["Isshin, Two Heavens as One", "Warleader's Call", "Adeline, Resplendent Cathar"],
    cleanup: true,
    title: "Six damage to the table before blockers",
    steps: [
      "With three opponents each at six life, have Isshin in play before declaring attackers.",
      "Have Warleader’s Call ready to trigger for each new creature.",
      "Attack with any eligible creature. Resolve Adeline’s attack trigger twice for three Humans each time. Six entries deal six damage to every opponent.",
    ],
    caveat:
      "If an opponent dies before the second wave, fewer Humans enter. The tokens are already attacking and do not retrigger Adeline.",
  },
  {
    names: ["Atraxa, Praetors' Voice", "Vraska, Betrayal's Sting", "Deepglow Skate"],
    title: "From zero poison to ten by the end step",
    steps: [
      "Have Atraxa in play and keep her until your end step begins.",
      "Resolve Vraska for full mana so she enters with six loyalty. Save her activation.",
      "Double Vraska to twelve with Skate. Activate −9 against a player with no poison, then proliferate that player with Atraxa at your end step.",
    ],
    caveat:
      "One player reaches ten poison. Paying life for Vraska starts her at four, and doubling four falls short.",
  },
  {
    names: ["Secure the Wastes", "Mirror Entity", "Akroma's Will"],
    title: "Five Warriors hit for forty in the air",
    steps: [
      "At the previous end step, pay six for X = 5. Untap with the five Warriors ready to attack.",
      "With Mirror Entity in play, spend four to set their base power and toughness to 4/4.",
      "Before blockers, choose the flying, vigilance and double strike mode. Five unblocked Warriors deal 5 × 4 × 2 = 40.",
    ],
    caveat:
      "Reserve eight mana for the activation and spell. No commander is required for this one mode. Flying can still be blocked.",
  },
  {
    names: ["Bello, Bard of the Brambles", "Warstorm Surge", "Parallel Lives", "Hornet Queen"],
    cleanup: true,
    title: "Fourteen damage before combat from a doubled swarm",
    steps: [
      "Start your turn with Bello in play. A non-Aura enchantment with mana value four enters as a 4/4 under your control.",
      "Have Warstorm Surge on the battlefield before the next two permanents enter.",
      "Resolve Parallel Lives on your turn. It enters as a creature and deals four through Surge.",
      "Resolve Hornet Queen. She deals two and creates eight Insects instead of four. Each deals one for a total of 4 + 2 + 8 = 14.",
    ],
    caveat:
      "Aim all triggers at one opponent at fourteen or less. Keep Bello in play and assume no power modifiers.",
  },
  {
    names: ["Asmoranomardicadaistinaculdacar", "Marionette Master", "The Underworld Cookbook"],
    cleanup: true,
    title: "Two Foods drain eight life",
    steps: [
      "After discarding a card this turn, cast Asmor and search for The Underworld Cookbook.",
      "Cast the Cookbook. Tap and discard once on each of two turns to stockpile two Food artifacts.",
      "Resolve fabricate for three counters, making Master a 4/6. Sacrifice both Foods to Asmor targeting a creature. The two Master triggers each drain four.",
    ],
    caveat:
      "Target the same opponent at eight or less with both triggers. The creature’s six self-damage does not hit the player.",
  },
  {
    names: ["Syr Konrad, the Grim", "Living Death"],
    cleanup: true,
    title: "Ten damage each from a graveyard exchange",
    steps: [
      "Have Konrad on the battlefield, five creature cards in your graveyard and five other creatures on the battlefield across the table.",
      "Resolve Living Death. Five cards leave your graveyard and five other creatures die alongside Konrad. His ten triggers each deal one to every opponent.",
    ],
    caveat:
      "Lethal at ten each. Konrad must start in play. Tokens can die but only creature cards count leaving your graveyard. Avoid replacement effects.",
  },
  {
    names: ["Sol Ring", "Isochron Scepter", "Dramatic Reversal", "Brain Freeze"],
    title: "Mill three libraries with repeatable storm",
    steps: [
      "Put Sol Ring on the battlefield and leave it untapped. Reserve separate mana for one generic and one blue.",
      "Imprint Dramatic Reversal from hand when Scepter enters. Tap Ring to pay for Scepter’s activation.",
      "Cast the copy and let it untap both artifacts. Repeat for 99 total casts. The loop makes storm count but nets no mana.",
      "Cast Brain Freeze for 100 instances including the original. Assign 33 per opponent and one extra, milling at least 99 each.",
    ],
    caveat:
      "Empty libraries only lose on a failed draw. Shuffle triggers, draw replacements and interaction can prevent the finish.",
  },
  {
    names: ["Edgar Markov", "Cruel Celebrant", "Phyrexian Altar", "Oathsworn Vampire"],
    commander: "Edgar Markov",
    title: "Two life per Vampire loop for the entire table",
    steps: [
      "Keep Edgar in the command zone. Start with Oathsworn Vampire in hand and two mana including black.",
      "Control Cruel Celebrant to drain each opponent for one and gain one life whenever another creature of yours dies.",
      "Have the Altar ready. Each pair of sacrificed creatures can produce two black mana.",
      "Cast Oathsworn, resolve Edgar’s token trigger and let the Vampire enter. Sacrifice both to the Altar. The life gain lets you recast Oathsworn with those two mana.",
    ],
    caveat:
      "Twenty iterations drain 40 from each opponent. Resolve the life gain before recasting. Graveyard exile or cast limits break the loop.",
  },
  {
    names: ["Metalworker", "Staff of Domination", "Aetherflux Reservoir"],
    title: "Bank life for three fifty-damage shots",
    steps: [
      "Start with Metalworker free to tap and three artifact cards in hand. Reveal all three for six colorless without discarding them.",
      "Spend three and tap Staff to untap Metalworker, then one to untap Staff. Bank two per cycle. After 225 cycles spend 450 on 150 life activations including Staff untaps.",
      "With Reservoir already in play and at least 151 life, pay 50 three times for 50 damage to each of three opponents.",
    ],
    caveat:
      "Keep the three revealed artifacts in hand. Resolve one shot per opponent at 50 or less. Paying down to zero would lose before the last shot resolved.",
  },
];
