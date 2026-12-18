import type { DeckMapCard } from "./deck-links";

// A relationship is a resource moving through a specific clause. Matching two unrelated
// abilities on the same card is insufficient to infer a causal chain.
const kinds = [
  "landfall",
  "creature entry",
  "artifact entry",
  "card draw",
  "life gain",
  "creature death",
  "sacrifice",
  "discard",
  "counter placement",
  "spell cast",
  "token creation",
  "attack",
  "equipment",
  "enchantment cast",
  "graveyard",
  "combat damage",
] as const;
export type Signal = (typeof kinds)[number] | "blink" | `death of ${string}` | `entry of ${string}`;
type Rule = { kind: Signal; trigger: RegExp; producer: RegExp; tip: string };
const rules: Rule[] = [
  {
    kind: "landfall",
    trigger: /\ba land (?:you control enters|enters (?:the battlefield )?under your control)/,
    producer:
      /\b(?:put|search)[^.\n]*\b(?:land|forest|plains|mountain|island|swamp) cards?[^.\n]*onto the battlefield|\bplay (?:an additional|two additional) lands?/,
    tip: "Check that a legal land is available. An extra land play still needs a land.",
  },
  {
    kind: "creature entry",
    trigger:
      /\b(?:a|another|one or more) creatures?(?: you control)? enters?(?: the battlefield)?(?: under your control)?$/,
    producer: /\bcreate[s]? [^.\n]*creature tokens?\b|return [^.\n]*creature card[^.\n]*to the battlefield/,
    tip: "The payoff must be in play before the creature enters. Check once-per-turn limits.",
  },
  {
    kind: "artifact entry",
    trigger:
      /\b(?:an|another|one or more) artifacts?(?: you control)? enters?(?: the battlefield)?(?: under your control)?$/,
    producer: /\b(?:create [^.\n]*(?:treasure|food|blood|clue|artifact) tokens?|investigate)\b/,
    tip: "Artifact tokens enter the battlefield. They were never cast.",
  },
  {
    kind: "card draw",
    trigger: /\byou draw (?:a card|your second card|one or more cards)/,
    producer: /\bdraw (?:a|two|three|four|that many|x|\d+) cards?\b/,
    tip: "Count draws individually and check any second-card requirement. Putting a card into hand is different.",
  },
  {
    kind: "life gain",
    trigger: /\byou gain life\b/,
    producer: /\b(?:you )?gain (?:\d+|x|that much) life\b/,
    tip: "One gain event may give several life but still trigger only once.",
  },
  {
    kind: "creature death",
    trigger: /\b(?:another |a |one or more )creatures?(?: you control)? (?:dies|die)\b/,
    producer: /\bsacrifice (?:a|another|one or more) creatures?\b/,
    tip: "Supply a creature to sacrifice. An exile replacement can stop the death trigger.",
  },
  {
    kind: "sacrifice",
    trigger: /\byou sacrifice (?:a|another|one or more) permanents?\b/,
    producer: /\bsacrifice (?:an?|another|this) (?:creature|artifact|permanent|land|token)\b/,
    tip: "Sacrifice the permanent yourself. Destruction alone will not work.",
  },
  {
    kind: "discard",
    trigger: /\byou discard (?:a|one or more) cards?\b/,
    producer: /\bdiscard (?:a|two|three|your hand|one or more)\b/,
    tip: "You need a card to discard. Milling does not count.",
  },
  {
    kind: "counter placement",
    trigger: /\+1\/\+1 counters? (?:is|are) put on/,
    producer: /\bput [^.\n]*\+1\/\+1 counters?\b/,
    tip: "Check which creature receives the counter. Several counters can be a single event.",
  },
  {
    kind: "spell cast",
    trigger: /you cast (?:or copy )?an instant or sorcery spell/,
    producer: /\bcast an instant or sorcery spell\b/,
    tip: "Pay the cost of the spell. Copies normally are not cast.",
  },
  {
    kind: "token creation",
    trigger: /\byou create (?:a token|one or more tokens)\b/,
    producer: /\bcreate [^.\n]*tokens?\b|\binvestigate\b/,
    tip: "Check token type restrictions and whether the ability counts batches.",
  },
  {
    kind: "attack",
    trigger: /\b(?:you attack|a creature you control attacks)\b/,
    producer: /\badditional combat phase\b/,
    tip: "Declare attackers. A creature entering already attacking does not trigger an attack.",
  },
  {
    kind: "equipment",
    trigger: /\ban equipment becomes attached/,
    producer: /attach (?:target |an? )?equipment/,
    tip: "Check equip costs and sorcery timing.",
  },
  {
    kind: "enchantment cast",
    trigger: /\byou cast an enchantment spell/,
    producer: /\bcast an enchantment spell/,
    tip: "Cast it as a spell. Putting it into play does not trigger this.",
  },
  {
    kind: "graveyard",
    trigger: /\b(?:one or more )?cards? (?:is|are) put into your graveyard from your library/,
    producer: /\b(?:you )?mill (?:a|two|three|four|five|x|\d+) cards?\b/,
    tip: "Mill yourself and check for graveyard replacement effects.",
  },
  {
    kind: "combat damage",
    trigger: /\b(?:a creature|one or more creatures) you control deals? combat damage to a player/,
    producer: /creatures you control can.t be blocked/,
    tip: "You still need an attacker and a successful combat damage step.",
  },
];
export type Relay = { input: Signal; output: Signal; clause: string };
export type Profile = {
  name: string;
  needsPositivePower?: boolean;
  canTargetOther: boolean;
  makes: Set<Signal>;
  uses: Set<Signal>;
  relays: Relay[];
};
export function profile(c: DeckMapCard): Profile {
  const makes = new Set<Signal>(),
    uses = new Set<Signal>(),
    relays: Relay[] = [];
  const type = c.typeLine.split("//")[0].split("—")[0];
  if (/\bCreature\b/.test(type)) {
    makes.add("creature entry");
    for (const sub of c.typeLine.split("//")[0].split("—")[1]?.trim().split(/\s+/) ?? [])
      makes.add(`entry of ${sub.toLowerCase()}`);
  }
  if (/\bAura\b/.test(c.typeLine.split("//")[0])) makes.add("entry of aura");
  if (/\bLand\b/.test(type)) {
    makes.add("landfall");
    for (const sub of c.typeLine.split("—")[1]?.trim().split(/\s+/) ?? [])
      makes.add(`entry of ${sub.toLowerCase()}`);
  }
  if (/\bArtifact\b/.test(type)) makes.add("artifact entry");
  if (/\b(?:Instant|Sorcery)\b/.test(type)) makes.add("spell cast");
  if (/\bEnchantment\b/.test(type)) makes.add("enchantment cast");
  if (/\bEquipment\b/.test(c.typeLine)) makes.add("equipment");
  const text = c.oracleText
    .replace(/\([^()]*\)/g, "")
    .split("\n//\n")[0]
    .toLowerCase();
  for (const line of text.split("\n")) {
    if (/only during an opponent|only on an opponent/.test(text) && /additional combat/.test(line)) continue;
    if (
      /exile [^.]*?(?:creature|permanent|artifact)[^.]*[,.] (?:then )?return [^.]*battlefield/.test(line) &&
      !/opponent controls|until .* leaves/.test(line)
    )
      makes.add("blink");
    if (
      !/^(?:Instant|Sorcery|Land)/.test(type) &&
      /^when (?:this (?:creature|artifact|enchantment|permanent)|[^,]+) enters,/.test(line)
    )
      uses.add("blink");
    const sacrifice = line.match(/sacrifice (?:another|an?) ([a-z-]+):/);
    if (
      sacrifice &&
      !["token", "land", "artifact", "creature", "enchantment", "permanent"].includes(sacrifice[1])
    )
      makes.add(`death of ${sacrifice[1]}`);
    const death = line.match(/whenever (?:[^,]* or )?(?:another|an?) ([a-z-]+) you control dies,/);
    if (death && death[1] !== "creature") uses.add(`death of ${death[1]}`);
    const entry = line.match(/whenever (?:another|an?) (?:nontoken )?([a-z-]+) you control enters,/);
    if (entry && !["creature", "artifact", "permanent", "land", "token"].includes(entry[1]))
      uses.add(`entry of ${entry[1]}`);
    const parts = line.match(/\bwhenever ([^,.\n]+),\s*([^\n]+)/);
    const effect = (parts?.[2] ?? line.replace(/^(?:.*?— )?(?:if|when|whenever)\b[^,]*,/, "")).replace(
      /\b(?:each player|target player|target opponent|an opponent|that player|they|opponents?) (?:may )?[^.,\n]*/g,
      "",
    );
    const outputs = rules.filter((r) => r.producer.test(effect));
    for (const r of outputs) makes.add(r.kind);
    if (
      !parts ||
      /^(?:if |unless |you may pay )/.test(parts[2]) ||
      /opponent|an? [a-z]+ you don.t control|this ability triggers only if/.test(parts[1])
    )
      continue;
    for (const r of rules)
      if (r.trigger.test(parts[1])) {
        uses.add(r.kind);
        for (const o of outputs)
          if (
            o.kind !== r.kind &&
            !/instead|unless|you may pay|if you do|you may sacrifice|choose one/.test(effect)
          )
            relays.push({ input: r.kind, output: o.kind, clause: parts[0] });
      }
  }
  return {
    name: c.name,
    needsPositivePower: /deals damage equal to (?:that creature.s|its) power/i.test(text),
    canTargetOther: /counters? on (?:each|target|another|a creature|any number)/i.test(text),
    makes,
    uses,
    relays,
  };
}
export type Story = {
  names: string[];
  title: string;
  steps: string[];
  caveat: string;
  source: "Win line" | "Archive + rules" | "Forge replay" | "Table line" | "Inferred" | "Spellbook" | "Interaction";
};
function deadOutput(r: Relay, to: Profile) {
  return r.output === "creature entry" && to.needsPositivePower && /create [^.]*\b0\/\d+ [^.]*creature token/i.test(r.clause);
}
export function relayStories(cards: DeckMapCard[], priority: string[] = []) {
  const cardFacts = new Map(cards.map((c) => [c.name, c]));
  const level = (name: string) => {
    const t = cardFacts.get(name)?.oracleText ?? "";
    return /: Level [23]/i.test(t) ? " Verify the required Class level on " + name + "." : "";
  };
  const profiles = cards.map(profile),
    stories: (Story & { weight: number })[] = [];
  const title = (s: string) => s[0].toUpperCase() + s.slice(1);
  for (const middle of profiles)
    for (const { input, output, clause } of middle.relays) {
      const starters = profiles.filter(
        (p) => p !== middle && p.makes.has(input) && (input !== "counter placement" || p.canTargetOther),
      );
      const finishers = profiles.filter(
        (p) =>
          p !== middle && !deadOutput({input, output, clause}, p) && p.uses.has(output) && (output !== "counter placement" || middle.canTargetOther),
      );
      for (const first of starters)
        for (const last of finishers) {
          if (first === last) continue;
          const names = [first.name, middle.name, last.name];
          const weight =
            names.filter((n) => priority.includes(n)).length * 4 +
            1 / finishers.length +
            1 / starters.length +
            (first.relays.length ? 1 : 0);
          stories.push({
            names,
            title: title(input) + " into " + output,
            steps: [
              "Set up " +
                middle.name +
                " and " +
                last.name +
                " first. Use " +
                first.name +
                " for " +
                input +
                ".",
              middle.name +
                " can convert " +
                input +
                " into " +
                output +
                ". Check its trigger — “" +
                clause.slice(0, 165) +
                (clause.length > 165 ? "…" : "") +
                "”",
              "That " + output + " can trigger " + last.name + ". Check its conditions before resolving it.",
            ],
            caveat:
              [input, output].map((s) => rules.find((r) => r.kind === s)!.tip).join(" ") +
              names.map(level).join(""),
            source: "Inferred",
            weight,
          });
        }
    }
  const seen = new Set<string>();
  return stories
    .sort((a, b) => b.weight - a.weight)
    .filter((s) => {
      const id = s.names[1] + s.title;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, 12);
}
export function bridges(profiles: Profile[], card: Profile) {
  const out: { from: string; to: string; input: Signal; output: Signal; ability: string }[] = [];
  for (const r of card.relays) {
    const from = profiles.find(
      (c) =>
        c.name !== card.name && c.makes.has(r.input) && (r.input !== "counter placement" || c.canTargetOther),
    );
    const to = profiles.find(
      (c) =>
        c.name !== card.name &&
        c !== from &&
        !deadOutput(r, c) &&
        c.uses.has(r.output) &&
        (r.output !== "counter placement" || card.canTargetOther),
    );
    if (from && to) out.push({ from: from.name, to: to.name, input: r.input, output: r.output, ability: r.clause });
  }
  return out;
}
