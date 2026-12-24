import { readTheme } from "../professor-deck-editor/retheme";
import { commanderDemands, lostEngineInput } from "./professor-engine-evidence";
import { chance, landAndRamp, setupThenPayoff } from "../professor-deck-editor/opening-odds";
import { winningLines } from "../semantic-visualization/finishes";
import { observed } from "../semantic-visualization/observed";
import { assessCommanderBracket } from "../bracket-policy/december-2026";
import type {
  CanonicalCardFactsV11 as Card,
  SolDirectedConstructedDeckV11 as Deck,
} from "./professor-sol-directed-types-v1-1";
type Facts = Pick<Card, "name" | "manaValue" | "typeLine" | "oracleText">;
type Swap = { cut: string; add: string; reason: string };
const key = (s: string) => s.toLowerCase().trim().replaceAll("’", "'").replace(/\s+/g, " ");
const front = (s: string) => key(s).split(" //")[0];
const keepMark = "\nProtected cards (exact names) ";
export function withProtectedCards(question: string, protectedCards: string[]) {
  return protectedCards.length
    ? (question.trim() || "Review this list.") + keepMark + JSON.stringify([...new Set(protectedCards)])
    : question;
}
export function playerBrief(text = "") {
  const [request, raw] = text.split(keepMark);
  const q = key(request).replace(/[.!?]+$/, "");
  const keep: string[] = [];
  if (raw)
    try {
      const names = JSON.parse(raw);
      if (Array.isArray(names)) for (const s of names) if (typeof s === "string") keep.push(front(s));
    } catch {}
  const exact = q.match(
    /^(?:(?:please|could you|can you)\s+)*(?:swap(?: out)?|replace|trade)\s+(.+?)\s+(?:for|with)\s+(.+)$/,
  );
  const redesign = readTheme(request);
  const named =
    !redesign &&
    exact &&
    !/^(?:all|every|the whole|my whole) /.test(exact[1]) &&
    !/\b(?:rebuild|redesign)\b/.test(q)
      ? { cut: front(exact[1]), add: front(exact[2]) }
      : undefined;
  const informational =
    /^(?:what |who |when |how |why |where |show me another |open the |deal me |show me the latest|check (?:my |this )?bracket)/.test(
      q,
    ) && !/\b(?:swap|suggest|upgrade|improve|replace|cut|add|more)\b/.test(q);
  const role: "draw" | "ramp" | "answers" | "protection" | "recovery" | undefined =
    /\b(?:more |increase |add |need |improve |better |extra |boost |[a-z]+ my )?(?:card draw|draw power|draw spells|draw engines)\b/.test(
      q,
    )
      ? "draw"
      : /\b(?:early ramp|more ramp|mana ramp|ramp package|ramp spells|faster ramp)\b/.test(q)
        ? "ramp"
        : /\b(?:more removal|more interaction|more answers|spot removal)\b/.test(q)
          ? "answers"
          : /\bmore protection\b/.test(q)
            ? "protection"
            : /\bmore (recovery|recursion)\b/.test(q)
              ? "recovery"
              : undefined;
  const one = !!named || /\b(?:one|a|single) (?:card )?(?:swap|upgrade|change|suggestion)\b/.test(q);
  const limit = q.match(/\b(?:up to |at most |only )?(\d+) (?:card )?(?:swaps?|changes?|upgrades?)\b/);
  return {
    q,
    keep,
    named,
    redesign,
    role,
    informational,
    limit: informational || redesign ? 0 : one ? 1 : limit ? Number(limit[1]) : role ? 3 : undefined,
  };
}

export function functionsOf(c: Facts) {
  const t = c.oracleText.replace(/\([^()]*\)/g, "");
  const cheap = c.manaValue != null && c.manaValue <= 2;
  const mana =
    /(?:^|\n|— )(?:\{1\}, )?\{T\}: (?:For each color[^.]+, )?add |\bsearch your library for [^.]*(?:land|forest|mountain|island|plains|swamp)[^.]*battlefield|(?:creature|[A-Za-z]+) spells you cast cost \{[12]\} less|play (?:an|two) additional land|enchanted land is tapped for mana/i.test(
      t,
    ) && !/\bunless you pay|only if .*dealt combat/i.test(t);
  const opposing = t
    .replace(/whenever [^.]*deals combat damage [^.]*/gi, "")
    .replace(/(?:exile|destroy|return) [^.]*?(?:you control|from (?:your|a) graveyard)[^.]*\./gi, "");
  const answer =
    /\b(?:counter target (?:\w+ ){0,3}spell|(?:destroy|exile|return) (?:up to \w+ )?(?:target|each|all) (?:[\w-]+ ){0,4}(?:permanent|creature|artifact|enchantment|planeswalker)s?\b(?! cards?)(?! you control)|destroy all nonland|owner of target permanent|deals [^.]*damage to each creature)/i.test(
      opposing,
    );
  const draws =
    /\bdraw (?:a|two|three|four|X|\d+) cards?\b/i.test(t) &&
    !/draw a card, then put this [^.]*on top of (?:its owner.s|your) library/i.test(t) &&
    !/(?:opponent|each player|that player) draws? /i.test(t);
  const protection =
    /target [^.]*gains? (?:hexproof|indestructible|protection)|creatures you control gain [^.]*indestructible|equipped creature has [^.]*(?:shroud|hexproof)|permanents you control (?:gain hexproof|phase out)/i.test(
      t,
    );
  const recovery = /return [^.]*from (?:your|a) graveyard|cast [^.]*from your graveyard/i.test(t);
  const selection = /scry |surveil |look at the top|draw [^.\n]*discard|put .+ on top of your library/i.test(
    t,
  );
  const repeat =
    draws &&
    !/draw [^.]*then (?:discard|put [^.]*on top of)/i.test(t) &&
    /(?:whenever|at the beginning|: draw )/i.test(t) &&
    !/sacrifice [^.]*: draw/i.test(t);
  return {
    ramp: mana,
    early: mana && cheap,
    answers: answer,
    fast: answer && cheap,
    draw: draws,
    repeat,
    protection,
    recovery,
    selection: selection && cheap,
  };
}

const counters = ["early", "fast", "draw", "repeat", "protection", "selection", "recovery"] as const;
function supporter(leader: string) {
  // Only a directly named creature condition. Count printed types, not token creation or type changes.
  const m =
    leader.match(/[Ww]henever (?:another |a |an )?(?:nontoken )?([A-Z][a-z-]+)(?: you control)? enters\b/) ??
    leader.match(/whenever you cast (?:a |an )?([A-Z][a-z-]+)(?: or ([A-Z][a-z-]+))? creature spell/i);
  if (!m) return;
  const types = m.slice(1).filter(Boolean);
  return {
    types,
    accept: (c: Facts) =>
      /\bCreature\b/.test(c.typeLine) &&
      types.some((t) =>
        (c.typeLine.split("—")[1] ?? "")
          .trim()
          .split(/\s+/)
          .some((w) => key(t) === key(w)),
      ),
  };
}
export function auditList(
  leader: { name: string; oracleText?: string | null },
  cards: Facts[],
  lands: number,
  landNames: string[] = [],
) {
  const n = lands + cards.length;
  const counts = Object.fromEntries(counters.map((k) => [k, 0])) as Record<(typeof counters)[number], number>;
  const trigger = supporter(leader.oracleText ?? "");
  let hits = 0,
    followUps = 0;
  for (const c of cards) {
    const tags = functionsOf(c);
    for (const k of counters) if (tags[k]) counts[k]++;
    if (trigger?.accept(c)) {
      hits++;
      if (!tags.early) followUps++;
    }
  }
  const names = [leader, ...cards, ...landNames.map((name) => ({ name }))];
  const stories = winningLines(names, [leader.name]);
  const seen = new Set(names.map((x) => x.name));
  const replays = observed.filter((r) => r.names.every((n) => seen.has(n)));
  const routes = [...stories, ...replays];
  const noLeader = routes.filter((s) => !s.names.includes(leader.name));
  return {
    lands,
    library: n,
    ...counts,
    setup: landAndRamp(n, lands, counts.early),
    interaction: chance(n, counts.fast, 10, 1),
    trigger: trigger
      ? {
          types: trigger.types,
          printed: hits,
          followUps,
          joint: setupThenPayoff(n, lands, counts.early, followUps),
          seenIn13: chance(n, hits, 13, 1),
        }
      : undefined,
    supportedLines: routes.length,
    independentLines: noLeader.length,
    sequences: routes.slice(0, 3).map((r) => ({
      title: r.title,
      steps: r.steps,
      source: r.source,
      names: r.names,
      requiresCommander: r.names.includes(leader.name),
      breakPoint: r.caveat,
    })),
    interpretation:
      "Draw access before mulligans, not castability. Setup = two land slots and one separate cheap mana effect in nine. Interaction = a cheap answer in ten. Joint = setup in nine AND a separate printed trigger creature in thirteen, excluding cheap ramp from the payoff pool. Conditional costs, colors and timing still matter. Missing lines mean unknown coverage. Replays show examples, not guaranteed wins.",
  };
}
export function listFacts(deck: Deck, dictionary: Record<string, Card>) {
  return deck.nonlands.map((c) => dictionary[c.oracleId]).filter((c): c is Card => !!c);
}
export function decisionEvidence(deck: Deck, dictionary: Record<string, Card>) {
  const cards = listFacts(deck, dictionary);
  if (cards.length !== deck.nonlands.length) return { unresolved: deck.nonlands.length - cards.length };
  return auditList(
    deck.commander,
    cards,
    deck.landCount,
    deck.lands.map((c) => c.name),
  );
}

export function candidateEvidence(deck: Deck, dict: Record<string, Card>, text = "", extra: string[] = []) {
  const b = playerBrief(text);
  const known = new Set(deck.nonlands.map((c) => c.oracleId));
  const extras = new Set(extra.map(front));
  const trigger = supporter(deck.commander.oracleText ?? "");
  const rows = Object.values(dict)
    .filter(
      (c) =>
        !known.has(c.oracleId) && !c.isLand && c.commanderLegal && c.oracleId !== deck.commander.oracleId,
    )
    .map((c) => {
      const tags = functionsOf(c);
      const fits = !!trigger?.accept(c);
      const priority =
        b.named?.add === front(c.name)
          ? 1000
          : extras.has(front(c.name))
            ? 100
            : b.role && tags[b.role]
              ? 24
              : 0;
      const relevance =
        priority +
        Number(fits) * 7 +
        Number(tags.early) * 4 +
        Number(tags.fast) * 3 +
        Number(tags.repeat) * 3 +
        Number(tags.protection) * 2;
      return { c, tags, fits, relevance };
    })
    .sort((a, b) => b.relevance - a.relevance || a.c.name.localeCompare(b.c.name));
  const picks = new Set(rows.slice(0, 16));
  // Let the critic compare functional themed options against its normal short list.
  for(const row of rows.filter(r=>r.c.fitPick&&r.relevance>0)
    .sort((a,b)=>(b.relevance+(b.c.fitPick?.bonus??0))-(a.relevance+(a.c.fitPick?.bonus??0))).slice(0,6))picks.add(row);
  for (const k of counters) for (const row of rows.filter((r) => r.tags[k]).slice(0, 4)) picks.add(row);
  for (const row of rows.filter((r) => r.fits).slice(0, 7)) picks.add(row);
  return [...picks].map(({ c }) => [c.name, c.manaValue, c.typeLine, c.oracleText.slice(0, 460)]);
}
function delta(before: ReturnType<typeof auditList>, after: ReturnType<typeof auditList>) {
  const labels = { setup: "Two lands + ramp in nine", interaction: "Cheap answer in ten" };
  const notes: string[] = [];
  for (const k of ["setup", "interaction"] as const)
    if (before[k] !== after[k] && before[k] != null && after[k] != null)
      notes.push(labels[k] + " " + before[k] + "% → " + after[k] + "%.");
  if (before.trigger && after.trigger && before.trigger.printed !== after.trigger.printed)
    notes.push(
      "Printed " +
        before.trigger.types.join(" or ") +
        " support " +
        before.trigger.printed +
        " → " +
        after.trigger.printed +
        ".",
    );
  if (
    before.trigger?.joint != null &&
    after.trigger?.joint != null &&
    before.trigger.joint !== after.trigger.joint
  )
    notes.push(
      "Setup and a separate matching creature " + before.trigger.joint + "% → " + after.trigger.joint + "%.",
    );
  if (before.repeat !== after.repeat)
    notes.push("Potential repeat draw sources " + before.repeat + " → " + after.repeat + ".");
  if (before.protection !== after.protection)
    notes.push("Protection " + before.protection + " → " + after.protection + ".");
  return notes;
}
function shortRule(c: Card) {
  const rule =
    c.oracleText
      .replace(/\([^()]*\)/g, "")
      .replace(/\s+/g, " ")
      .trim() || c.typeLine;
  return rule.length > 375 ? rule.slice(0, 372) + "…" : rule;
}
export function screenChange(args: {
  landfall?: boolean;
  original: Deck;
  before: Deck;
  after: Deck;
  swap: Swap;
  dict: Record<string, Card>;
  text?: string;
  bracket: number;
  review: boolean;
  repair?: boolean;
}): { reject?: string; reason: string; pickReason?: string; rank: number } {
  const { original, before, after, swap, dict, review, repair } = args;
  const brief = playerBrief(args.text);
  const reject = (reject: string) => ({ reject, reason: "", rank: 0 });
  const cut = front(swap.cut),
    add = front(swap.add);
  if (
    brief.keep.includes(cut) ||
    ["keep ", "don't cut ", "do not cut ", "protect ", "don't remove "].some((p) => brief.q.includes(p + cut))
  )
    return reject("PROTECTED_BY_PLAYER");
  const exact = brief.named;
  if (review && !repair) {
    if (brief.redesign) return reject("REDESIGN_REQUIRES_PREVIEW");
    if (brief.informational) return reject("INFORMATION_ONLY");
    if (exact && (exact.cut !== cut || exact.add !== add)) return reject("OUTSIDE_NAMED_SWAP");
    if (
      !original.nonlands.some((c) => front(c.name) === cut) ||
      original.nonlands.some((c) => front(c.name) === add)
    )
      return reject("NOT_STANDALONE");
  }
  const out = before.nonlands.find((c) => front(c.name) === cut),
    inc = after.nonlands.find((c) => front(c.name) === add);
  if (!out || !inc) return { reason: swap.reason, rank: 0 }; // Land repairs have a separate source audit.
  const a = dict[out.oracleId],
    b = dict[inc.oracleId];
  if (!a || !b) return reject("UNRESOLVED_RULES");
  if (
    !b.commanderLegal ||
    !b.colorIdentity ||
    b.colorIdentity.some((k) => !before.commander.colorIdentity.includes(k))
  )
    return reject("ILLEGAL_ADDITION");
  const source = functionsOf(a),
    target = functionsOf(b);
  const goal = review && !repair ? brief.role : undefined;
  if (goal && (!target[goal] || (goal === "ramp" && !target.early && /early|faster/.test(brief.q))))
    return reject("MISSES_REQUESTED_ROLE");
  const clean = (deck: Deck) => [deck.commander, ...deck.nonlands, ...deck.lands].map((c) => c.name);
  const level = Math.max(1, Math.min(5, args.bracket)) as 1 | 2 | 3 | 4 | 5;
  const prior = assessCommanderBracket(clean(before), level),
    next = assessCommanderBracket(clean(after), level);
  if (next.minimumBracket > Math.max(level, prior.minimumBracket)) return reject("RAISES_BRACKET_ABOVE_GOAL");
  const originalCards = listFacts(original, dict),
    base = listFacts(before, dict);
  if (review && base.length !== before.nonlands.length) return reject("INCOMPLETE_COMPARISON");
  // The new card inherits the cut's requirement, including on repair passes.
  // A residual role tag must not make an unrelated card count toward a type quota.
  if (!review && !exact && next.minimumBracket >= prior.minimumBracket &&
      /qualif|changeling|(?:tribal|kindred) (?:bod|creatur)|creature density/i.test((out.primaryArchitectRequirement ?? "").replaceAll("_"," "))) {
    const lost = commanderDemands(before.commander).find(d => /number of /i.test(d.event) && d.accepts(a) && !d.accepts(b));
    if (lost) return reject("BREAKS_COUNTED_INPUT:" + lost.event);
  }
  const audit = (list: Card[]) =>
    auditList(
      before.commander,
      list,
      before.landCount,
      before.lands.map((c) => c.name),
    );
  const initial = audit(originalCards),
    pre = audit(base),
    post = audit(listFacts(after, dict));
  const standalone = audit(originalCards.map((c) => (c.oracleId === a.oracleId ? b : c)));
  if (
    review &&
    assessCommanderBracket(
      [original.commander.name, ...standaloneNames(), ...original.lands.map((c) => c.name)],
      level,
    ).minimumBracket > Math.max(level, assessCommanderBracket(clean(original), level).minimumBracket)
  )
    return reject("DEPENDS_ON_ANOTHER_BRACKET_CUT");
  function standaloneNames() {
    return originalCards.map((c) => (c.oracleId === a.oracleId ? b.name : c.name));
  }
  if (!repair && !exact) {
    const improvesBracket = next.minimumBracket < prior.minimumBracket;
    if (!improvesBracket) {
      const engineLoss = lostEngineInput(before.commander,base,a,b,!!args.landfall);
      if(engineLoss && !goal) return reject(engineLoss);
      if (pre.independentLines && !post.independentLines) return reject("REMOVES_LAST_FALLBACK");
      if (pre.supportedLines > 0 && !post.supportedLines) return reject("REMOVES_LAST_KNOWN_LINE");
      if (review && goal && source.fast && !target.fast) return reject("LOSES_EARLY_ANSWER");
      if (pre.early > post.early && post.early < 8 && (before.commander.manaValue ?? 0) >= 5)
        return reject("EARLY_MANA_LOSS");
      if (pre.fast > post.fast && post.fast < 5) return reject("EARLY_ANSWER_LOSS");
      if (pre.protection > 0 && !post.protection) return reject("REMOVES_LAST_PROTECTION");
      if (
        goal &&
        source[goal] &&
        !(goal === "draw" && target.repeat && !source.repeat) &&
        !(goal === "ramp" && target.early && !source.early) &&
        !(goal === "answers" && target.fast && !source.fast)
      )
        return reject("NO_VERIFIED_ROLE_GAIN");
      if (review && initial.trigger && post.trigger && initial.trigger.printed - post.trigger.printed > 2)
        return reject("DILUTES_COMMANDER_SUPPORT");
    }
  }
  const loss =
    Number(source.early && !target.early) +
    Number(source.fast && !target.fast) +
    Number(source.selection && !target.selection) +
    Number(source.protection && !target.protection);
  const dualPurpose =
    target.ramp && target.repeat && !source.ramp && (b.manaValue ?? 10) < (before.commander.manaValue ?? 0);
  const entrySupport =
    goal === "draw"
      ? entryDrawSupport(
          b,
          originalCards.filter((c) => c.oracleId !== a.oracleId),
        )
      : 0;
  const rank =
    Number(entrySupport >= 12) * 10 +
    Number(dualPurpose) * 4 +
    Number(target.early && !source.early) * 4 +
    Number(target.fast && !source.fast) * 3 +
    Number(target.repeat && !source.repeat) * 3 +
    Number(target.protection && !source.protection) * 2 -
    4 * loss +
    Math.sign((a.manaValue ?? 0) - (b.manaValue ?? 0)) +
    (standalone.trigger?.printed ?? 0) -
    (initial.trigger?.printed ?? 0);
  const changes = delta(review ? initial : pre, review ? standalone : post);
  if (entrySupport)
    changes.push(
      entrySupport +
        " other creatures in the library meet the printed power threshold. Their entry can draw before combat.",
    );
  else if (goal === "draw" && /combat damage/i.test(b.oracleText))
    changes.push("This draw plan depends on combat damage.");
  if (dualPurpose)
    changes.push(
      "Provides mana before your commander and can draw later. Check the conditions for each use.",
    );
  if (source.selection && !target.selection) changes.push("Costs an early card selection effect.");
  const rule = "Gain · " + shortRule(b) + " Give up · " + shortRule(a);
  return { rank, reason: [changes.join(" "), rule].filter(Boolean).join(" "), pickReason: shortRule(b) };
}

// Never trade a resolved construction defect for an attractive statistic.
// At equal grade and fitness, use Pareto dominance rather than inventing a scalar "power" score.
export function dominates(a?: ReturnType<typeof auditList>, b?: ReturnType<typeof auditList>) {
  if (
    !a ||
    !b ||
    a.library !== b.library ||
    a.lands !== b.lands ||
    a.trigger?.types.join() !== b.trigger?.types.join()
  )
    return false;
  const vector = (r: typeof a) => [
    r.early,
    r.fast,
    r.draw,
    r.repeat,
    r.protection,
    r.recovery,
    r.selection,
    r.independentLines,
    r.supportedLines,
    r.trigger?.printed ?? 0,
    r.trigger?.joint ?? 0,
  ];
  const u = vector(a),
    v = vector(b);
  return u.every((n, i) => n >= v[i]) && u.some((n, i) => n > v[i]);
}

// Compare conditional combat draws with a printed, independently verifiable entry trigger.
// Only reuse a cut already proposed by the critic. All ordinary swap checks still run.
export function entryDrawSupport(engine: Card, cards: Card[]) {
  const match = engine.oracleText.match(
    /whenever a creature (?:you control )?with power (\d+) or greater enters(?: under your control)?, (?:you may )?draw a card/i,
  );
  if (!match) return 0;
  return cards.filter(
    (c) => /\bCreature\b/.test(c.typeLine) && c.printedPower != null && c.printedPower >= Number(match[1]),
  ).length;
}
export function drawComparison(
  deck: Deck,
  dict: Record<string, Card>,
  proposed: Swap[],
  accepted: Swap[],
  text?: string,
) {
  const { q, role, limit, named } = playerBrief(text);
  if (
    role !== "draw" ||
    named ||
    !limit ||
    !proposed.length ||
    !accepted.length ||
    accepted.length >= limit ||
    !/^(?:(?:can you |please )?(?:give me |add |i need |i want |suggest |recommend ))?(?:more |better )?card draw$/.test(
      q,
    )
  )
    return;
  const cards = listFacts(deck, dict);
  const catalog = new Map(Object.values(dict).map((c) => [c.name, c]));
  if (!accepted.every((s) => /combat damage/i.test(catalog.get(s.add)?.oracleText ?? ""))) return;
  const slot = proposed.find(
    (p) => !accepted.some((s) => s.cut === p.cut) && cards.some((c) => c.name === p.cut),
  );
  if (!slot) return;
  const options = Object.values(dict).filter(
    (c) =>
      c.commanderLegal &&
      !c.isLand &&
      (c.manaValue ?? 9) <= 4 &&
      !cards.includes(c) &&
      !proposed.some((p) => p.add === c.name) &&
      c.colorIdentity.every((k) => deck.commander.colorIdentity.includes(k)),
  );
  const matches = options
    .map((c) => ({
      c,
      n: entryDrawSupport(
        c,
        cards.filter((x) => x.name !== slot.cut),
      ),
    }))
    .filter((r) => r.n >= 12)
    .sort(
      (a, b) => b.n - a.n || (a.c.manaValue ?? 0) - (b.c.manaValue ?? 0) || a.c.name.localeCompare(b.c.name),
    );
  if (matches.length)
    return { cut: slot.cut, add: matches[0].c.name, reason: "Compare an entry trigger before combat." };
}
