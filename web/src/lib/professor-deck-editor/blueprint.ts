import type { Piece } from "./workshop";
type Face = Pick<Piece, "typeLine" | "oracleText" | "mv">;
type Test = (c: Face) => boolean;
const type = (c: Face) => c.typeLine.split("//")[0];
const rules = (c: Face) => c.oracleText.replace(/\([^()]*\)/g, "");
const creature = (c: Face) => /\bCreature\b/.test(type(c));
const entry = (c: Face) =>
  creature(c) && /when (?:this creature|this permanent|[^,\n]{1,65}) enters,/i.test(rules(c));
const aura = (c: Face) =>
  /\bAura\b/.test(type(c)) &&
  /enchant (?:a )?(?:creature|permanent|artifact or creature)/i.test(rules(c)) &&
  !/opponent controls|can't attack|can't block|loses all (?:other )?abilities|gets? -\d/i.test(rules(c));
const removal = /destroy target|exile target|return target .*owner|counter target/i;
const token = (c: Face) => /create [^.\n]*creature tokens?/i.test(rules(c));
export function blueprint(cards: Piece[]) {
  const leader = cards.find((c) => c.isCommander);
  const text = leader ? rules(leader) : "";
  const focus = cards
    .filter((c) => !c.isCommander && !c.land)
    .map(rules)
    .join("\n");
  const all = text + "\n" + focus;
  const goals: { label: string; goal: number; test: Test; why: string }[] = [];
  function need(label: string, goal: number, test: Test, why: string) {
    goals.push({ label, goal, test, why });
  }
  // Demand an explicit rules reference. A creature type in the name alone is weak evidence.
  const types = leader?.typeLine.split("//")[0].split("—")[1]?.trim().split(/\s+/) ?? [];
  const family =
    types.find((kind) => {
      if (!/^[A-Za-z-]+$/.test(kind)) return false;
      const plural =
        (
          {
            Elf: "Elves",
            Dwarf: "Dwarves",
            Werewolf: "Werewolves",
            Wolf: "Wolves",
            Mouse: "Mice",
            Ally: "Allies",
            Faerie: "Faeries",
          } as Record<string, string>
        )[kind] ?? kind + "s";
      return new RegExp(
        "\\b(?:" +
          kind +
          " (?:you |creature|spell|card|permanent|enters|token)|" +
          plural +
          "\\b|(?:another |target |each )" +
          kind +
          "\\b)",
      ).test(text);
    }) ?? "";
  const suits =
    !cards.some((c) => !c.isCommander && /Equipment/.test(type(c))) &&
    (/\bAura\b/i.test(text) || /cast an Aura spell/i.test(focus));
  const gear = /\bEquipment\b/i.test(all) || cards.some((c) => /Equipment/.test(type(c)));
  const spells = /instant or sorcery|magecraft/i.test(text);
  const lands = /additional lands?|landfall|land (?:you control )?enters/i.test(all);
  const blink =
    /exile [^.]*permanents you (?:own and )?control[.,] (?:then )?return|exile [^.]*target creature\. return that card|exile [^.\n]*you control[^.\n]*return|entering causes a triggered ability/i.test(
      all,
    );
  const death = /sacrifice (?:another|a) creature:|whenever [^.\n]*creature [^.\n]*dies/i.test(all);
  const offspring = /offspring/i.test(text);
  const counters = /\+1\/\+1 counters?|proliferate/i.test(all);
  const big = /colorless spells? .*mana value \d or greater/i.test(text);
  if (family)
    need(
      family + " creatures",
      24,
      (c) => creature(c) && type(c).split("—")[1]?.trim().split(/\s+/).includes(family) === true,
      "Develop a board before committing tribal payoffs.",
    );
  if (/create [^.]*creature tokens?/i.test(text) && family)
    need(
      "Team finishers",
      4,
      (c) =>
        /creatures you control (?:get|gain)|whenever [^.]*creatures? [^.,]*enter[^.]*damage|whenever [^.]*creature enters[^.]*loses|creatures you control have haste/i.test(
          rules(c),
        ),
      "Turn a wide board into damage, even when your opponents have blockers.",
    );
  if (suits)
    need(
      "Creature Auras",
      23,
      aura,
      "Keep a cheap Aura and a way to protect its target. Blinking the target loses the attached Auras.",
    );
  if (gear && !suits)
    need(
      "Equipment",
      17,
      (c) => /\bEquipment\b/.test(type(c)),
      "Budget for both casting and equipping. Start with a cheap carrier.",
    );
  if (
    /cast (?:your first |an? )?enchantment spell|enchantment enters|each enchantment you control/i.test(text)
  )
    need(
      "Enchantments",
      31,
      (c) => /Enchantment/.test(type(c)),
      "Deploy a draw engine before chaining cheap enchantments.",
    );
  if (spells)
    need(
      "Instants and sorceries",
      33,
      (c) => /Instant|Sorcery/.test(type(c)),
      "Save cheap spells for after the engine resolves. Leave mana open to interact.",
    );
  if (big)
    need(
      "Seven-plus mana spells",
      14,
      (c) => (c.mv ?? 0) >= 7,
      "Reserve a payoff to cast from hand after your commander resolves.",
    );
  if (lands)
    need(
      "Extra land access",
      14,
      (c) =>
        /additional land|search your library for [^.]*land|lands? from your graveyard|play lands? from/i.test(
          rules(c),
        ),
      "Hold a second land drop or search effect until your payoff is in play.",
    );
  if (offspring)
    need(
      "Cheap creatures",
      20,
      (c) => creature(c) && (c.mv ?? 9) <= 3 && !/Legendary/.test(type(c)),
      "Reserve two extra mana for offspring. Copy an entry trigger when possible.",
    );
  if (blink || offspring)
    need(
      "Creature entry triggers",
      offspring ? 13 : 20,
      entry,
      "Reuse a draw or removal trigger. Check that its targets will still be legal.",
    );
  if (death && !family)
    need(
      "Sacrifice resources",
      12,
      (c) => token(c) || /return [^.\n]*from your graveyard to the battlefield/i.test(rules(c)),
      "Feed the outlet with tokens or recurring creatures. Keep the payoff alive.",
    );
  if (counters && !death && !family)
    need(
      "Counter support",
      19,
      (c) => /\+1\/\+1 counter|proliferate/i.test(rules(c)),
      "Put counters on several permanents before multiplying them.",
    );
  if (gear && !suits)
    need(
      "Cheap carriers",
      14,
      (c) => creature(c) && (c.mv ?? 9) <= 3,
      "Use a spare creature to rebuild after removal.",
    );
  const compatible = (p: Piece, colors: string[]) => {
    const t = rules(p),
      cost = p.manaCost ?? "";
    if (
      /search your library for [^.]*snow land|snow permanent|spend only snow/i.test(t) &&
      !/snow/i.test(all)
    )
      return false;
    if (!/discard|cycle a card/i.test(all) && /whenever you discard|only if you discarded/i.test(t))
      return false;
    if (!/treasure|food|clue|investigate/i.test(all) && /would create [^.]*clue/i.test(t)) return false;
    if (!gear && /search your library for [^.]*equipment card/i.test(t)) return false;
    if (!lands && /as an additional cost [^.]*sacrifice a land/i.test(t)) return false;
    if (
      big &&
      (/\{X\}/.test(cost) ||
        /equip \{[4-9]\}|whenever a permanent you control enters tapped|tap an untapped creature you control: add/i.test(
          t,
        ))
    )
      return false;
    if (
      !gear &&
      /Equipment/.test(type(p)) &&
      !/hexproof|shroud|haste|indestructible|draw|search your library for a basic land/i.test(t)
    )
      return false;
    if (
      colors.length >= 4 &&
      (["W", "U", "B", "R", "G"].some((k) => cost.split("{" + k + "}").length > 3) ||
        (cost.match(/\{[WUBRG]\}/g)?.length ?? 0) >= 5)
    )
      return false;
    if (
      !family &&
      !/vampire/i.test(focus) &&
      /Vampire you control attacks|other vampire|each vampire/i.test(t)
    )
      return false;
    if (!counters && !/counter/i.test(text) && /if one or more \+1\/\+1 counters/i.test(t)) return false;
    if (!spells && !/instant or sorcery/i.test(focus) && /whenever you cast an instant or sorcery/i.test(t))
      return false;
    const discount = t.match(/^(White|Blue|Black|Red|Green) spells you cast cost/im);
    const specific = t.match(
      /(?:activate only if you control (?:a|an) )([A-Z][a-z]+)|^([A-Z][a-z]+) spells you cast cost/m,
    );
    const req = specific?.[1] ?? specific?.[2];
    if (
      req &&
      req !== family &&
      !/^(?:White|Blue|Black|Red|Green|Creature|Artifact|Instant|Sorcery|Enchantment|Equipment|Aura|Colorless|Noncreature|Legendary)$/.test(
        req,
      ) &&
      !text.includes(req)
    )
      return false;
    if (req === "Colorless" && colors.length && !/colorless spell/i.test(text)) return false;
    if (req === "Artifact" && !gear && !/artifact/i.test(text)) return false;
    if (req === "Creature" && spells) return false;
    if (req === "Enchantment" && !suits && !/enchantment/i.test(text)) return false;
    if (
      discount &&
      !colors.includes("WUBRG"["white blue black red green".split(" ").indexOf(discount[1].toLowerCase())])
    )
      return false;
    if (!colors.length && /activate only if|mana of any color in your commander/i.test(t)) return false;
    if (
      !colors.length &&
      /commander.s color identity|search your library for (?:a |up to two )?(?:basic )?(?:Forest|Plains|Island|Swamp|Mountain)/i.test(
        t,
      )
    )
      return false;
    if (colors.length && /\{C\}/.test(cost)) return false;
    if (suits && /exile target creature you control[^.]*return|equipped creature has [^.\n]*shroud/i.test(t))
      return false;
    if (!/discard/i.test(all) && /whenever an opponent discards/i.test(t)) return false;
    if (
      !/gain [^.\n]*life/i.test(focus) &&
      !/whenever you gain life/i.test(text) &&
      /whenever you gain life/i.test(t)
    )
      return false;
    if (!/poison|infect\b|toxic \d/i.test(all) && /poison counter|\binfect\b|toxic \d/i.test(t)) return false;
    if (!counters && /proliferate|if it had counters on it/i.test(t)) return false;
    if (!/mill|library has no cards|empty library/i.test(all) && /you win the game/i.test(t)) return false;
    if (!lands && /sacrifice a land: you gain/i.test(t)) return false;
    if (!death && !family && !offspring && /sacrifice (?:another|a) creature:/i.test(t)) return false;
    if (!/token/i.test(all) && /only if you created a token/i.test(t)) return false;
    if (!/artifact/i.test(all) && !big && /metalcraft|affinity for artifacts/i.test(t)) return false;
    if (!/goblin/i.test(text) && /number of goblins|search your library for a goblin/i.test(t)) return false;
    if (
      !family &&
      !/Vampire/i.test(focus) &&
      /vampires you control|untapped vampires|five or more vampires/i.test(t)
    )
      return false;
    return true;
  };
  function bonus(p: Piece) {
    const t = rules(p);
    let n = 0;
    if (goals.some((g) => g.test(p))) n += 6;
    if (spells && /Instant|Sorcery/.test(type(p)) && /draw|look at the top|scry/i.test(t)) n += 4;
    if ((suits || gear) && /attach|equipped creature|aura|enchanted creature/i.test(t)) n += 4;
    if (family && /creatures you control (?:get|gain)|whenever [^.]*creature [^.]*enter[^.]*damage/i.test(t))
      n += 6;
    if (offspring && entry(p) && !type(p).includes("Legendary")) n += 6;
    if (lands && /landfall|whenever a land/i.test(t)) n += 6;
    if (death && /whenever [^.\n]*dies|whenever you sacrifice/i.test(t)) n += 5;
    if (family && t.includes(family) && !removal.test(t)) n += 3;
    if (
      !p.peer?.direct &&
      !goals.some((g) => g.test(p)) &&
      /\{X\}|sacrifice [^.\n]*:|imprint|protection from a color/i.test(t + p.manaCost)
    )
      n -= 5;
    return n;
  }
  return { goals, compatible, bonus, lands, big, spells, family, suits, gear, offspring, blink };
}
