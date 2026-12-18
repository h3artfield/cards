export const finishesC = [
  {
    names: ["Urborg, Tomb of Yawgmoth", "Crypt Ghast", "Caged Sun", "Cabal Coffers", "Exsanguinate"],
    title: "Drain three opponents from forty with twelve lands",
    steps: [
      "Count twelve lands including Urborg and Coffers. All are Swamps. Leave Coffers untapped.",
      "With Ghast on the battlefield, each of the other eleven Swamps tapped for black adds another black.",
      "Choose black for the Sun. Each of those eleven lands now yields three total for 33 black mana.",
      "Spend two to activate Coffers. The twelve Swamps produce twelve from its ability, plus one from Ghast and one from Sun. You now have 45.",
      "Pay 42 for X = 40 and BB. Each opponent loses 40 life and you gain the life actually lost."
    ],
    caveat: "This late-game example needs both mana effects in play first. Coffers triggers Ghast once, not once per Swamp. Keep Urborg until the mana abilities resolve."
  },
  {
    "names": [
      "Hansk, Slayer Zealot",
      "Repercussion",
      "Blasphemous Act"
    ],
    "title": "Turn opposing Walkers into 52 damage",
    "steps": [
      "Give one opponent three Walkers each upkeep. Wait for at least four creatures under each opponent’s control.",
      "Keep your side small. At 40 life, three creatures taking 13 each leave you at one life.",
      "With eight or more creatures pay R. Each opponent with four creatures dealt 13 takes 52 from separate triggers. Resolve opposing damage first."
    ],
    "caveat": "Removing the enchantment before Act resolves shuts this down. Protection, sacrifice and mandatory Zombie draws can change the result."
  },
  {
    "names": [
      "Kiki-Jiki, Mirror Breaker",
      "Zealous Conscripts"
    ],
    "title": "Make a lethal swarm of hasty copies",
    "steps": [
      "In your main phase, tap Kiki-Jiki to copy the nonlegendary Conscripts.",
      "Target Kiki-Jiki with the copy’s entry trigger to untap it. Repeat 42 times and send fourteen 3/3s at each of three opponents for 42 each."
    ],
    "caveat": "Add copies for blockers. Removal in response to the first activation can end the loop. Check your table’s combo expectations."
  },
  {
    "names": [
      "Gandalf the White",
      "Hangarback Walker",
      "Arcbound Ravager",
      "Illustrious Wanderglyph"
    ],
    "title": "Turn seven counters into 42 flying power",
    "steps": [
      "Resolve Gandalf before the Walker dies so its artifact death ability triggers twice.",
      "Build to seven counters over several turns, or cast for fourteen mana.",
      "Sacrifice the Walker to Ravager. Make seven Thopters twice, using the final counter count.",
      "With the city’s blessing, each Thopter is 3/3. Attack on a later turn for 42 against one unguarded opponent."
    ],
    "caveat": "Exile in place of death stops both triggers. A sweeper before your attack or losing Wanderglyph breaks lethal."
  },
  {
    "names": [
      "Foundry Inspector",
      "Krark-Clan Ironworks",
      "Myr Retriever",
      "Junk Diver",
      "Hangarback Walker",
      "Arcbound Ravager"
    ],
    "title": "Convert scrap into 120 flying attackers",
    "steps": [
      "Reduce the two recursion spells by one generic mana each. Start with Diver in your graveyard.",
      "Use Ironworks to turn each sacrifice into two colorless mana.",
      "Sacrifice Retriever for two, return Diver to hand and spend both mana to cast it.",
      "Sacrifice Diver for two, return Retriever and pay one to cast it. You have gained one mana and restored the starting position.",
      "Repeat for 239 floating mana. With Inspector, X = 120 costs 239. Cast Walker in the same phase.",
      "Sacrifice Walker to make 120 flying Thopters. Let them untap, then attack with 40 per opponent on an open board."
    ],
    "caveat": "This is a multi-turn route. Graveyard hate, a counterspell or a sweeper can break it. Double triggers can simply select the same target."
  },
  {
    "names": [
      "Shorikai, Genesis Engine",
      "Cyberdrive Awakener",
      "Akroma's Will"
    ],
    "title": "Turn five idle artifacts into 40 flying damage",
    "steps": [
      "Use Shorikai to dig on earlier turns. Leave five old noncreature artifacts untapped, including Shorikai if uncrewed.",
      "Pay six from other sources. The five artifacts become 4/4 creatures with flying.",
      "Before blockers, spend four for the first mode. Double strike turns five connections into 40 damage against one player."
    ],
    "caveat": "Artifacts played this turn need haste. Do not tap the five attackers for mana. Losing Awakener removes its flying bonus."
  },
  {
    "names": [
      "Efficient Construction",
      "Mechanized Production"
    ],
    "title": "Win at upkeep with eight matching artifacts",
    "steps": [
      "Cast seven artifact spells with Construction in play to create seven identically named Thopter tokens.",
      "Enchant a Thopter before your turn ends. On upkeep, copy it and win on resolution with eight artifacts sharing a name."
    ],
    "caveat": "An opponent can remove a token before resolution. There is no priority window between making the copy and checking the count."
  },
  {
    "names": [
      "Thassa's Oracle",
      "Demonic Consultation"
    ],
    "title": "Empty the library under the Oracle trigger",
    "steps": [
      "Cast Oracle for UU. Let it enter and put its triggered ability on the stack.",
      "Respond for B. Name a legal card absent from the library, exile the library and resolve the Oracle trigger. Even zero devotion is enough."
    ],
    "caveat": "Forced draws or a countered trigger can leave you unable to draw. Check your table’s rules for early two-card wins."
  },
  {
    "names": [
      "Splinter, Radical Rat",
      "Yuriko, the Tiger's Shadow",
      "Vampiric Tutor",
      "Time Warp"
    ],
    cleanup: true,
    "title": "Take an extra combat turn through Yuriko",
    "steps": [
      "Spend 1U before blockers to make Yuriko unblockable. Keep Splinter in play through damage.",
      "One hit puts two reveal triggers on the stack. Each costs every opponent life equal to the revealed card’s mana value.",
      "Respond to the triggers with the Tutor. Pay two life and put Time Warp on top.",
      "Reveal Warp to drain five from everyone, then reveal the next card too. In the second main phase pay 3UU to take another turn if anyone survives."
    ],
    "caveat": "Five life each is lethal at five, not at forty. Budget eight total mana for the full sequence. Opponents can disrupt the top card."
  },
  {
    "names": [
      "Bow of Nylea",
      "Fynn, the Fangbearer",
      "Triumph of the Hordes"
    ],
    "title": "Deal twelve poison with three small attackers",
    "steps": [
      "Set up three ready 1/1 attackers per opponent. The Bow gives them deathtouch while attacking.",
      "Keep Fynn in play through combat damage for two additional poison counters per connection.",
      "Cast before combat. Each 1/1 becomes a 2/2 with infect and trample. Three unblocked hits give six poison plus six from Fynn."
    ],
    "caveat": "Nine clean connections divide evenly across three players. Count damage to players after blocks, not power before blocks."
  },
  {
    "names": [
      "Ohran Frostfang",
      "Fynn, the Fangbearer",
      "Evolution Sage",
      "Nature's Lore"
    ],
    "title": "Finish poison after combat with two landfalls",
    "steps": [
      "Give your attacking creatures deathtouch. Start with four unblocked attackers for each target.",
      "Resolve the four poison triggers per player for eight poison each.",
      "After damage, play your land for turn. Choose every poisoned opponent to go from eight to nine.",
      "Find a Forest and put it onto the battlefield. Proliferate again to reach ten for every selected opponent."
    ],
    "caveat": "Keep a Forest in the library and a land drop available. Frostfang draws are mandatory."
  },
  {
    "names": [
      "Syr Konrad, the Grim",
      "Maha, Its Feathers Night",
      "Night of Souls' Betrayal"
    ],
    cleanup: true,
    "title": "Drain the table by collapsing opposing toughness",
    "steps": [
      "Resolve Konrad first. Count other creatures that will die and compare with the highest opposing life total.",
      "Set the base toughness of opponents’ creatures to one.",
      "Give all creatures −1/−1. Twelve deaths mean twelve separate points to each opponent, enough if each has twelve life or less."
    ],
    "caveat": "Counters and other toughness boosts can save creatures. Exile replacements prevent death triggers. Konrad also counts your other fallen creatures."
  },
  {
    "names": [
      "Adeline, Resplendent Cathar",
      "Anointed Procession",
      "Cathars' Crusade",
      "Akroma's Will"
    ],
    "title": "Attack three fronts for 42 damage each",
    "steps": [
      "With three opponents, send one ready 1/1 at each. Attack the players with Adeline’s tokens too.",
      "Double the attacking Humans to six, two per opponent.",
      "Resolve all six triggers. Because the tokens arrived together, each of the nine attackers gets six counters and is now 7/7.",
      "After the triggers and before blocks, choose the first mode. Three unblocked 7/7s with double strike hit each player for 42."
    ],
    "caveat": "Casting Will before tokens enter misses them. A Fog or flying blockers can save a player."
  },
  {
    "names": [
      "Aerith Gainsborough",
      "Soul Warden",
      "Adeline, Resplendent Cathar",
      "Archangel of Thune",
      "Akroma's Will"
    ],
    commander: "Aerith Gainsborough",
    "title": "Grow Aerith mid-attack for lethal commander damage",
    "steps": [
      "Begin with at least three counters on Aerith and attack with her. She starts at five power.",
      "Keep Warden in play for three separate life gains from incoming Humans.",
      "In a four-player game, attacking creates three Humans. Resolve the Warden triggers separately.",
      "Each gain adds one counter from the Archangel and one from Aerith. Six more counters make her at least 11 power.",
      "Before blockers grant flying and double strike. Two clean hits deal at least 22 commander damage to one player, before counting lifelink growth."
    ],
    "caveat": "Aerith must be the commander for the 21-damage rule. Double strike alone does not bypass a blocker."
  },
  {
    "names": [
      "Stitcher's Supplier",
      "Lord of Extinction",
      "Jarad, Golgari Lich Lord"
    ],
    "title": "Spend one creature to drain the whole table",
    "steps": [
      "Start at 37 cards across all graveyards and mill three on entry.",
      "With forty cards in graveyards the Lord is 40/40. Confirm its power immediately before paying the cost.",
      "Pay 1BG and sacrifice the Lord. Each opponent loses 40 life using its last known power, without needing combat."
    ],
    "caveat": "The Lord itself does not add to that power after sacrifice. Graveyard removal before activation can shrink it."
  },
  {
    "names": [
      "Thopter Assembly",
      "Efficient Construction",
      "Mechanized Production"
    ],
    "title": "Build an eight-token finish over two upkeeps",
    "steps": [
      "Start upkeep with Assembly as your only Thopter. Return it to hand and create five matching Thopters.",
      "Cast two artifact spells with Construction active for two more matching tokens.",
      "Enchant one before your next upkeep. Its copy is number eight and wins for you on resolution."
    ],
    "caveat": "Keep other Thopters off the battlefield until Assembly resolves. Protect the enchanted token and the count."
  },
  {
    "names": [
      "Forsaken Monument",
      "Ulamog, the Ceaseless Hunger",
      "Lightning Greaves"
    ],
    "title": "Pressure life and library at the same time",
    "steps": [
      "Five permanents tapping for one colorless each now make ten. Colorless creatures also get +2/+2.",
      "Cast Ulamog, exiling two target permanents. The 12/12 exiles twenty cards from the defending library on each attack.",
      "Equip for zero and attack immediately. Four unblocked swings against one player deal 48 and exile up to eighty cards."
    ],
    "caveat": "Ulamog has no built-in trample. An empty library causes a loss only on a failed draw. Repeat for remaining players."
  },
  {
    "names": [
      "Approach of the Second Sun",
      "Wall of Omens",
      "Teleportation Circle"
    ],
    "title": "Draw back to a second Approach",
    "steps": [
      "Resolve the first Approach with at least six cards in your library. It goes seventh from the top.",
      "Cast Wall to draw the first of those seven cards.",
      "Blink Wall at each end step of yours. Three such blinks plus three normal draws reach Approach. Cast it from hand again for 6W to win."
    ],
    "caveat": "Avoid shuffling between casts. The second copy must resolve and must be cast from hand."
  },
  {
    "names": [
      "Teysa Karlov",
      "Pitiless Plunderer",
      "Viscera Seer",
      "Reassembling Skeleton",
      "Zulaport Cutthroat"
    ],
    "title": "Fund twenty sacrifice loops with Treasure",
    "steps": [
      "Have Teysa in play to double your creature-death triggers.",
      "Each Skeleton death will make two Treasures.",
      "Sacrifice Skeleton to scry. Resolve the triggers above the scry before starting another cycle.",
      "Spend both Treasures for 1B to return Skeleton tapped. Seer does not require it to tap.",
      "Cutthroat drains each opponent twice per cycle. Repeat twenty times for 40 each, gaining 40 life."
    ],
    "caveat": "Graveyard exile in response to Skeleton’s activation breaks the loop. Removal of Plunderer stops it funding itself."
  },
  {
    "names": [
      "Hornet Queen",
      "Fynn, the Fangbearer"
    ],
    "title": "Fly over for ten poison",
    "steps": [
      "Resolve Queen and her entry trigger for five flying deathtouch creatures. Keep them until they can attack.",
      "With Fynn in play, connect all five with the same opponent for five triggers of two poison each. Repeat against the survivors."
    ],
    "caveat": "Each blocked flyer can cost two poison. Protect Fynn through damage and clear flying blockers first."
  }
];
