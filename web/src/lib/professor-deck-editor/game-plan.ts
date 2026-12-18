import type { Piece } from "./workshop";
export function strategy(cards: Piece[]) {
  const leaders = cards.filter((c) => c.isCommander);
  const leader = leaders
    .map((c) => c.oracleText)
    .join(" ")
    .toLowerCase();
  const types = new Map<string, number>();
  const subs = (c: Piece) => c.typeLine.split("//")[0].split("—")[1]?.trim().split(" ") ?? [];
  for (const c of cards)
    if (/Creature/.test(c.typeLine)) for (const t of subs(c)) types.set(t, (types.get(t) ?? 0) + c.quantity);
  const tribe = [...types]
    .filter(([t, n]) => (n >= 8 && leader.includes(t.toLowerCase())) || n >= 17)
    .sort((a, b) => b[1] - a[1])[0];
  type Pattern = [string, RegExp, RegExp];
  const patterns: Pattern[] = [
    [
      "Keyword counters",
      /keyword counter|flying counter/,
      /\b(flying|first strike|double strike|deathtouch|hexproof|vigilance|indestructible|lifelink|menace|reach|trample)\b/i,
    ],
    ["Minus counters", /-1\/-1 counter/, /-1\/-1 counter|wither|persist/i],
    ["Sacrifice", /sacrifice|dies/, /sacrifice (?:a|another) creature|whenever [^.]*dies/i],
    [
      "Reanimation targets",
      /from your graveyard to the battlefield/,
      /when [^.]+ enters|whenever [^.]*attacks/i,
    ],
    ["Equipment", /equip|attach/, /equip|attach.*equipment/i],
    [
      "Landfall",
      /landfall|land.*enters|sacrifice a land/,
      /landfall|additional land|search your library for [^.]*land|lands? from your graveyard/i,
    ],
    ["Token production", /token/, /create [^.]*token|populate|tokens? you control/i],
    ["Graveyard", /surveil|mill |from your graveyard/, /surveil|mill |from your graveyard/i],
    ["Life gain", /gain [^.]*life/, /lifelink|gain [^.]*life/i],
    ["Counters", /\+1\/\+1 counter|proliferate/, /proliferate|\+1\/\+1 counter/i],
    ["Poison", /toxic|poison/, /proliferate|poison|toxic|infect/i],
    ["Clues", /investigate|clue/, /clue|investigate/i],
    ["Face-down creatures", /face down|face-up|face up/, /morph|manifest|cloak|disguise|face down|face up/i],
    ["Combat politics", /goad|suspect/, /goad|suspect|attacks? one of your opponents/i],
    ["Spells", /instant or sorcery/, /instant or sorcery|magecraft|storm\b/i],
    ["Legendary spells", /legendary spell/, /legendary/i],
    ["Larger colorless spells", /colorless spell/, /cascade|colorless spell|eldrazi/i],
  ];
  const active = patterns.filter(
    ([, trigger, match]) =>
      trigger.test(leader) && cards.filter((c) => match.test(c.oracleText + " " + c.typeLine)).length >= 5,
  );
  const animate = leader.includes("non-equipment artifact") && leader.includes("non-aura enchantment");
  const cheat = /reveal cards.*creature card|creature card.*onto the battlefield/.test(leader);
  function fit(c: Piece) {
    if (c.land) return "";
    if (leader.includes("keyword counter") && !/Creature/.test(c.typeLine)) return "";
    if (
      animate &&
      (c.mv ?? 0) >= 4 &&
      /Artifact|Enchantment/.test(c.typeLine) &&
      !/Equipment|Aura/.test(c.typeLine)
    )
      return "Animated permanents";
    if (cheat && /sacrifice (?:a |another )?(?:permanent|creature):/i.test(c.oracleText))
      return "Sacrifice outlet";
    if (cheat && /Creature/.test(c.typeLine) && (c.mv ?? 0) >= 6) return "Large creature payoff";
    if (
      tribe &&
      (subs(c).includes(tribe[0]) ||
        c.oracleText.includes(tribe[0]) ||
        /choose a creature type|chosen type|changeling/i.test(c.oracleText))
    )
      return tribe[0] + " support";
    return active.find(([, , match]) => match.test(c.oracleText + " " + c.typeLine))?.[0] ?? "";
  }
  const themes = [
    ...(animate ? ["Animated permanents"] : []),
    ...(cheat ? ["Large creature payoff"] : []),
    ...(tribe ? [tribe[0] + " support"] : []),
    ...active.map(([name]) => name),
  ];
  return { fit, themes, cheat };
}
export function cornerstone(c: Piece) {
  return /(?:pay|lose) \d{2,} life|your opponents can.t cast|you can.t lose|players can.t|your life total can.t change|can.t be countered|creatures you control get \+|draw a card for each|draw cards equal|put [^.]*into your graveyard|put [^.]*into your hand and the rest into your graveyard|whenever [^.]*deals combat damage[^.]*draw a card|whenever a creature you control with power|creatures you control (?:have|get)|whenever [^.]*enters under your control[^.]*draw a card|move all counters|put those counters|mana of any color|creatures you control have indestructible|without paying|gains haste and gets|tap a land for mana|shares a creature type|whenever an opponent draws|put all creature cards|put all .* onto the battlefield|for each permanent destroyed|draws cards equal|whenever an opponent loses life|each player returns|each player puts|creatures? (?:you control )?from (?:their|your) graveyard|twice its power|double its power|put a creature card from your hand|rather than pay|search your library for [^.]*card[^.]*into your hand|creatures you control have haste|creatures you control gain haste|deals [^.]*damage to each creature|return all [^.]*from [^.]*graveyard|you win the game|loses the game|additional combat phase|search your library for (?:a card|up to [^.]*creature cards)|creatures you control get [^.]*(?:trample|haste)|double (?:the|that)|twice that many|an additional time|each opponent loses|damage.*each opponent|destroy all|exile all/i.test(
    c.oracleText,
  );
}
