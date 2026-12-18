import type { EditableDeckV1 } from "./types-v1";
import { deckCardKeyV1, deckColorIdentityV1, isBasicLandNameV1 } from "./types-v1";
import { applyDeckEditOpsV1, type DeckEditOpV1 } from "./ops-v1";
import type { Piece } from "./workshop";

export type ThemeCard = {
  name: string;
  id: string;
  ci: string[];
  types: string;
  text: string;
  mv: number;
  cost?: string;
  power?: string | number;
  toughness?: string;
  produces?: string[];
  url?: string;
  rank?: number;
  pop?: number;
  canLead?: boolean;
};
export type ThemeRequest = { from: string; to: string; keep: boolean };
export type Exchange = {
  out: string;
  add: string;
  reason: string;
  slot: "Commander" | "Creature" | "Support" | "Mana";
};
export type Redesign = {
  revision: number;
  request: ThemeRequest;
  ops: DeckEditOpV1[];
  undo: DeckEditOpV1[];
  changes: Exchange[];
  cards: Piece[];
  images: Record<string, string>;
  plan: string[];
  identity: string[];
  considered: number;
  retained: number;
  count: number;
};

export function readTheme(text: string): ThemeRequest | null {
  const instead = text
    .trim()
    .match(
      /^(?:(?:please |i want |let[’']s |can you |could you )*)(?:use |play |build around |do )?([a-z]+s) instead of (?:the |my |all )*([a-z]+s)[?.!]*$/i,
    );
  if (instead) return { from: instead[2].toLowerCase(), to: instead[1].toLowerCase(), keep: false };
  const m = text
    .trim()
    .match(
      /^(?:(?:please|can you|could you|i want to|i'd like to|i want you to)\s+)*(?:swap(?:\s+out)?|replace|trade|turn|switch|convert|change|rebuild|redesign)\s+(?:(?:all|every|the|of|my|our|this|deck|from|a|an|single)\s+)*([a-z][a-z'-]{1,28})(?:\s+(?:creatures?|cards?|tribal|deck|in (?:the|my|this) deck|out))*\s+(?:for|with|into|to|over to|->|→)\s+(?:(?:all|the|a|an|some|more)\s+)*([a-z][a-z'-]{1,28})(?:\s+(?:creatures?|cards?|tribal|deck|instead))*\s*(?:[,.;!&?\s]*(?:(?:but |and |then |please |while )*(?:keeping|leaving|rebuild|redesign|rework|redo|retool|rethink|tune|adjust|optimize|keep|leave|don't change|do not change)\b.*)?)?$/i,
    );
  if (!m) return null;
  const [from, to] = [m[1], m[2]].map((s) => s.toLowerCase());
  if (
    !/\b(?:all|every|tribal|redesign|rebuild|deck)\b/i.test(text) &&
    !(from.endsWith("s") && to.endsWith("s"))
  )
    return null;
  return {
    from,
    to,
    keep: /\b(?:keep|keeping|leave|leaving|don't change|do not change)\s+(?:(?:the |my |our )?commander\b|[a-z][^.!?]*$)/i.test(
      text,
    ),
  };
}

const forms: Record<string, string> = {
  elves: "elf",
  wolves: "wolf",
  werewolves: "werewolf",
  dwarves: "dwarf",
  mice: "mouse",
  faeries: "faerie",
  zombies: "zombie",
  allies: "ally",
  fungi: "fungus",
  oxen: "ox",
  geese: "goose",
  people: "human",
};
const singular = (s: string) => forms[s] ?? s.replace(/(sh|ch|ss|x)es$/, "$1").replace(/(?<!s)s$/, "");
const subtypes = (c: ThemeCard) =>
  /\bCreature\b/.test(c.types) ? (c.types.split("—")[1] ?? "").trim().split(/\s+/) : [];
const hasType = (c: ThemeCard, t: string) => subtypes(c).includes(t);
const land = (c: ThemeCard) => /\bLand\b/.test(c.types);
const basic: Record<string, string> = {
  W: "Plains",
  U: "Island",
  B: "Swamp",
  R: "Mountain",
  G: "Forest",
  C: "Wastes",
};
const nameKey = (s: string) => s.replace(/[’]/g, "'").trim().toLowerCase();
function piece(c: ThemeCard, qty: number, leader = false): Piece {
  return {
    name: c.name,
    oracleId: c.id,
    key: deckCardKeyV1({ oracleId: c.id, name: c.name }),
    mv: c.mv,
    roles: [],
    isCommander: leader,
    land: land(c),
    typeLine: c.types,
    oracleText: c.text,
    manaCost: c.cost,
    produces: c.produces,
    quantity: qty,
  };
}

// Input is the paper-legal Commander pool. Work on a copy and verify the edit and its inverse.
export function designTheme(
  deck: EditableDeckV1,
  catalog: ThemeCard[],
  request: ThemeRequest,
  locked: string[] = [],
): Redesign {
  const byId = new Map(catalog.map((c) => [c.id, c])),
    byName = new Map(catalog.map((c) => [nameKey(c.name), c]));
  const lookup = (c: { name: string; oracleId: string | null }) =>
    byId.get(c.oracleId ?? "") ?? byName.get(nameKey(c.name));
  const resolve = (c: { name: string; oracleId: string | null }) => {
    const row = lookup(c);
    if (!row)
      throw Error("I need to resolve " + c.name + " as a legal paper card before I can rebuild this list.");
    return row;
  };
  const main = deck.cards.filter((c) => c.board === "mainboard");
  const leaders = [resolve(deck.commander), ...(deck.partner ? [resolve(deck.partner)] : [])];
  if (main.reduce((n, r) => n + r.copies, leaders.length) !== 100)
    throw Error("This rebuild preserves 100 slots. Finish the list first or ask for an individual swap.");
  const current = main.map((row) => ({ c: resolve(row), row }));
  const kinds = new Map<string, string>();
  for (const c of catalog) for (const kind of subtypes(c)) if (kind) kinds.set(kind.toLowerCase(), kind);
  const kind = (v: string) => kinds.get(v) ?? kinds.get(singular(v));
  const from = kind(request.from),
    to = kind(request.to);
  if (!from || !to || from === to)
    throw Error(
      "Use two different creature types. For example, “Swap all Dragons for Birds and redesign the deck.”",
    );
  const old = mentions(from),
    next = mentions(to);
  const oldBody = (c: ThemeCard) => hasType(c, from);
  const newBody = (c: ThemeCard) => hasType(c, to) && !oldBody(c);
  const oldPayoff = (c: ThemeCard) => old.test(c.text.replaceAll(c.name, "")) && !next.test(c.text);
  if (![...leaders, ...current.map((x) => x.c)].some(oldBody))
    throw Error("I found no " + from + " creatures to replace. I checked creature types, not card names.");
  const reserved = new Set([...leaders.map((c) => c.id), ...deck.cards.map((c) => lookup(c)?.id)]);
  const pins = new Set(locked.map(nameKey));
  const protectedCard = (c: ThemeCard) => pins.has(nameKey(c.name));
  const available = catalog.filter(
    (c) => !reserved.has(c.id) && !oldBody(c) && !oldPayoff(c) && !protectedCard(c),
  );
  const original = leaders[0];
  const replaceLead =
    !request.keep && leaders.some((c) => oldBody(c) || oldPayoff(c) || dependsOn(c, from, to));
  if (replaceLead && deck.partner)
    throw Error(
      "This would break a commander pair. Say “keep my commander” to rebuild only the library, or choose a new pair first.",
    );
  if (replaceLead && protectedCard(original))
    throw Error("Your commander is protected. Unpin it or ask to keep your commander.");
  const prior = deckColorIdentityV1(deck);
  const fits = (c: ThemeCard, ci: string[]) => c.ci.every((s) => ci.includes(s));
  const popularity = (c: ThemeCard) =>
    Math.min(3, Math.log10(1 + (c.pop ?? 0))) + (c.rank ? Math.min(3, Math.log10(1 + 50000 / c.rank)) : 0);
  const ranked = (a: { c: ThemeCard; score: number }, b: { c: ThemeCard; score: number }) =>
    b.score - a.score || a.c.name.localeCompare(b.c.name);
  const bodies = available.filter(newBody);
  const leads = replaceLead
    ? available
        .filter((c) => c.canLead && /Legendary .*Creature/.test(c.types) && (newBody(c) || next.test(c.text)))
        .map((c) => {
          const retained = current.filter((r) => !oldBody(r.c) && !oldPayoff(r.c) && fits(r.c, c.ci));
          const playable = bodies.filter((b) => b !== c && fits(b, c.ci)).length;
          const engine = c.text
            .split(/[.\n]/)
            .some(
              (l) =>
                next.test(l) &&
                /(?:whenever|each|you control|you cast|other|cost .* less)/i.test(l) &&
                !/create .*token/i.test(l),
            );
          const score =
            (engine ? 40 : 0) +
            (newBody(c) ? 4 : 0) +
            (/copy/i.test(original.text) && /copy/i.test(c.text) && engine ? 14 : 0) +
            Math.min(28, playable) * 0.55 +
            retained.reduce((n, x) => n + x.row.copies, 0) * 0.48 +
            c.ci.filter((k) => prior.includes(k)).length * 3 -
            c.ci.filter((k) => !prior.includes(k)).length * 7 -
            c.mv +
            popularity(c);
          return { c, score };
        })
        .filter(({ c }) => current.every((x) => !protectedCard(x.c) || fits(x.c, c.ci)))
        .sort(ranked)
    : [];
  if (replaceLead && !leads.length)
    throw Error(
      "No available " +
        to +
        " commander can keep the protected cards. Choose a commander or change the pins.",
    );
  const commander = leads[0]?.c ?? original;
  const colors = replaceLead ? commander.ci : prior;
  const ops: DeckEditOpV1[] = [],
    undo: DeckEditOpV1[] = [],
    changes: Exchange[] = [];
  const cut = (cardKey: string) => {
    ops.push({ op: "moveCard", cardKey, board: "cut" });
    undo.unshift({ op: "moveCard", cardKey, board: "mainboard" });
  };
  if (replaceLead) {
    ops.push({ op: "setCommander", name: commander.name, oracleId: commander.id, colorIdentity: colors });
    cut(deckCardKeyV1(deck.commander));
    undo.push(
      { op: "setCommander", ...deck.commander },
      { op: "removeCard", cardKey: piece(commander, 1).key },
    );
    changes.push({
      out: original.name,
      add: commander.name,
      slot: "Commander",
      reason:
        commander.text.split("\n").find((s) => next.test(s)) ??
        "Leads the " + to + " plan while keeping " + colors.join("/") + " available.",
    });
  }
  const spells: ThemeCard[] = [],
    lands: ThemeCard[] = [],
    kept: ThemeCard[] = [];
  for (const { c, row } of current) {
    const remove = oldBody(c) || !fits(c, colors) || (!protectedCard(c) && oldPayoff(c));
    if (!remove) {
      kept.push(c);
      continue;
    }
    if (protectedCard(c))
      throw Error("Unpin " + c.name + " first. Keeping it would conflict with this request.");
    cut(row.cardKey);
    for (let i = 0; i < row.copies; i++) (land(c) ? lands : spells).push(c);
  }
  const snowSources = current
    .filter(({ c }) => /Snow/.test(c.types) && land(c) && fits(c, colors))
    .reduce((n, x) => n + x.row.copies, 0);
  const candidates = available.filter(
    (c) =>
      (snowSources >= 8 || !c.text.includes("{S}")) && c.id !== commander.id && fits(c, colors) && !land(c),
  );
  const pool = candidates.filter(newBody);
  const copies =
    /\bcopy\b/i.test(commander.text) &&
    next.test(commander.text) &&
    /whenever you cast/i.test(commander.text);
  const flying = pool.filter((c) => /\bflying\b/i.test(c.text)).length > pool.length * 0.5;
  const effect = (c: ThemeCard) => c.text.replaceAll(c.name, "").replace(/\([^()]*\)/g, "");
  const payoff = (c: ThemeCard) =>
    next.test(effect(c)) || /creature type of your choice|choose a creature type|chosen type/i.test(c.text);
  const tokenValue = (c: ThemeCard) =>
    copies &&
    /(?:creature token[s]? you control|tokens? you control|tokens? would be created|create twice that many)/i.test(
      c.text,
    );
  const wingValue = (c: ThemeCard) =>
    flying &&
    /creatures? (?:you control )?with flying (?:you control |get|have|deal)|creature spells with flying/i.test(
      c.text,
    );
  const closer = (c: ThemeCard) =>
    /creatures you control (?:get \+|gain (?:trample|double strike))|creatures of the chosen type get \+|put a \+1\/\+1 counter on each creature you control/i.test(
      c.text,
    );
  const draws = (c: ThemeCard) => /draw (?:a|two|three|x) card/i.test(c.text);
  const core: Record<string, string[]> = {
    mana: [
      "Arcane Signet",
      "Talisman of Curiosity",
      "Fellwar Stone",
      "Nature's Lore",
      "Rampant Growth",
      "Mind Stone",
      "Wayfarer's Bauble",
    ],
    answer: [
      "Beast Within",
      "Generous Gift",
      "Chaos Warp",
      "Pongify",
      "Rapid Hybridization",
      "Resculpt",
      "Reality Shift",
      "Swords to Plowshares",
      "Feed the Swarm",
    ],
    clear: [
      "Nature's Claim",
      "Krosan Grip",
      "Return to Nature",
      "Disenchant",
      "Abrade",
      "Resculpt",
      "Negate",
    ],
    draw: [
      "Kindred Discovery",
      "Distant Melody",
      "Reconnaissance Mission",
      "Tocasia's Welcome",
      "Guardian Project",
      "Welcoming Vampire",
      "Skullclamp",
      "Vanquisher's Banner",
    ],
    finish: [
      "Beastmaster Ascension",
      "Overwhelming Stampede",
      "Overrun",
      "Shared Animosity",
      "Cathars' Crusade",
      "Coat of Arms",
      "Door of Destinies",
      "Icon of Ancestry",
    ],
    tribe: [
      "Reflections of Littjara",
      "Kindred Discovery",
      "Roaming Throne",
      "Herald's Horn",
      "Patchwork Banner",
      "Vanquisher's Banner",
      "Unclaimed Territory",
    ],
  };
  const support = candidates.filter(
    (c) => !newBody(c) && (payoff(c) || tokenValue(c) || wingValue(c) || closer(c)),
  );
  const selected: ThemeCard[] = [];
  function add(c: ThemeCard, qty = 1) {
    ops.push({
      op: "addCard",
      name: c.name,
      oracleId: c.id,
      isLand: land(c),
      copies: qty,
      board: "mainboard",
    });
    undo.unshift({ op: "removeCard", cardKey: piece(c, 1).key });
  }
  const required = spells.filter(oldBody).length;
  if (pool.length < required)
    throw Error(
      "Only " +
        pool.length +
        " available " +
        to +
        " creatures fit this commander for " +
        required +
        " slots. Try a wider color identity.",
    );
  const priority = (c: ThemeCard) => (oldBody(c) ? 0 : oldPayoff(c) ? 1 : 2);
  for (const out of spells.sort((a, b) => priority(a) - priority(b))) {
    const must = oldBody(out);
    const role = /add \{|search your library for .*land/i.test(out.text)
      ? "mana"
      : /destroy .*artifacts?/i.test(out.text)
        ? "clear"
        : /destroy target|exile target|owner of target|counter target/i.test(out.text)
          ? "answer"
          : draws(out)
            ? "draw"
            : selected.some((c) => core.finish.includes(c.name))
              ? "tribe"
              : "finish";
    const picks = must
      ? []
      : core[role]
          .map((name) => candidates.find((c) => c.name === name && !selected.includes(c)))
          .filter((c): c is ThemeCard => !!c);
    if (picks.length) {
      const chosen = picks[0];
      selected.push(chosen);
      add(chosen);
      changes.push({
        out: out.name,
        add: chosen.name,
        slot: "Support",
        reason:
          {
            mana: "Replace lost acceleration.",
            answer: "Keep an answer to problem permanents.",
            clear: "Keep artifact interaction.",
            draw: "Refill after deploying creatures.",
            finish: "Turn a wide board into a closing attack.",
            tribe: "Reward committing to " + to + " creatures.",
          }[role] +
          " " +
          chosen.text.slice(0, 185),
      });
      continue;
    }
    const needSupport =
      !must && selected.filter((c) => !newBody(c)).length < Math.max(2, Math.round(spells.length * 0.2));
    const targetCost = selected.length % 7 < 2 ? 2 : selected.length % 7 < 5 ? 3 : 5;
    const rankedPool = (must ? pool : [...pool, ...support])
      .filter((c) => !selected.includes(c))
      .map((c) => {
        const t = effect(c);
        const etb = /when(?:ever)? (?:this (?:creature|permanent)|~|it) enters/i.test(
          c.text.replaceAll(c.name, "~"),
        );
        const score =
          popularity(c) * 1.65 +
          (/\{T\}: Add|scry [23]|gains hexproof|counter target|return target nonland/i.test(c.text) ? 3 : 0) -
          (/another snow|if you control .*snow|empower |amass |your second spell|graveyard has|this card from your hand/i.test(
            c.text,
          )
            ? 8
            : 0) +
          (newBody(c) ? 2 : needSupport ? 5 : -6) +
          (payoff(c) ? 6 : 0) +
          (tokenValue(c) ? 7 : 0) +
          (wingValue(c) ? 6 : 0) +
          (copies && etb ? 3 : 0) +
          (draws(c) ? 2 : 0) +
          (draws(out) && draws(c) ? 3 : 0) +
          (closer(c) && !selected.some(closer) ? 7 : 0) +
          (/\bflying\b/i.test(t) && flying ? 1 : 0) -
          Math.abs(c.mv - targetCost) * 0.95 -
          (c.mv > 6 ? 3 : 0) -
          (/opponents? (?:controls?|owns?)|choose an opponent|each player|an opponent may|destroy all creatures|can't (?:attack|block)|you lose the game|unless you|as an additional cost|sacrifice (?:a|two) creatures/i.test(
            t,
          )
            ? 4
            : 0) -
          (/\b(?:mutate|poison|toxic|infect|proliferate|energy counter|crew|cycling|ninjutsu|party|venture|dungeon|food|equip |aura spell|landfall|when you cast this spell)\b/i.test(
            t,
          ) && !payoff(c)
            ? 3
            : 0) -
          (copies && /Legendary/.test(c.types) && !payoff(c) ? 5 : 0);
        return { c, score };
      })
      .sort(ranked);
    const chosen = rankedPool[0]?.c;
    if (!chosen)
      throw Error("There aren’t enough eligible cards for a full redesign. No partial changes were made.");
    selected.push(chosen);
    add(chosen);
    const rule = chosen.text
      .split("\n")
      .find(
        (l) =>
          next.test(l) ||
          /draw |creature token|creatures? (?:you control|with flying)|when .* enters|chosen type/i.test(l),
      );
    changes.push({
      out: out.name,
      add: chosen.name,
      slot: newBody(chosen) ? "Creature" : "Support",
      reason:
        rule ??
        (newBody(chosen)
          ? "A " + chosen.mv + "-mana " + to + " for " + commander.name + "."
          : chosen.text.slice(0, 160)),
    });
  }

  const demands = (colors.length ? colors : ["C"]).map((code) => {
    const supply = current
      .filter(
        (x) => kept.includes(x.c) && land(x.c) && (x.c.produces?.includes(code) || x.c.name === basic[code]),
      )
      .reduce((n, x) => n + x.row.copies, 0);
    const pips = [commander, ...kept, ...selected].reduce(
      (n, c) => n + (c.cost?.split(code).length ?? 1) - 1,
      0,
    );
    return { code, supply, weight: Math.sqrt(pips + 2), extra: 0 };
  });
  for (const out of lands) {
    const source = demands.sort(
      (a, b) => (a.supply + a.extra) / a.weight - (b.supply + b.extra) / b.weight,
    )[0];
    source.extra++;
    changes.push({
      out: out.name,
      add: basic[source.code],
      slot: "Mana",
      reason: "Keep the land count and rebalance colored sources for the new spells.",
    });
  }
  for (const { code, extra } of demands) {
    if (!extra) continue;
    const c = byName.get(nameKey(basic[code]));
    if (!c) throw Error("Missing the basic land " + basic[code] + ".");
    const row = current.find((r) => r.c.id === c.id)?.row;
    if (row) {
      ops.push({ op: "setCopies", cardKey: row.cardKey, copies: row.copies + extra });
      undo.unshift({ op: "setCopies", cardKey: row.cardKey, copies: row.copies });
    } else if (reserved.has(c.id)) throw Error("Restore " + c.name + " from your bench or cuts first.");
    else add(c, extra);
  }
  if (!ops.length) throw Error("No unprotected cards match that change.");
  if (ops.length > 100 || undo.length > 100)
    throw Error(
      "This exceeds the editor’s 100-operation limit. Change commanders first or rebuild a smaller group.",
    );
  const run = (original: EditableDeckV1, list: DeckEditOpV1[]) => {
    const result = applyDeckEditOpsV1({ deck: original, ops: list, now: new Date().toISOString() });
    if (result.rejected.length) throw Error(result.rejected[0].reason);
    return result.deck;
  };
  const projected = run(deck, ops);
  const signature = (d: EditableDeckV1) =>
    JSON.stringify([
      d.commander.oracleId,
      d.partner?.oracleId,
      d.cards.map((c) => [c.cardKey, c.copies, c.board]).sort(),
    ]);
  if (signature(run(projected, undo)) !== signature(deck))
    throw Error("This change cannot be undone safely.");
  const final = projected.cards
    .filter((c) => c.board === "mainboard")
    .map((c) => piece(resolve(c), c.copies));
  const cards = [piece(commander, 1, true), ...leaders.slice(1).map((c) => piece(c, 1, true)), ...final];
  if (
    cards.reduce((sum, c) => sum + c.quantity, 0) !== 100 ||
    new Set(cards.map((c) => c.oracleId)).size !== cards.length ||
    final.some(
      (c) =>
        !fits(resolve(c), colors) || oldBody(resolve(c)) || (c.quantity > 1 && !isBasicLandNameV1(c.name)),
    )
  )
    throw Error("The rebuilt deck failed the size, creature type, color or singleton check.");
  const count = final.filter((c) => newBody(resolve(c))).length;
  if (!count)
    throw Error("No " + to + " creatures could be placed in the library. No changes have been saved.");
  const early = selected
    .filter((c) => newBody(c) && c.mv <= 2 && !/enter as a copy|target creature you control/i.test(c.text))
    .sort((a, b) => Number(/Add/i.test(b.text)) - Number(/Add/i.test(a.text)) || a.mv - b.mv)[0];
  const engine = selected.find((c) => newBody(c) && draws(c)) ?? selected.find(newBody);
  const end =
    selected.find((c) => core.finish.includes(c.name)) ??
    selected.find(closer) ??
    selected.find(tokenValue) ??
    selected.find(wingValue);
  const line = selected.find((c) => tokenValue(c) && draws(c));
  const plan = [
    (replaceLead
      ? "Move from " + original.name + " to " + commander.name + ". "
      : "Keep " + commander.name + ". ") +
      (commander.text.split("\n").find((l) => next.test(l)) ??
        (oldBody(commander)
          ? "The commander is still a " + from + " and may lose its main payoff."
          : "Use the commander alongside the new creatures.")),
    (early ? "Open with " + early.name + ". " : "") +
      (engine
        ? "Follow with " + engine.name + (copies ? " after the commander is in play to copy the spell." : ".")
        : "") +
      (line?.name === "Curiosity Crafter" && copies
        ? " Each Crafter draws you a card per token that hits a player. Two Crafters and two connecting tokens draw four cards."
        : line && copies
          ? " " + line.name + " rewards connecting with your token copies."
          : " Keep mana open for interaction."),
    (end?.name === "Beastmaster Ascension"
      ? "Attack with seven creatures to put seven quest counters on Beastmaster Ascension before blockers. Each of your creatures gets +5/+5. "
      : end
        ? "Use " + end.name + " to support the attack. "
        : "") +
      (flying
        ? "Send flyers at opponents with few blockers. "
        : "Build a wide board before committing to combat. ") +
      "Hold a second wave for a board wipe.",
  ];
  if (request.keep && leaders.some((c) => dependsOn(c, from, to))) {
    plan[0] =
      "You chose to keep " +
      original.name +
      ". Ordinary " +
      to +
      " creatures do not satisfy its " +
      from +
      " requirement. Build around the library instead.";
  }
  const images = Object.fromEntries(
    cards.flatMap((c) => {
      const url = byId.get(c.oracleId)?.url;
      return url ? [[c.name, url]] : [];
    }),
  );
  return {
    revision: deck.revision,
    request: { ...request, from, to },
    ops,
    undo,
    changes,
    cards,
    images,
    plan,
    identity: colors,
    considered: pool.length,
    retained: 100 - changes.length,
    count,
  };
}
export type ThemeChoice = "switch" | "keep";
export type ThemeConflict = {
  kind: "commander-conflict";
  revision: number;
  question: string;
  commander: string;
  ability: string;
  from: string;
  to: string;
  removed: number;
  explanation: string;
  alternative?: {
    name: string;
    drops: string[];
    ability: string;
    identity: string[];
    changes: number;
    landChanges: number;
    picture?: string;
  };
  unavailable?: string;
};

// Make commander compatibility a decision before offering edits. A conflict never carries operations.
export function planThemeChange(
  deck: EditableDeckV1,
  catalog: ThemeCard[],
  request: ThemeRequest,
  locked: string[],
  choice?: ThemeChoice,
): ThemeConflict | Redesign {
  const ids = new Map(catalog.map((c) => [c.id, c]));
  const names = new Map(catalog.map((c) => [nameKey(c.name), c]));
  const lookup = (r: { oracleId: string | null; name: string }) =>
    ids.get(r.oracleId ?? "") ?? names.get(nameKey(r.name));
  const current = deck.cards
    .filter((r) => r.board === "mainboard")
    .flatMap((r) => {
      const c = lookup(r);
      return c ? [{ card: c, copies: r.copies }] : [];
    });
  const from = current
    .flatMap((c) => subtypes(c.card))
    .find((t) => t.toLowerCase() === request.from || t.toLowerCase() === singular(request.from));
  const to = kindOf(catalog, request.to);
  if (!from || !to || from === to) return designTheme(deck, catalog, request, locked);
  const affected = [deck.commander, ...(deck.partner ? [deck.partner] : [])]
    .map(lookup)
    .find((c) => c && (dependsOn(c, from, to) || hasType(c, from)));
  if (!affected) return designTheme(deck, catalog, request, locked);
  if (choice === "keep") return designTheme(deck, catalog, { ...request, keep: true }, locked);
  const ability =
    affected.text.split("\n").find((l) => mentions(from).test(l.replaceAll(affected.name, ""))) ??
    affected.text;
  const removed = current.filter((c) => hasType(c.card, from)).reduce((n, x) => n + x.copies, 0);
  const label = (s: string) =>
    s === "Elf" ? "Elves" : s === "Wolf" ? "Wolves" : s === "Mouse" ? "Mice" : s.endsWith("s") ? s : s + "s";
  const explanation = !dependsOn(affected, from, to)
    ? affected.name +
      " is a " +
      from +
      " in the command zone. Does the change include your commander, or just the " +
      removed +
      " in the library?"
    : (affected.name === "Miirym, Sentinel Wyrm" && from === "Dragon"
        ? "Miirym copies another nontoken Dragon when it enters under your control. Ordinary " +
          label(to) +
          " won’t trigger her."
        : affected.name +
          " rewards " +
          label(from) +
          ". Ordinary " +
          label(to) +
          " don’t meet that requirement.") +
      " Replacing all " +
      removed +
      " " +
      from +
      " creatures in the library would leave that ability without its usual support.";
  const conflict: ThemeConflict = {
    kind: "commander-conflict",
    commander: affected.name,
    revision: deck.revision,
    from,
    to,
    ability,
    removed,
    explanation,
    question: request.keep
      ? "You asked to keep " + affected.name + ". Neither preview changes your list."
      : "Which plan would you like to preview?",
  };
  try {
    const projected = designTheme(deck, catalog, { ...request, keep: false }, locked);
    const leader = projected.cards[0];
    const why = leader.oracleText.split("\n").find((l) => mentions(to).test(l.replaceAll(leader.name, "")));
    if (why && choice === "switch") return projected;
    if (why)
      conflict.alternative = {
        name: leader.name,
        drops: deckColorIdentityV1(deck).filter((k) => !projected.identity.includes(k)),
        identity: projected.identity,
        changes: projected.changes.length,
        landChanges: projected.changes.filter((s) => s.slot === "Mana").length,
        ability: why,
        picture: projected.images[leader.name],
      };
    else
      conflict.unavailable =
        "I couldn't verify a new commander that explicitly supports " +
        label(to) +
        ". Choose one in the editor first.";
  } catch (e) {
    conflict.unavailable = e instanceof Error ? e.message : "No replacement was verified.";
  }
  return conflict;
}

function kindOf(catalog: ThemeCard[], v: string) {
  const name = v.toLowerCase(),
    base = singular(name);
  for (const c of catalog)
    for (const t of subtypes(c)) if (t.toLowerCase() === name || t.toLowerCase() === base) return t;
}
function mentions(t: string) {
  return new RegExp(
    "\\b" + t + "(?:s|es)?\\b" + (t === "Elf" ? "|\\bElves\\b" : t === "Wolf" ? "|\\bWolves\\b" : ""),
    "i",
  );
}
function dependsOn(c: ThemeCard, from: string, to: string) {
  const text = c.text.replaceAll(c.name, "");
  return text
    .split(/[.\n]/)
    .some(
      (line) =>
        mentions(from).test(line) &&
        !mentions(to).test(line) &&
        !/^(?:[^,]*?\b)?(?:create|put) (?:a|an|one|two|three|x|\d+) .*token/i.test(line.trim()),
    );
}

export function commanderReply(text: string, decision: ThemeConflict): ThemeChoice | undefined {
  const q = text
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/^please /, "")
    .replace(/ please$/, "");
  const names = (s: string) => [s, s.split(",")[0]].map((n) => n.toLowerCase());
  const alt = decision.alternative;
  if (
    alt &&
    ([
      "switch",
      "switch commander",
      "swap commander",
      "change commander",
      "switch commanders",
      "swap out commander",
      "change my commander",
      "switch my commander",
      "swap my commander",
    ].includes(q) ||
      names(alt.name).includes(q.replace(/^(?:switch to|use|go with|preview with|try|pick) /, "")))
  )
    return "switch";
  if (
    ["keep", "keep my commander", "keep the commander", "keep commander", "keep anyway"].includes(q) ||
    names(decision.commander).includes(
      q.replace(/^(?:keep|stay with|stick with) /, "").replace(/ anyway$/, ""),
    )
  )
    return "keep";
}

// Called before queueing a paid build with a preselected commander.
export function checkCommanderRequest(name: string, pool: ThemeCard[], request: ThemeRequest) {
  const leader = pool.find((c) => nameKey(c.name) === nameKey(name));
  const from = kindOf(pool, request.from),
    to = kindOf(pool, request.to);
  if (!leader || !from || !to || from === to || !dependsOn(leader, from, to)) return;
  const options = pool.filter(
    (c) =>
      c.canLead &&
      c.id !== leader.id &&
      !hasType(c, from) &&
      c.text
        .split(/[.\n]/)
        .some(
          (line) =>
            mentions(to).test(line.replaceAll(c.name, "")) &&
            /whenever|you cast|you control|other .*get|cost .*less/i.test(line) &&
            !/create .*token/i.test(line),
        ),
  );
  const score = (c: ThemeCard) =>
    (/copy/i.test(leader.text) && /copy/i.test(c.text) ? 12 : 0) +
    c.ci.filter((k) => leader.ci.includes(k)).length * 3 -
    c.ci.filter((k) => !leader.ci.includes(k)).length * 4 -
    c.mv;
  const best = options.sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))[0];
  return (
    leader.name +
    " rewards " +
    from +
    " creatures. Ordinary " +
    to +
    " creatures won’t meet that requirement. " +
    (best ? "Consider " + best.name + " for the new theme. " : "") +
    "Open the deck workshop to compare commanders before rebuilding."
  );
}

// A model may recognize the intent of a long request. It cannot provide IDs or edits.
// Both creature types must be explicit words from the player's message.
export function verifiedPivot(question: string, value: unknown): string | undefined {
  if (
    !value ||
    typeof value !== "object" ||
    /\b(?:never|avoid|except|budget|under|without|unless|not|don't|do not|keep all|only some|some of|half)\b|\d|\$/i.test(
      question,
    )
  )
    return;
  const { from, to } = value as Record<string, unknown>;
  if (
    typeof from !== "string" ||
    typeof to !== "string" ||
    ![from, to].every((t) => /^[a-z][a-z'-]{1,28}$/i.test(t))
  )
    return;
  const tokens = question.toLowerCase().match(/[a-z][a-z'-]+/g) ?? [];
  const literal = (t: string) => tokens.find((w) => singular(w) === singular(t.toLowerCase()));
  const a = literal(from),
    b = literal(to);
  if (!a || !b || a === b) return;
  return "Swap all " + a + " for " + b + (/\bkeep(?:ing)?\b/i.test(question) ? " and keep my commander" : "");
}
