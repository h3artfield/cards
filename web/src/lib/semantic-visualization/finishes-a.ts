export const finishesA: Array<{ cleanup?: boolean; commander?: string; names: string[]; title: string; steps: string[]; caveat: string }> = [
  {
    names: [
      "Hornet Queen",
      "Finale of Devastation",
      "Fynn, the Fangbearer"
    ],
    title: "Five flyers deliver ten poison counters",
    steps: [
      "Resolve the Queen and its entry trigger to put five flying creatures with deathtouch on the battlefield.",
      "In your precombat main phase pay {10}{G}{G} for Finale to find Fynn in the library or graveyard and give the existing team haste.",
      "Connect all five flyers with one opponent and resolve Fynn’s five triggers for ten poison counters."
    ],
    caveat: "Fynn cannot be found in the command zone, and fetching the Queen instead creates her Insects too late for Finale’s haste."
  },
  {
    names: ["The Sixth Doctor", "Nashi, Moon's Legacy", "Sheoldred, the Apocalypse", "Spark Double", "Windfall"],
    title: "Seven draws cost each opponent 42 life",
    steps: [
      "Start with the Doctor in play and its first historic spell trigger still available this turn.",
      "Attack with Nashi and exile Sheoldred from your graveyard to cast its copy for {2}{B}{B}.",
      "Resolve the Doctor’s nonlegendary spell copy and Nashi’s legendary spell for two Sheoldreds.",
      "In a later main phase cast Spark Double copying Sheoldred to keep three copies together.",
      "Cast Windfall when the largest discard is seven cards so each opponent draws seven and loses six life per draw."
    ],
    caveat: "Keep the original Sheoldred card in the graveyard until Nashi’s trigger resolves, keep all three creatures through the draws and have enough library left to draw seven."
  },
  {
    names: [
      "Buried Alive",
      "Nashi, Moon's Legacy",
      "Kokusho, the Evening Star",
      "Ashnod's Altar"
    ],
    cleanup: true,
    title: "Drain each opponent for the last five life",
    steps: [
      "Put Kokusho from your library into your graveyard before combat.",
      "Attack with Nashi, targeting Kokusho and keeping {4}{B}{B} available.",
      "Exile Kokusho with the attack trigger and pay to cast its copy as a Dragon token.",
      "Sacrifice the token to the Altar for two colorless mana so its death trigger takes five life from each opponent."
    ],
    caveat: "The copy must resolve and reach the graveyard on death, and Nashi still requires the full casting cost."
  },
  {
    names: [
      "Fynn, the Fangbearer",
      "Moss Viper",
      "Sedge Scorpion",
      "Triumph of the Hordes"
    ],
    title: "Three small attackers threaten twelve poison counters",
    steps: [
      "Begin combat preparations with Fynn ready to attack.",
      "Have a 1/1 Viper with deathtouch ready beside Fynn.",
      "Use the Scorpion as your third ready 1-power deathtouch creature.",
      "Cast Triumph before combat and connect with all three for six poison from infect and six from Fynn."
    ],
    caveat: "Attack the same opponent and keep Fynn in play through damage, since two unblocked attackers alone produce only eight poison."
  },
  {
    names: [
      "Forsaken Monument",
      "Kozilek, the Broken Reality",
      "Commander's Plate"
    ],
    commander: "Kozilek, the Broken Reality",
    title: "Two commander hits for 28 damage",
    steps: [
      "Have the Monument in play so your colorless creatures get +2/+2.",
      "Resolve Kozilek as your commander for an 11/11, excluding its own bonus to other creatures.",
      "Equip the Plate for {3} and hit the same player unblocked on two turns for fourteen commander damage each time."
    ],
    caveat: "The Plate protects a colorless commander from every color, but colorless blockers can still stop it and it has no built-in trample."
  },
  {
    names: [
      "Scrap Trawler",
      "Oswald Fiddlebender",
      "Aetherflux Reservoir",
      "Memnite"
    ],
    title: "Recover a free spell to cross fifty life",
    steps: [
      "Start at fifty life with Scrap Trawler in play and Memnite in your graveyard.",
      "Activate Oswald at sorcery speed for {W}, tapping him and sacrificing Trawler so its death trigger returns Memnite.",
      "Find the four-mana Reservoir with Oswald and put it onto the battlefield.",
      "Cast Memnite as your first spell this turn, gain one life and then pay fifty life to deal fifty damage to one opponent."
    ],
    caveat: "Oswald must be able to tap, Reservoir must be in the library and any life loss can leave you unable to survive the payment."
  },
  {
    names: [
      "Mangara, the Diplomat",
      "Secure the Wastes",
      "Moonshaker Cavalry"
    ],
    commander: "Mangara, the Diplomat",
    title: "Five Warriors and a flying 49-damage attack",
    steps: [
      "Have Mangara ready to attack on your next turn.",
      "At the preceding opponent’s end step spend {5}{W} for five Warriors.",
      "On your turn pay {5}{W}{W}{W} for Cavalry, count seven creatures and attack with five 8/8 Warriors and a 9/11 Mangara."
    ],
    caveat: "All six attackers must connect for 49 and all seven creatures must be present as the bonus resolves, including the summoning-sick Cavalry."
  },
  {
    names: ["Urborg, Tomb of Yawgmoth", "Filth", "Shredder, Shadow Master"],
    title: "Three Shredder attacks can take the table from 40 to zero",
    steps: [
      "Use Urborg to make each player’s lands Swamps, including at least one land per opponent.",
      "Keep Filth in your graveyard while you control a Swamp so even the new attacking tokens have swampwalk.",
      "Connect for five against each opponent every combat and halve the remaining life rounded down, taking each player from 40 to 17, then six, then zero."
    ],
    caveat: "Attack on three separate turns with no intervening life gain or damage prevention, and keep the original Shredder alive as the token copies are sacrificed each combat."
  },
  {
    names: [
      "Zulaport Cutthroat",
      "Bastion of Remembrance",
      "Shredder, Shadow Master"
    ],
    cleanup: true,
    title: "Finish three players at thirteen life each",
    steps: [
      "Keep Cutthroat in play for two deaths at end of combat.",
      "Resolve Bastion as a second life-loss trigger and leave its Soldier out of combat.",
      "Attack one player with Shredder and send a copy at each of the other two so five damage leaves each at eight, the half-life trigger takes four and the two token deaths drain the last four."
    ],
    caveat: "All three Shredders must connect and the two attacking tokens must survive through damage and die normally."
  },
  {
    names: [
      "Secure the Wastes",
      "Rhys the Redeemed",
      "Overrun"
    ],
    title: "Ten Warriors attack for forty",
    steps: [
      "Spend {5}{W} for five Warriors before the turn cycle in which you plan to double them.",
      "During the end step before your attack, spend six mana and tap Rhys to make five more Warriors.",
      "Untap and cast Overrun so ten 4/4 Warriors can hit one opponent for forty."
    ],
    caveat: "Keep all ten tokens through combat and allow for blockers, since even one absorbed point matters against a player at forty."
  },
  {
    names: [
      "Impact Tremors",
      "Purphoros, God of the Forge",
      "Kiki-Jiki, Mirror Breaker",
      "Siege-Gang Commander"
    ],
    cleanup: true,
    title: "Eight entries deal 24 to each opponent",
    steps: [
      "Resolve Impact Tremors before the Goblins arrive.",
      "Have Purphoros beside it so each incoming creature deals a total of three damage to every opponent through both triggers.",
      "Keep an untapped Kiki-Jiki available to copy a nonlegendary creature.",
      "Cast Siege-Gang and copy it with Kiki-Jiki for the original, its copy and six Goblin tokens, producing eight sets of damage triggers."
    ],
    caveat: "Count only the eight entries shown and keep both damage sources through the last batch of Goblins."
  },
  {
    names: [
      "Tymna the Weaver",
      "Kraum, Ludevic's Opus",
      "Sisay, Weatherlight Captain",
      "Jodah, the Unifier"
    ],
    commander: "Sisay, Weatherlight Captain",
    title: "Tutor a team bonus for 22 commander damage in two hits",
    steps: [
      "Begin with Tymna ready to attack, supplying white and black.",
      "Have Kraum ready alongside her to supply blue and red.",
      "With only those two other legends Sisay has six power, so spend {W}{U}{B}{R}{G} before damage to find Jodah in the library.",
      "Jodah supplies all five colors and counts four legendary creatures, making Sisay 11 power, Tymna six and Kraum eight."
    ],
    caveat: "The first three attackers can deal 25. Keep all four legends and connect with Sisay again against the same player for 11 + 11 commander damage. Jodah enters without being cast."
  },
  {
    names: ["Torbran, Thane of Red Fell", "Mayhem Devil", "Krenko, Tin Street Kingpin", "Goblin Bombardment"],
    title: "Two Krenko attacks and six sacrifices deal 45",
    steps: [
      "Keep Torbran in play so each red source deals two extra damage to your chosen opponent.",
      "Set up Mayhem Devil to deal three to that player for each sacrifice.",
      "Attack twice on separate turns with an initially unmodified Krenko to create two then three Goblins and deal four then five unblocked damage.",
      "After the second hit sacrifice all five tokens and Krenko to Bombardment for six pairs of three-damage hits, adding 36 to the nine combat damage."
    ],
    caveat: "Krenko needs both combat hits and must keep his counters, and all twelve damage abilities must resolve against the same player."
  },
  {
    names: [
      "Torbran, Thane of Red Fell",
      "Kediss, Emberclaw Familiar",
      "Florian, Voldaren Scion"
    ],
    commander: "Florian, Voldaren Scion",
    cleanup: true,
    title: "One commander hit deals five, seven and seven",
    steps: [
      "Start with Torbran to add two damage whenever your red source hits an opponent.",
      "Keep Kediss on the battlefield to spread your commander’s combat damage.",
      "Hit one player unblocked with Florian for five, then let Florian deal that five plus another two to each of the other two opponents."
    ],
    caveat: "This can finish opponents at five, seven and seven life respectively, but only the original combat hit counts as commander damage."
  },
  {
    names: [
      "Xorn",
      "Thorin, King of Durin's Folk",
      "Gimli of the Glittering Caves",
      "Thorin, Company's Leader"
    ],
    title: "Make five Treasures between damage steps to hit for forty",
    steps: [
      "Start with Xorn and no artifact tokens.",
      "Resolve Thorin and make two Treasures from his own entry.",
      "Resolve Gimli for another two Treasures and keep him ready to receive a counter when the next legend enters.",
      "Resolve Company’s Leader for two more Treasures and attack with the three Dwarves on your next turn for eight from Gimli first, then thirteen from Gimli, fifteen from Company’s Leader and four from the King."
    ],
    caveat: "All three must connect with the same player, and Xorn must raise Gimli’s and Company’s Leader’s first-strike Treasure triggers to two and three respectively for eleven unspent Treasures before regular damage."
  },
  {
    names: [
      "Warstorm Surge",
      "Omnath, Locus of Rage",
      "Scapeshift",
      "Goblin Bombardment"
    ],
    title: "Five landfalls deal 45 without combat",
    steps: [
      "Have Surge ready to turn each 5/5 entry into five damage.",
      "Keep Omnath on the battlefield for both the landfalls and the Elemental deaths.",
      "Sacrifice five lands to Scapeshift and find five replacements to make five Elementals whose Surge triggers deal 25.",
      "After the entry damage resolves, sacrifice those five tokens for five more damage plus fifteen from Omnath."
    ],
    caveat: "Aim everything at the same player, leave five land cards in the library and keep Omnath through all five deaths."
  },
  {
    names: [
      "Talrand, Sky Summoner",
      "Alandra, Sky Dreamer",
      "Flow of Knowledge"
    ],
    title: "Four ready Drakes swing for 44",
    steps: [
      "Start with four ready 2/2 Drake tokens from earlier spells and Talrand in play.",
      "Keep Alandra in play and draw just your normal turn card to reach six cards in hand.",
      "Cast Flow with six Islands, draw six and discard two so Alandra’s fifth-draw trigger resolves with nine cards in hand and gives the four attackers +9/+9."
    ],
    caveat: "Keep nine cards until the trigger resolves and connect with all four 11/11 flyers, excluding new Drakes that lack haste."
  },
  {
    names: [
      "Jodah, the Unifier",
      "Najeela, the Blade-Blossom",
      "Faeburrow Elder"
    ],
    commander: "Jodah, the Unifier",
    title: "Three combats yield at least 51 damage",
    steps: [
      "Start with Jodah as commander on the battlefield alongside Najeela, giving both legendary creatures +2/+2 and supplying all five colors.",
      "Attack with 7-power Jodah, 5-power Najeela and the Elder, optionally creating attacking Warriors.",
      "After declaring the vigilant 5/5 Elder as an attacker, tap it for all five colors and spend them on Najeela to untap the attackers and add combat, repeating once for three attacks of seventeen."
    ],
    caveat: "All three must be ready and survive, and connecting with Jodah three times alone also reaches 21 commander damage."
  }
];

