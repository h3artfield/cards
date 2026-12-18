type Rules = { name: string; oracleText: string; typeLine: string };

// Teach the visible mechanics, without guessing a board state or a card ruling.
export function readOracle({ name, oracleText, typeLine }: Rules) {
  const front = typeLine.split("//")[0];
  const lines = oracleText
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s && s !== "//");
  if (!lines.length) {
    const colors = ["Plains", "Island", "Swamp", "Mountain", "Forest"].flatMap((t, i) =>
      new RegExp("\\b" + t + "\\b").test(front) ? ["{" + "WUBRG"[i] + "}"] : [],
    );
    if (/\bLand\b/.test(front) && colors.length)
      return (
        "Its basic land type gives it a mana ability. Tap it to add " +
        colors.join(" or ") +
        " to your mana pool."
      );
    return /\bCreature\b/.test(front)
      ? "This creature has no Oracle abilities. Its power is how much combat damage it normally deals. Its toughness is the amount of damage normally needed to destroy it in a turn."
      : "This card has no Oracle rules text. Its card types still determine how you can play it.";
  }
  const notes: string[] = [];
  const t = oracleText.replace(/\([^()]*\)/g, "");
  const trigger = lines
    .map((l) =>
      l.replaceAll(name.split(" // ")[0], "this card").match(/(?:^|— )((?:When(?:ever)?|At) [^,]+), (.+)/i),
    )
    .find(Boolean);
  if (trigger && /another nontoken Dragon .*enters/i.test(trigger[1]) && /copy of it/i.test(trigger[2]))
    notes.push(
      "With this creature already in play, let another nontoken Dragon enter under your control. When the trigger resolves, you get a token copy. Even if that Dragon is legendary, the copy isn’t, so you can keep both.",
    );
  else if (trigger)
    notes.push(
      "Watch for this event — “" +
        trigger[1] +
        "”. " +
        (/^if\b/i.test(trigger[2])
          ? "Check the condition after “if” both when the event happens and again as the ability resolves."
          : "The ability triggers automatically. " +
            (/\byou may\b/i.test(trigger[2])
              ? "“May” makes the effect optional."
              : "No separate activation is needed.")),
    );
  const activated = lines.find((l) =>
    /^(?:\{|[+−-]\d|0: |Sacrifice |Discard |Pay |Remove |Exile |Tap )[^.:]{0,90}: /.test(l),
  );
  if (activated) {
    const [cost, effect] = activated.split(/: (.*)/);
    notes.push(
      (cost === "{T}" ? "Tap this card to activate the ability." : "Pay the cost first — “" + cost + "”.") +
        " The effect is “" +
        effect +
        "”" +
        (/^Add /i.test(effect) && !/\btarget\b/i.test(activated) && cost.includes("{T}")
          ? " This mana ability resolves immediately, without using the stack."
          : " You don’t get the cost back if the ability is countered."),
    );
  }
  const glossary: [RegExp, string][] = [
    [
      /\bnontoken\b[^.]*\btoken (?:that.s|that is) a copy/i,
      "A token copy won’t trigger this ability again because the trigger specifically needs a nontoken.",
    ],
    [
      /\bward\s+(\{[^}]+\})/i,
      "Ward triggers when an opponent targets this permanent with a spell or ability. That spell or ability is countered unless they pay the ward cost.",
    ],
    [
      /\btarget\b/i,
      "Choose targets as you cast the spell or put the ability on the stack. If every target is illegal when it would resolve, none of its effects happen.",
    ],
    [
      /\benters? (?:the battlefield )?tapped/i,
      "It arrives tapped. You normally have to untap it before paying a tap cost.",
    ],
    [
      /\b(?:the )?beginning of (?:your|the|each) end step/i,
      "An end-step trigger checks when that step begins. Arriving later in the step misses that instance.",
    ],
    [
      /\b(?:create|creates) (?:\w+ )*treasure token/i,
      "A regular Treasure can tap and sacrifice itself to give you one mana of any color.",
    ],
    [
      /\b(?:draw|draws) (?:a|two|three|four|\d+) cards?\b/i,
      "Drawing moves a card from the top of your library into your hand. Multiple draws happen one at a time.",
    ],
    [
      /\bscry\s+\d/i,
      "Scry lets you look at that many cards on top of your library. Move any number to the bottom and put the rest back on top in the order you choose.",
    ],
    [/\bflying\b/i, "A flying attacker can normally be blocked only by creatures with flying or reach."],
    [
      /\btrample\b/i,
      "With trample, once you assign lethal damage to all blockers, any remaining damage can go through to what you attacked.",
    ],
    [
      /\bhaste\b/i,
      "Haste lets a creature attack and use its own tap abilities the turn you gain control of it.",
    ],
    [
      /\bindestructible\b/i,
      "Indestructible stops destruction, including lethal damage. It doesn’t stop exile or sacrifice.",
    ],
    [
      /\bhexproof\b/i,
      "Hexproof prevents opponents from targeting what has it. Effects that don’t target can still apply.",
    ],
    [/\bdies\b/i, "A creature dies when it goes from the battlefield to a graveyard. Exile doesn’t count."],
    [
      /\bexile\b/i,
      "Exile is separate from the graveyard. An effect that recovers cards from a graveyard can’t retrieve an exiled card.",
    ],
  ];
  for (const [pattern, note] of glossary) if (pattern.test(t)) notes.push(note);
  if (!notes.length) {
    const action = /\b(?:Instant|Sorcery)\b/i.test(front)
      ? "When the spell resolves, follow its instructions in order. Players normally can’t respond between those instructions."
      : /\bLand\b/.test(front)
        ? "Playing a land doesn’t use the stack. Follow its entry conditions when you play it."
        : "Apply the listed abilities according to their conditions. Static effects normally apply while this permanent is on the battlefield.";
    notes.push(name + " — " + action);
  }
  return notes.slice(0, 3).join("\n\n");
}
