import {countedKinds,countingMatch,variants} from "./creature-language";
import {tokenFacts,tokenEntryReason} from "./token-facts";
export type DeckMapCard = { isCommander?: boolean; mv?: number | null; name: string; oracleText: string; typeLine: string };
export type DeckLink = { from: string; to: string; reason: string; strength: number };

function key(name: string) {
  return name
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(/\s*\/\/\s*/g, " // ")
    .trim()
    .toLowerCase();
}

function uniqueCards(cards: DeckMapCard[]) {
  const unique = new Map<string, DeckMapCard>();
  for (const card of cards) {
    if (typeof card?.name !== "string" || !card.name.trim()) continue;
    const id = key(card.name);
    if (!unique.has(id) || (!unique.get(id)?.oracleText && card.oracleText)) {
      unique.set(id, {
        name: card.name.trim(),
        ...(card.isCommander === true ? { isCommander: true } : {}),
        ...(Number.isFinite(card.mv) ? { mv: card.mv } : {}),
        oracleText: typeof card.oracleText === "string" ? card.oracleText : "",
        typeLine: typeof card.typeLine === "string" ? card.typeLine : "",
      });
    }
  }
  return [...unique.values()];
}

// Match actions to their consumers, not cards that merely mention the same noun.
// Strength orders inferred interactions. It is neither a win rate nor proof of a combo.
const rules: [RegExp, RegExp, string, number][] = [
  [
    /(?:^|\n)(?:other )?(?:attacking )?creatures you control (?:get [+-]\d+\/[+-]\d+ and )?have menace\b/,
    /whenever [^.,]+ deals combat damage to a player/,
    "Menace needs at least two blockers per attacker. Multiple instances of menace on one attacker do not stack.",
    0.84,
  ],
  [
    /(?:^|\n)(?:other )?creatures you control have trample\b/,
    /whenever [^.,]+ deals combat damage to a player/,
    "Trample can carry damage past a blocker if enough power is left to hit the player",
    0.84,
  ],
  [
    /(?:^|\n)creatures can['’]t block\./,
    /whenever [^.,]+ deals combat damage to a player/,
    "No creatures can block. This helps attackers connect but also disables your blockers.",
    0.83,
  ],
  [
    /\b(?:surveil|surveils) (?:\d+|x)\b/,
    /whenever you surveil/,
    "Surveilling can trigger the payoff and stock the graveyard",
    0.96,
  ],
  [
    /\b(?:morph|megamorph|disguise|cloak|manifest)\b/,
    /turn target face-down attacking creature you control face up/,
    "Attack face down, then use the turn-up ability before damage",
    0.96,
  ],
  [
    /\b(?:morph|megamorph|disguise|cloak|manifest)\b/,
    /whenever a permanent you control is turned face up/,
    "Turning a permanent face up can trigger this ability",
    0.93,
  ],
  [
    /\b(?:goad|suspect) (?:target|all|each|another)\b/,
    /creatures an opponent controls deal combat damage to one or more of your opponents/,
    "Redirect combat and draw if opponents damage one another",
    0.88,
  ],
  [
    /\b(?:toxic \d|infect\b|gets? (?:a|one|two) poison counter)/,
    /opponent who has three or more poison counters/,
    "Build toward three poison counters on the same opponent",
    0.93,
  ],
  [
    /\bproliferate\b/,
    /opponent who has three or more poison counters/,
    "Proliferate existing poison counters toward the threshold",
    0.87,
  ],
  [
    /\b(?:sacrifice (?:a|this|another) land|sacrifice this fetchland)\b/,
    /whenever you sacrifice a land/,
    "Sacrificing a land can trigger the life loss",
    0.95,
  ],
  [
    /\bsacrifice (?:a|this|another) land\b/,
    /(?:play|return) [^.]*land[^.]*from your graveyard/,
    "Put a land in the graveyard for reuse",
    0.89,
  ],
  [
    /\bthe ring tempts you\b/,
    /whenever the ring tempts you/,
    "A Ring temptation can trigger the payoff",
    0.95,
  ],
  [
    /\b(?:create [^.]*clue tokens?|investigate)\b/,
    /clues you control become|whenever you sacrifice a clue/,
    "Keep the Clue until its payoff is available",
    0.94,
  ],
  [
    /\bcast-source: (?:instant|sorcery)\b/,
    /cast an instant or sorcery spell from your graveyard/,
    "Reuse a spent spell during your turn if it remains in the graveyard",
    0.85,
  ],
  [
    /\bcast-source: instant\b|\bflash\b/,
    /you cast a spell while [^.]+ is attacking/,
    "Cast in the attack window to copy the spell",
    0.86,
  ],
  [
    /\b(?:can.t be blocked|is unblockable|gains? (?:flying|trample)|equipped creature has (?:flying|trample))\b/,
    /whenever [^.,]+ deals combat damage to a player/,
    "Evasion may help a combat trigger connect if it applies to that attacker",
    0.79,
  ],
  [
    /\b(?:create [^.]*creature tokens?|populate)\b/,
    /tap x untapped tokens you control|copy of target token you control/,
    "Supply a token for copying or tapping",
    0.92,
  ],
  [
    /\b(?:blink-source|flicker-source)\b/,
    /when (?:this creature|this permanent) enters/,
    "Blink a legal nontoken target to reuse its entry effect",
    0.92,
  ],

  [
    /\bcreate\b[^.\n]*creature tokens?\b/,
    /\bsacrifice (?:another|a|one or more) creatures?\b/,
    "Creature tokens can pay the sacrifice cost",
    0.98,
  ],
  [
    /\bcreate\b[^.\n]*creature tokens?\b/,
    /whenever (?:another |a |one or more )creatures?(?: you control)? enters?(?: the battlefield)?(?: under your control)?,/,
    "Creature tokens trigger creature entry",
    0.94,
  ],
  [
    /\bcreate\b[^.\n]*treasure tokens?\b/,
    /\bsacrifice (?:another |a )treasure\b/,
    "Treasure tokens can pay a Treasure sacrifice cost",
    0.97,
  ],
  [
    /\bcreate\b[^.\n]*(?:treasure|clue|food|blood|artifact) tokens?\b|\binvestigate\b/,
    /\bsacrifice (?:another |an )?artifact\b/,
    "Artifact tokens can pay an artifact sacrifice cost",
    0.96,
  ],
  [
    /\bcreate\b[^.\n]*(?:treasure|clue|food|blood|artifact) tokens?\b|\binvestigate\b/,
    /whenever (?:another |an |one or more )artifacts?(?: you control)? enters?(?: the battlefield)?(?: under your control)?,/,
    "Artifact tokens trigger artifact entry",
    0.95,
  ],
  [
    /\bcreate\b[^.\n]*\btokens?\b|\binvestigate\b/,
    /(?:whenever you create|if you would create|if an effect would create)[^.\n]*\btokens?\b/,
    "Creates tokens for a token payoff",
    0.95,
  ],
  [
    /\breturn [^.,\n]*from your graveyard to the battlefield/,
    /sacrifice (?:another|a) creature:/,
    "A returning creature can pay a sacrifice cost again",
    0.95,
  ],
  [
    /\bsacrifice (?:a|another|one or more) creatures?\b/,
    /whenever (?:[^.,\n]+ or )?(?:a |another |one or more )creatures?(?: you control)? dies?\b/,
    "Sacrificing creatures can trigger death abilities",
    0.98,
  ],
  [
    /\bsacrifice (?:an? |another |this )?(?:artifact|creature|permanent|land)\b/,
    /whenever you sacrifice (?:an? |another |one or more )permanents?\b/,
    "Sacrifices a permanent for a sacrifice trigger",
    0.96,
  ],
  [
    /\bgain (?:\d+|x|that much) life\b|\blifelink\b/,
    /whenever you gain life\b/,
    "Life gain can trigger the payoff",
    0.96,
  ],
  [
    /\bsearch your library for [^.\n]*\b(?:lands?|forest|island|swamp|mountain|plains)\b[^.\n]*\bonto the battlefield\b|\b(?:you may |^|: )put (?:an? |up to [\w]+ )?(?:basic )?lands? cards? from your (?:hand|graveyard) onto the battlefield\b|\breturn (?:all|target|up to [\w]+) land cards? from your graveyard to the battlefield\b|\bplay (?:an additional|two additional) lands?\b/,
    /whenever (?:a |another |one or more )lands?(?: you control)? enters?(?: the battlefield)?(?: under your control)?,/,
    "Extra lands entering can trigger landfall",
    0.96,
  ],
  [
    /\bdraw (?:a|two|three|four|x|that many|\d+) cards?\b/,
    /whenever you draw (?:a card|your second card|one or more cards)\b/,
    "Extra draws can trigger a draw ability",
    0.9,
  ],
  [
    /\bmill (?:a|two|three|four|five|x|that many|\d+) cards?\b/,
    /\b(?:return|cast|play)\b[^.\n]*from your graveyard\b/,
    "Self-mill can stock the graveyard for reuse",
    0.83,
  ],
  [
    /\bdiscard (?:a|two|three|your hand|one or more)\b/,
    /\bmadness\b|whenever you discard\b/,
    "Discard enables madness or a discard trigger",
    0.95,
  ],
  [
    /\bput\b[^.\n]*\+1\/\+1 counters?\b/,
    /\bproliferate\b/,
    "Proliferate can increase the added +1/+1 counters",
    0.93,
  ],
  [
    /\bput\b[^.\n]*\+1\/\+1 counters?\b/,
    /(?:whenever|if)[^.\n]*\+1\/\+1 counters? (?:would be|is|are) put\b/,
    "Places +1/+1 counters for a counter payoff",
    0.93,
  ],
  [
    /\bcast-source: (?:instant|sorcery)\b/,
    /whenever you cast (?:or copy )?an instant or sorcery spell\b/,
    "Casting this spell can trigger a spell payoff",
    0.73,
  ],
  [
    /\bcast-source: (?:instant|sorcery|enchantment|planeswalker|artifact)\b/,
    /whenever you cast a noncreature spell\b/,
    "Casting this noncreature spell can trigger the payoff",
    0.68,
  ],
];

// A type-changing effect alone does not establish a legal attacker. For
// opposing static type changes with no dependency, timestamps apply in
// layer 4 (CR 613.1d and 613.7), before any power/toughness adjustment.
function animationLinkReason(oracle: string) {
  if (/^impending \d+/m.test(oracle))
    return "If cast for its impending cost, check time counters and the order of the type-changing effects before attacking.";
  if (/^(?!if |when |whenever |at )[^.:\n"“]*\b(?:isn['’]t|is not|stops being) a creature\b(?! card)/m.test(oracle)) {
    if (/as long as your devotion to [^,]+ is less than/.test(oracle))
      return "Check devotion. Below the threshold, the later type effect wins. A God entering after the animator stays a noncreature.";
    return "A competing type change can prevent animation. Check its condition and effect order before attacking.";
  }
  if (/\bdefender\b|\b(?:can['’]t|cannot) attack\b|\benters(?: the battlefield)? tapped\b/.test(oracle))
    return "A 4/4 on your turn if animated. Haste does not bypass tapping or attack restrictions.";
  return "Can become a hasty 4/4 on your turn. Check that it can attack.";
}

export function deckLinks(cards: DeckMapCard[]): DeckLink[] {
  const nodes = uniqueCards(cards).map(({ name, oracleText, typeLine, mv }) => {
    const text = oracleText.toLowerCase().replace(/\([^()]*\)/g, "");
    const type = typeLine.toLowerCase().split(/—|\/\//)[0];
    const spell = /\b(?:land|creature)\b/.test(type)
      ? ""
      : type.match(/\b(instant|sorcery|enchantment|planeswalker|artifact)\b/)?.[0];
    const actions = text
      .replace(/\b(?:if|when|whenever)\b[^,.\n]*[,.]/g, "")
      .replace(/\b(?:opponents?|target player|that player|they)\s+(?:may )?[^.,\n]*/g, "");
    const subtypes = /\bcreature\b/.test(type)
      ? (typeLine.split("//")[0].split("—")[1]?.trim().split(/\s+/) ?? [])
      : [];
    const blink =
      /exile (?:another )?target (?:nonland )?(?:creature|permanent)[^.]*return [^.]*battlefield/.test(
        actions,
      );
    return {
      name,
      text,
      subtypes,
      typeLine,
      mv,
      source: (blink ? "blink-source " : "") + "cast-source: " + (spell ?? "") + "\n" + actions,
    };
  });
  const pairs = new Map<number, DeckLink>();
  for (const [source, payoff, reason, strength] of rules) {
    const targets = nodes.flatMap((n, i) => (payoff.test(n.text) ? [i] : []));
    if (!targets.length) continue;
    nodes.forEach((node, i) => {
      if (!source.test(node.source)) return;
      for (const j of targets) {
        if (i === j) continue;
        if(reason==="Creature tokens can pay the sacrifice cost"&&/create [^.\n]*\b0\/\d+ [^.\n]*creature tokens?/.test(node.source)&&
          /mills? [^.\n]*power/.test(nodes[j].text))continue;
        if (reason === "Creature tokens trigger creature entry" && /create [^.]*\b0\/\d+ [^.]*creature token/.test(node.source) && /deals damage equal to (?:that creature.s|its) power/.test(nodes[j].text)) continue;
        if (reason === "Creates tokens for a token payoff") {
          const wants =
            nodes[j].text.match(/(?:whenever you create|if you would create|if an effect would create)[^.\n]*?\btokens?\b/)?.[0] ?? "";
          const specific = wants.match(
            /\b(?:treasure|clue|food|blood|creature|squirrel|zombie|soldier|goblin|artifact)\b/g,
          );
          if (
            specific &&
            !specific.some(
              (t) => node.source.includes(t) || (t === "clue" && node.source.includes("investigate")),
            )
          )
            continue;
        }
        const id = i * nodes.length + j;
        if ((pairs.get(id)?.strength ?? 0) < strength) {
          pairs.set(id, { from: node.name, to: nodes[j].name, reason, strength });
        }
      }
    });
  }
  for(const [i,n] of nodes.entries()){
    if(!/if a land entering causes a triggered ability|if a land entering the battlefield causes a triggered ability/.test(n.text))continue;
    for(const [j,t] of nodes.entries())if(i!==j&&/whenever (?:a|another) land you control enters/.test(t.text))
      pairs.set(i*nodes.length+j,{from:n.name,to:t.name,reason:"Each land entering causes the landfall ability to trigger an additional time.",strength:.98});
  }
  // Mill a land or nonland into the graveyard. These triggers depend on
  // what was actually milled and who was targeted, not just mill volume.
  for(const [i,node] of nodes.entries()){
    if(!/\bmills? (?:x|one|a|two|three|four|five|\d+) cards?\b/.test(node.text))continue;
    for(const [j,payoff] of nodes.entries()){
      if(i===j)continue;
      if(/whenever (?:one or more )?nonland cards? (?:are|is) milled/.test(payoff.text))
        pairs.set(i*nodes.length+j,{from:node.name,to:payoff.name,strength:.88,
          reason:"Mill at least one nonland to trigger the payoff"+(payoff.text.includes("only once each turn")?". It can trigger only once each turn.":".")});
      if(/(?:each player|target player|target players|you) (?:each )?mills? /.test(node.text)&&
        /lands? cards? (?:are|is) put into your graveyard from anywhere/.test(payoff.text))
        pairs.set(i*nodes.length+j,{from:node.name,to:payoff.name,strength:.83,
          reason:"Mill yourself and hit a land to trigger this payoff. Milling only an opponent won't do it."});
    }
  }
  const triggers=nodes.flatMap((node,index)=>/whenever [^,.\n]*enters?/.test(node.text)?[index]:[]);
  for(const [i,node] of nodes.entries()){
    const tokens=tokenFacts(node.text);
    if(!tokens.length)continue;
    for(const j of triggers){
      if(i===j)continue;
      const reason=tokenEntryReason(tokens,nodes[j].text);
      if(reason)pairs.set(i*nodes.length+j,{from:node.name,to:nodes[j].name,reason,strength:.95});
    }
  }
  // Cast type, subtype and cost restrictions live outside the trigger clause.
  for (const [j, target] of nodes.entries()) {
    const t = target.text;
    if (
      !/equipment|equipped attacking|legendary spell|multicolored spell|colorless spells|spells you cast have cascade|dinosaur you control enters|offspring|non-equipment artifact|creature cards? in your graveyard has/.test(
        t,
      )
    )
      continue;
    for (const [i, n] of nodes.entries()) {
      if (i === j) continue;
      const previous = pairs.get(i * nodes.length + j);
      if (previous && !/non-equipment artifact and non-aura enchantment/.test(t)) continue;
      const type = n.typeLine.split("//")[0];
      let reason = "";
      if (
        /Equipment/.test(type) &&
        /attach up to one target equipment|each equipped attacking creature|whenever an equipment/.test(t)
      )
        reason = "Attach the Equipment before declaring attackers and check the equip restrictions";
      if (!/Land/.test(type) && /Legendary/.test(type) && /cast a legendary spell from your hand/.test(t))
        reason = "Cast the legendary spell from hand and look for a cheaper legend";
      if (/Sliver/.test(type) && /sliver spells you cast have cascade/.test(t))
        reason = "Cast the Sliver while the cascade ability is active";
      if (/Dinosaur/.test(type) && /dinosaur you control enters/.test(t))
        reason = "A Dinosaur entering can enable discover once each turn";
      if (
        /Creature/.test(type) &&
        /creature spells you cast gain offspring/.test(t) &&
        /when (this creature|[^,.]+) enters/.test(n.text) &&
        !/Legendary/.test(type)
      )
        reason = "Pay for offspring to get a second entry trigger";
      if (
        (n.mv ?? 0) >= 4 &&
        /Artifact|Enchantment/.test(type) &&
        !/Equipment|Aura/.test(type) &&
        /non-equipment artifact and non-aura enchantment/.test(t)
      )
        reason = [animationLinkReason(n.text), previous?.reason].filter(Boolean).join(" ");
      if (reason) pairs.set(i * nodes.length + j, { from: n.name, to: target.name, reason, strength: 0.92 });
    }
  }
  // Resolve coordinated type clauses against actual creature subtypes.
  // A cast payoff sees the original spell, not a token put into play.

  for(const [j,target] of nodes.entries()){
    const casts=[...target.text.matchAll(/\bwhenever you cast (?:an? |another )?([a-z-]+(?:(?:, |,? or )(?:an? )?[a-z-]+)*) (?:creature )?spell\b/g)];
    const lords=[...target.text.matchAll(/\b(?:other |all )?([a-z-]+(?:(?:, |,? (?:and|or) )[a-z-]+)*) you control (?:get|have|gain)\b/g)];
    const kinds=countedKinds(target.text);
    if(!casts.length&&!lords.length&&!kinds.length)continue;
    for(const [i,node] of nodes.entries()){
      if(i===j)continue;
      const kindMatch=countingMatch(node.typeLine,node.text,kinds);
      if(kindMatch){
        pairs.set(i*nodes.length+j,{from:node.name,to:target.name,strength:.98,
          reason:(kindMatch==="Changeling"?"Changeling supplies the counted types":"A "+kindMatch+" is one of the counted types")+
            ". This permanent counts once"+(target.text.includes("twice the number of")&&target.text.includes("mill x cards")?", adding two cards milled per targeted player while it remains in play.":".")});
        continue;
      }
      if(!node.subtypes.length)continue;
      for(const kind of node.subtypes){
        const k=kind.toLowerCase();
        const plural=variants(k)[1];
        const cast=casts.find(m=>m[1].split(/[^a-z-]+/).includes(k));
        const lord=lords.find(m=>m[1].split(/[^a-z-]+/).includes(plural));
        if(!cast&&!lord)continue;
        const id=i*nodes.length+j;
        if((pairs.get(id)?.strength??0)<.9)
          pairs.set(id,{from:node.name,to:target.name,strength:.9,
            reason:cast?"Cast the "+kind+" spell while the payoff is in play. Putting it directly onto the battlefield skips the cast trigger.":
              "This "+kind+" benefits from the bonus to "+plural+" you control."});
        break;
      }
    }
  }
  // Link a creature to explicit tribal rewards, never to a generic name match.
  for (const [j, target] of nodes.entries()) {
    const descriptors = target.text.matchAll(
      /(?:other |whenever (?:another |an? |you cast a )?(?:nontoken )?|each )([a-z-]+)(?: you control enters|s you control (?:get|have)| creatures you control (?:get|have)| spell\b| enters (?:the battlefield )?under your control)/g,
    );
    for (const [, kind] of descriptors) {
      if (["creature", "artifact", "enchantment", "noncreature", "instant", "sorcery"].includes(kind))
        continue;
      for (const [i, node] of nodes.entries()) {
        if (i === j || !node.subtypes.some((t) => t.toLowerCase() === kind)) continue;
        const id = i * nodes.length + j;
        if (!pairs.has(id))
          pairs.set(id, {
            from: node.name,
            to: target.name,
            reason: target.text.includes("nontoken " + kind) ? "Use the actual " + kind + " creature. Its tokens cannot trigger this ability" : (target.text.split("\n").find(line=>line.includes(kind)&&line.includes("enters")&&line.includes("whenever"))?.replace(/\.$/,"").replace(/^./,ch=>ch.toUpperCase()) ?? "Matches the " + kind + " payoff"),
            strength: 0.86,
          });
      }
    }
  }
  return [...pairs.values()].sort(
    (a, b) => b.strength - a.strength || a.from.localeCompare(b.from) || a.to.localeCompare(b.to),
  );
}

const storageKey = (slug: string) => "professor:semantic-deck:v1:" + slug;

export function deckMapHref(slug: string, cards: DeckMapCard[]): string {
  const path = "/s/" + encodeURIComponent(slug) + "/inventory/semantic-map";
  try {
    window.sessionStorage.setItem(storageKey(slug), JSON.stringify(uniqueCards(cards)));
    return path + "?deck=1";
  } catch {
    return path + "?deck=unavailable";
  }
}

export function readMapDeck(slug: string): DeckMapCard[] | null {
  const requested = new URLSearchParams(window.location.search).get("deck");
  if (!requested) return null;
  if (requested !== "1") return [];
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(storageKey(slug)) || "[]");
    return Array.isArray(stored) ? uniqueCards(stored) : [];
  } catch {
    return [];
  }
}

export function mapDeckPoints<T extends { name: string; oracleId: string }>(
  cards: DeckMapCard[],
  points: T[],
) {
  const byName = new Map<string, T>();
  for (const point of points) {
    const name = key(point.name);
    byName.set(name, point);
    if (name.includes(" // ") && !byName.has(name.split(" // ")[0])) byName.set(name.split(" // ")[0], point);
  }
  const result = new Map<string, T>();
  for (const { name } of cards) {
    const point = byName.get(key(name)) ?? byName.get(key(name).split(" // ")[0]);
    if (point) result.set(name, point);
  }
  return result;
}
