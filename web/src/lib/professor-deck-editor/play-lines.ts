import type { Piece } from "./workshop";

export type Line = { key: string; label: string; question: string };
// Actions that broad role counts tend to conflate. Each entry describes a
// condition to check at the table, never a guarantee that the line resolves.
export function playLines(cards: Piece[]) {
  const leader = cards.filter((c) => c.isCommander);
  const text = leader.map((c) => c.oracleText).join(" ");
  const expensive = leader.some((c) => (c.mv ?? 0) >= 6);
  const attacks = /attack|combat damage|equipped|double strike|trample/i.test(text);
  const death = /dies|die\b|sacrifice|graveyard/i.test(text);
  const repeats = /offspring|blink|exile.*return|return .*battlefield|copy .*creature/i.test(text);
  const needsEvasion =
    /ninjutsu|unblocked attacker/i.test(text) ||
    cards.filter((c) => /\bninjutsu\b/i.test(c.oracleText)).length >= 4;
  const nonlegendaryCopy = /copy of target nonlegendary creature you control/i.test(text);
  const tapOutlets = cards.filter((c) =>
    /\bcrew \d|\bconvoke\b|tap (?:an?|another|two|three|any number of) untapped creatures? you control/i.test(
      c.oracleText,
    ),
  );
  const casting = /attacking.*copy|cast a spell .*attacking/i.test(text);
  const artifactCount = cards.filter(
    (c) =>
      /Artifact/.test(c.typeLine) || /investigate|create [^.]*\b(?:treasure|clue|food)\b/i.test(c.oracleText),
  ).length;
  const treasure = cards.filter((c) => /create [^.]*\btoken|investigate|amass/i.test(c.oracleText)).length;
  const cache = new Map<Piece, Line[]>();
  function lines(c: Piece) {
    const existing = cache.get(c);
    if (existing) return existing;
    const t = c.oracleText.replace(/\([^()]*\)/g, ""),
      out: Line[] = [];
    function add(key: string, label: string, question: string) {
      out.push({ key, label, question });
    }
    if (!c.land) {
      // A keyword granted to a target or a poison sorcery is not an early attacker.
      if (
        /creature[^.,\n]*with deathtouch deals combat damage/i.test(text) &&
        /\bCreature\b/.test(c.typeLine) &&
        (c.mv ?? 9) <= 2 &&
        /(?:^|, )deathtouch\b/im.test(t)
      )
        add(
          "earlyDeathtouch",
          "Early deathtouch attacker",
          "Can you still land a deathtouch creature before your commander and attack with it next turn?",
        );
      if (
        needsEvasion &&
        /\bCreature\b/.test(c.typeLine) &&
        (c.mv ?? 9) <= 2 &&
        /(?:^|, )(?:flying|shadow|menace)\b|this creature can.t be blocked/im.test(t)
      )
        add(
          "earlyEvasion",
          "Early evasive attacker",
          "Which cheap creature can attack unblocked to enable ninjutsu?",
        );
      if (/creatures you control[^.]*get \+X\/\+X[^.]*number of creatures you control/i.test(t))
        add(
          "teamFinish",
          "Scaling team finisher",
          "Can a wide board still threaten lethal damage in one combat?",
        );
      if (/each player exiles all [^.]*cards from their graveyard[^.]*battlefield/i.test(t))
        add("rebuild", "Board recovery", "Can you still return the lost permanents after a wipe?");
      if (
        /life your opponents lost|opponents? (?:has |have )?lost life/i.test(text) &&
        (c.mv ?? 9) <= 2 &&
        /\{T\}: [^.]*deals? \d+ damage to each (?:opponent|player)/i.test(t)
      )
        add(
          "tablePing",
          "Repeatable table damage",
          "How will you enable the commander's life-loss payoff before blockers get through?",
        );
      if (/exile (?:target card from a |all cards from |target player.s |each opponent.s )[^.]*graveyards?/i.test(t))
        add(
          "exileYard",
          "Graveyard disruption",
          "Do you still have a way to interrupt an opponent's graveyard engine?",
        );
      const burst = t.match(/\{T\}: Add ((?:\{[WUBRGC\d]+\})+)/i)?.[1];
      const extra = burst
        ? Array.from(burst.matchAll(/\{(\w+)\}/g)).reduce((v, m) => v + (Number(m[1]) || 1), 0)
        : 0;
      if (/sacrifice [^.:]+: add /i.test(t))
        add(
          "sacMana",
          "Sacrifice for mana",
          "Can you still turn an expendable creature into mana in response to removal?",
        );
      if (/when [^.,]* enters[^.]*return target card from your graveyard to your hand/i.test(t))
        add(
          "entryRecovery",
          "Immediate recovery",
          "Do you have to pay an additional activation to get the card back?",
        );
      if (/return target card from your graveyard to your hand/i.test(t))
        add("regrow", "Unrestricted recovery", "Can you recover a spent tutor or key noncreature card?");
      if (/creatures you control [^.]*can.t be blocked/i.test(t))
        add(
          "evasion",
          "Unblockable attacks",
          "When can you pump after blockers to turn small attackers into a lethal swing?",
        );
      if (
        /spells you cast have improvise|for each nonland card revealed[^.]*add |untap all lands you control|untap (?:up to )?\w+ lands|add [^.]*for each|add an amount of/i.test(
          t,
        )
      )
        add("scale", "Scalable mana", "How much mana do you give up with several permanents in play?");
      if (/whenever [^.]*sacrifices? (?:a|another) permanent/i.test(t))
        add(
          "punish",
          "Sacrifice payoff",
          "What damage or cards do you gain after repeated sacrifice effects?",
        );
      if (
        /\b(?:double strike|trample and lifelink|lifelink and trample)\b/i.test(t) &&
        /Equipment/.test(c.typeLine)
      )
        add(
          "combat",
          "Combat equipment",
          "Can you still push damage through blockers and stabilize your life total?",
        );
      if (/whenever [^.]* dies, [^.]*loses? [^.]*(?:life|damage)/i.test(t))
        add(
          "drain",
          "Death drain",
          "If the board is wiped, how will you still turn dying creatures into damage?",
        );
      if (extra >= 3) {
        add(
          "big",
          "Large mana jump",
          expensive
            ? "Count the mana available for your commander after untapping. Can the replacement still get you there?"
            : "Can you still cast two spells in the same turn?",
        );
      }
      if (
        /search your library for [^.]*\b(?:forest|plains|island|mountain|swamp|land)\b[^.]*battlefield/i.test(
          t,
        )
      )
        add("rampLand", "Permanent land ramp", "After a creature wipe, can you still pay commander tax?");
      if (
        /search [^.]*\b(?:two|three|four|x)\b[^.]*\b(?:forest|land) cards?\b[^.]*put (?:them|those cards|all)[^.]*battlefield/i.test(
          t,
        )
      )
        add("twoLands", "Multiple land drops", "How many lands can you put into play before the next turn?");
      if (/(?:equipped creature|creatures you control|target creature)[^.]*\bhaste\b/i.test(t))
        add(
          "haste",
          "Immediate attack",
          attacks
            ? "If you recast your commander, can it attack before the next removal window?"
            : "Can a newly cast threat still attack or tap this turn?",
        );
      if (/equipped creature has [^.]*(shroud|hexproof|indestructible)/i.test(t))
        add(
          "gear",
          "Reusable protection",
          "After the first removal spell, can you protect a second threat without another card?",
        );
      if (
        /creatures you control gain [^.]*indestructible|permanents you control gain|any number of (?:other )?target [^.]*phase out/i.test(
          t,
        )
      )
        add(
          "shield",
          "Board protection",
          "Can you hold up protection for multiple permanents through a wipe?",
        );
      if (
        /(?:each|all) (?:\w+ ){0,3}creatures?\b/i.test(t) &&
        /destroy all|exile all|damage to each|return all|each [^.]*gets? -/i.test(t)
      )
        add(
          "wipe",
          "Board reset",
          "Three opponents are ahead on creatures. Can you still clear multiple attackers?",
        );
      if (
        /(?:exile|destroy) (?:another |up to \w+ )?target (?:nonland )?(?:artifact|permanent|creature or artifact)|owner of target permanent|return target (?:nonland )?(?:artifact|permanent) to/i.test(
          t,
        )
      )
        add("artifact", "Artifact answer", "If a hate artifact shuts off your engine, how do you remove it?");
      if (
        /(?:exile|destroy) (?:another )?target (?:nonland )?(?:enchantment|permanent|artifact or enchantment)|owner of target permanent/i.test(
          t,
        )
      )
        add("enchantment", "Enchantment answer", "How do you get out from under a tax enchantment?");
      if (/counter target [^.]*spell/i.test(t))
        add("stack", "Stack interaction", "What if you need to stop the spell before it resolves?");
      if (/(?:whenever|at the beginning)[^.]*draw (?:a|two|three|that many) cards?/i.test(t))
        add(
          "engine",
          "Repeatable draw",
          "Can you refill again on the next turn without spending another card?",
        );
      if (/draw (?:three|four|five|seven|x) cards|draw cards equal|draw a card for each/i.test(t))
        add("refill", "Large refill", "After emptying your hand, how many new cards can you actually see?");
      if (/(?:sacrifice (?:another|a) (?:creature|permanent)):/i.test(t) && !/\{T\}[^:]*sacrifice/i.test(t))
        add("outlet", "Sacrifice outlet", "Can you sacrifice a creature in response to exile removal?");
      if (
        /return (?:any number|all|each) [^.]*graveyard[^.]*battlefield/i.test(t) ||
        /whenever [^.]*dies[^.]*return [^.]*battlefield/i.test(t)
      )
        add("rebuild", "Board recovery", "After a wipe, how will you bring the board back?");
      if (/when [^.,]* dies,/i.test(t) && death)
        add("last", "Personal death trigger", "Does the creature still pay you back when it dies itself?");
      if (/create (?:three|four|five|six|seven|eight|nine|ten|x) [^.]*creature tokens? with flying/i.test(t))
        add("flyingArmy","Evasive token army","What can still generate an aerial clock against stalled boards?");
      if (/search your library for [^.]*creature card[^.]*onto the battlefield/i.test(t))
        add("creatureTutor","Creature deployment from the library","How do you put a key creature into play from your library?");
      if (/\bInstant\b/i.test(c.typeLine) && /search your library for [^.]*creature card[^.]*onto the battlefield/i.test(t))
        add("instantTutor","Instant creature deployment","Which card can still put the right creature directly into play in response to a threat?");
      if (/search(?:es)? (?:your|their) library for a card/i.test(t))
        add("tutor", "Flexible search", "How do you find the right piece at the right time?");
      if (/draw x cards/i.test(t) && /commander/i.test(t) && expensive)
        add(
          "commandDraw",
          "Commander-sized refill",
          "Can the replacement refill your hand without waiting to deal combat damage?",
        );
      if (death && /(?:when|whenever) [^.]*\bdies\b/i.test(t))
        add("death", "Death payoff", "What benefit do you get when a creature dies and comes back?");
      if (repeats && /Creature/.test(c.typeLine) && /when [^.\n]* enters\b/i.test(t))
        add(
          "repeat",
          "Reusable entry effect",
          "What happens when your commander copies or returns this creature?",
        );
      if (casting && /flash\b|as though [^.]*flash|flashback/i.test(t))
        add(
          "window",
          "Combat casting",
          "Can you still cast the spell during combat while your commander is attacking?",
        );
      if (
        /opponents can.t cast|creatures can.t attack you|creatures your opponents control enter tapped/i.test(
          t,
        )
      )
        add("defense", "Defensive restriction", "Can you survive a full turn cycle against a faster board?");
      if (expensive && /cost [^.]*less to cast|mana of any color/i.test(t))
        add(
          "fixing",
          "Commander setup",
          "Do you still have both the colors and the mana to recast your commander?",
        );
    }
    cache.set(c, out);
    return out;
  }
  const counts = new Map<string, number>();
  for (const c of cards.filter((c) => !c.isCommander))
    for (const l of lines(c)) counts.set(l.key, (counts.get(l.key) ?? 0) + c.quantity);
  function lost(a: Piece, b: Piece) {
    const retained = new Set(lines(b).map((l) => l.key));
    return lines(a).filter((l) => !retained.has(l.key));
  }
  function risks(a: Piece, b: Piece) {
    return lost(a, b).filter(
      (l) =>
        [
          "earlyDeathtouch",
          "earlyEvasion",
          "teamFinish",
          "tablePing",
          "drain",
          "scale",
          "combat",
          "punish",
          "evasion",
          "entryRecovery",
          "sacMana",
          "regrow",
          "rebuild",
          "last",
          "commandDraw",
          "tutor",
          "instantTutor",
          "creatureTutor",
          "flyingArmy",
          "big",
          "twoLands",
          "gear",
          "wipe",
          "shield",
          "refill",
          "outlet",
          "engine",
          "defense",
          "death",
          "window",
        ].includes(l.key) ||
        (l.key === "repeat" && death) ||
        (l.key === "haste" && attacks) ||
        (l.key === "rampLand" && expensive) ||
        (counts.get(l.key) ?? 0) <= 2,
    );
  }
  function caution(c: Piece) {
    if (
      nonlegendaryCopy &&
      /\bLegendary\b/.test(c.typeLine.split("//")[0]) &&
      /\bCreature\b/.test(c.typeLine.split("//")[0])
    )
      return "Your commander can only copy a nonlegendary creature you control. This legendary creature cannot be the target.";
    if (/\bpopulate\b/i.test(c.oracleText))return "Populate needs a creature token when the spell resolves. Check which token you can copy and what the removal half would do alone.";
    if (/untap fifteen tapped creatures you control/i.test(c.oracleText))
      return (
        "You need fifteen tapped creatures and five white mana. Vigilance keeps attackers untapped. " +
        (tapOutlets.length
          ? "Check whether " + tapOutlets[0].name + " lets you tap enough creatures before activation."
          : "Token count alone does not pay the cost.")
      );
    return "";
  }
  function unsupported(c: Piece) {
    const t = c.oracleText;
    const warning = caution(c);
    if (warning && !/\bpopulate\b/i.test(t) && (nonlegendaryCopy || !tapOutlets.length)) return warning;
    if (
      /search your library for [^.]*basic land cards?/i.test(t) &&
      cards.filter((v) => v.land && /Basic Land/.test(v.typeLine)).reduce((n, v) => n + v.quantity, 0) <
        (/two basic land cards/i.test(t) ? 5 : 3)
    )
      return "Too few basic lands remain as search targets.";
    if (
      /power [4-9] or greater enters/i.test(t) &&
      cards.filter((v) => /Creature/.test(v.typeLine) && v.power != null && v.power >= 4).length < 12
    )
      return "Too few creatures enter with enough printed power to draw reliably.";
    if (/if you created a token this turn/i.test(t) && treasure < 9)
      return "Too few ways to make a token on demand.";
    if (
      /sacrifice an artifact/i.test(t) &&
      /return target artifact card/i.test(t) &&
      !/artifact|clue|treasure/i.test(text)
    )
      return "Multiple modes depend on repeatable artifact fodder.";
    if (/sacrifice an artifact/i.test(t) && artifactCount < 10) return "Few expendable artifacts.";
    if (
      /only to cast [^.]*creature spells of the chosen type/i.test(t) &&
      cards.filter((v) => /Creature/.test(v.typeLine)).length < 20
    )
      return "Few creatures for this restricted mana.";
    if (/spells you cast cost \{1\} less/i.test(t)) {
      const k = t.match(/\b(white|blue|black|red|green) spells you cast cost/i)?.[1]?.toLowerCase();
      const symbol =
        k && ({ white: "W", blue: "U", black: "B", red: "R", green: "G" } as Record<string, string>)[k];
      if (
        symbol &&
        cards.filter((x) => x.manaCost?.includes("{" + symbol + "}") && /\{[1-9]/.test(x.manaCost)).length <
          14
      )
        return "Too few eligible spells benefit from the discount.";
    }
    return "";
  }
  return { lines, lost, risks, counts, unsupported, caution };
}
