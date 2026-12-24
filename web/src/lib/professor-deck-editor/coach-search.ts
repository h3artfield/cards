import { repeatedFace } from "../collection/owned-index";
import { triggerAccess } from "./trigger-access";
import { drawLimit, drawSetup } from "./draw-quality";
import { hasRecoveryTarget, losesOpeningPlay } from "./swap-guards";
import { matchedHands } from "./matched-hands";
import { planChanges, diagnose, jobsOf, jobs, type Evidence, type Piece, type Plan } from "./workshop";
import {
  isLand,
  manaFits,
  meaningful,
  runExperiments,
  upgradeAdvice,
  sampleSize,
  fingerprint,
} from "./experiments";
import { matchup } from "./matchup";
import { pins, type Rules, type Ref } from "./coach-goals";
import { planCart, type BridgeRow } from "./deck-bridge";

type Trial = ReturnType<typeof runExperiments>[number];
type Supply = { from: "binder" | "cart" | "shop" | "unknown"; cents: number | null };
export type Choice = {
  proof: ReturnType<typeof roleProof>;
  trial: Trial;
  advice: ReturnType<typeof upgradeAdvice>;
  supply: Supply;
  check: string;
  gain: number;
  replay?: string;
};
export type Findings = {
  choices: Choice[];
  stages: string[];
  why: string;
  pairs: Evidence["pairs"];
  rules: Rules;
  revision: number;
  pool: Piece[];
};
export const cost = (row?: BridgeRow): Supply => {
  if (row?.owned) return { from: "binder", cents: 0 };
  const offer = row && planCart([row], true);
  if (offer?.covered) return { from: "cart", cents: 0 };
  if (offer?.count) return { from: "shop", cents: Math.round(offer.price * 100) };
  return { from: "unknown", cents: null };
};
export const available = (s: Supply, r: Rules) =>
  (!r.owned || s.from === "binder") && (r.cap === null || (s.cents !== null && s.cents <= r.cap));
export function holdings(row: BridgeRow) {
  const groups = new Map<string, number>();
  for (const item of row.held) {
    const label =
      [item.setName, item.cardNumber, item.finish].filter(Boolean).join(" ") || "Printing unspecified";
    groups.set(label, (groups.get(label) ?? 0) + (item.quantity ?? 1));
  }
  const versions = Array.from(groups, ([label, n]) => n + " × " + label);
  return (
    row.card.name +
    " · " +
    row.owned +
    " in your binder" +
    (versions.length ? " · " + versions.join(", ") : "") +
    "."
  );
}
export function stockDetails(row: BridgeRow, cap: number | null) {
  const listings = row.offers.map((c) =>
    [
      c.setName ?? c.setCode,
      c.collectorNumber,
      c.finish,
      c.condition,
      "$" + c.unitPrice.toFixed(2),
      c.quantity ? c.quantity + " in cart" : "",
      cap !== null && Math.round(c.unitPrice * 100) > cap ? "over limit" : "",
    ]
      .filter(Boolean)
      .join(" · "),
  );
  return listings.length ? listings.join("\n") : "No purchasable listings at this shop.";
}
export function sourceLine(s: Supply) {
  return s.from === "binder"
    ? "Already in your binder"
    : s.from === "cart"
      ? "Already in your cart"
      : s.from === "shop"
        ? "$" + (s.cents! / 100).toFixed(2) + " at this shop"
        : "Price unverified";
}
export const identify = (p: Plan) => ({ out: p.out!.name, add: p.add.name });
const matches = (p: Plan, r: Ref) => p.out?.name === r.out && p.add.name === r.add;
export type SearchTools = {
  owned: () => Promise<Evidence | null>;
  stock: (cards: Piece[], quote: boolean) => Promise<BridgeRow[]>;
  progress?: (line: string) => void;
};
// The role tag identifies possibilities. Check what the card actually supplies
// and whether this list can meet a trigger before counting it as progress.
export function roleProof(card: Piece, cards: Piece[], goal: Rules["goal"]) {
  const text = card.oracleText.replace(/\([^()]*\)/g, "");
  const lines = text.split("\n");
  const line = lines.find((l) =>
    goal === "Draw"
      ? /\bdraw (?:a|two|three|x|\d+) cards?|exile the top/i.test(l)
      : goal === "Ramp"
        ? /\badd [^{.]*\{|search your library|less to cast/i.test(l)
        : goal === "Answers"
          ? /\b(?:exile|destroy|counter) target/i.test(l)
          : false,
  );
  const answer = (fit: number, evidence: string) => ({ fit, evidence, line });
  if (goal === "Draw") {
    const limit = drawLimit(card);
    if (limit) return answer(-2, limit);
    const setup = drawSetup(card);
    if (setup) return answer(0, setup);
    if (
      /exile the top (?:two|three|\d+) cards of your library/i.test(text) &&
      /may (?:play|cast)/i.test(text) &&
      /until|this turn/i.test(text)
    )
      return answer(
        1,
        "Temporary access from exile. You must play the cards before the window closes and pay their costs. Unused cards stay exiled.",
      );
    if (/commander creatures you own have [^\n]*draw/i.test(text))
      return answer(1, "You need a commander to enter or leave while this effect is active.");
    if (
      /discard (?:a|one) card[^\n]*draw a card|draw a card[^\n]*discard a card|draw three cards[^\n]*put two cards[^\n]*library/i.test(
        text,
      ) &&
      !lines.some((l) => /whenever.+draw/.test(l) && !/discard/i.test(l))
    )
      return answer(-2, "This filters cards. It doesn’t produce a net extra card by itself.");
    const threshold = text.match(/creature (?:you control )?with power (\d+) or greater enters/i);
    if (threshold) {
      const n = cards
        .filter((c) => /\bCreature\b/.test(c.typeLine) && c.power != null && c.power >= +threshold[1])
        .reduce((n, c) => n + c.quantity, 0);
      return answer(
        n >= 9 ? 3 : n >= 4 ? 1 : 0,
        n +
          " creatures with known printed power meet the " +
          threshold[1] +
          "+ trigger. Tokens and buffs can change that.",
      );
    }
    const kind = text.match(/whenever (?:another |an? )?([A-Za-z]+) you control enters/i)?.[1];
    if (kind && kind.toLowerCase() !== "creature" && kind.toLowerCase() !== "permanent") {
      const n = cards
        .filter((c) =>
          c.typeLine
            .toLowerCase()
            .split(/[^a-z]+/)
            .includes(kind.toLowerCase()),
        )
        .reduce((k, c) => k + c.quantity, 0);
      return answer(
        n >= 10 ? 3 : n >= 5 ? 1 : 0,
        "There are " +
          n +
          " printed " +
          kind +
          " cards for the entry trigger. Check timing and any counter cost.",
      );
    }
    if (/draw (?:two|three|four) cards/i.test(text) && !/discard|sacrifice|unless/i.test(text))
      return answer(2, "Multiple cards from a single effect. Check any trigger or timing requirement.");
    if (
      /\bdraw a card/i.test(text) &&
      !/\bwhenever|at the beginning|(?:\{T\}|pay [\w ]+): draw/i.test(text) &&
      /\bInstant|Sorcery/.test(card.typeLine)
    )
      return answer(
        0,
        "A single draw replaces the spell. It can improve selection without increasing hand size.",
      );
  }
  if (goal === "Ramp") {
    if (/whenever [^\n]*second card/i.test(text))
      return answer(
        -1,
        "This needs a second draw before it can supply mana. It is a payoff, not reliable early acceleration.",
      );
    if (
      /^(?:\{T\}: Add |Search your library for [^.]*land[^.]*battlefield)/im.test(text) &&
      !/\bspend this mana only/i.test(text)
    )
      return answer(2, "Direct acceleration. Check when the new source becomes usable.");
  }
  return answer(1, "");
}
export function deckBlockers(cards: Pick<Piece, "name" | "quantity" | "unknown" | "typeLine">[]) {
  const total = cards.reduce((n, c) => n + c.quantity, 0);
  const issues: string[] = [];
  if (total !== 100) {
    const delta = Math.abs(100 - total);
    issues.push(
      "I count " +
        total +
        " cards including the command zone. " +
        (total < 100 ? "Add " : "Remove ") +
        delta +
        (delta === 1 ? " card" : " cards") +
        " before comparing full lists.",
    );
  }
  const inserts = cards
    .filter((c) => repeatedFace(c.name) || /^Art Series\b/i.test(c.typeLine))
    .map((c) => repeatedFace(c.name) ?? c.name);
  if (inserts.length)
    issues.push(
      "Check the Art Series " +
        (inserts.length > 1 ? "entries for " : "entry for ") +
        inserts.join(", ") +
        ". Choose a playable printing in the deck. An art insert cannot fill that slot.",
    );
  const unresolved = cards.filter((c) => c.unknown && !repeatedFace(c.name)).map((c) => c.name);
  if (unresolved.length)
    issues.push(
      "Resolve " +
        unresolved.slice(0, 4).join(", ") +
        (unresolved.length > 4 ? " and " + (unresolved.length - 4) + " more" : "") +
        " against the card catalog.",
    );
  return issues.join(" ");
}
export async function investigate(
  original: Evidence,
  rules: Rules,
  tools: SearchTools,
  focus = "",
  recall?: Ref[],
  cycle: string[] = [],
  prior: Ref[] = [],
) {
  const stages: string[] = [];
  const result: Findings = {
    choices: [],
    stages,
    why: "",
    pairs: original.pairs,
    rules,
    revision: original.revision,
    pool: [],
  };
  function stop(why: string) {
    result.why = why;
    return result;
  }
  const locked = pins(rules, original.cards);
  const restricted = rules.owned || rules.cap !== null;
  if (focus && locked.includes(focus))
    return stop(focus + " is protected. Choose another cut or clear that pin.");
  tools.progress?.("Checking your saved list, protected cards and bracket…");
  const before = diagnose(original.cards, rules.target, original.pairs);
  const blockers = deckBlockers(original.cards);
  if (!before.complete || blockers) return stop(blockers || "Finish a resolved 100-card list first.");
  stages.push(locked.length + " protected");
  let owned: Evidence | null = null;
  if (restricted || recall) {
    tools.progress?.("Matching legal additions to the cards you own…");
    owned = await tools.owned();
    if (owned && (owned.revision !== original.revision || owned.cards.length !== original.cards.length))
      return stop("The deck changed. Refresh it and try again.");
  }
  const all = new Map<string, Piece>();
  for (const c of [...(rules.owned && owned ? [] : original.pool), ...(owned?.pool ?? [])]) {
    if (
      !c.unknown &&
      !c.isCommander &&
      c.oracleId &&
      !rules.reject.includes(c.name) &&
      !cycle.includes(c.name) &&
      !original.cards.some((v) => v.oracleId === c.oracleId)
    )
      all.set(c.oracleId, c);
  }
  const pairs = owned
    ? rules.owned
      ? owned.pairs
      : owned.pairs && original.pairs
        ? [...original.pairs, ...owned.pairs]
        : null
    : original.pairs;
  result.pairs = pairs;
  const pool = [...all.values()];
  const requested = jobs.find((j) => j === rules.goal);
  const filter = pool.filter((c) => !requested || jobsOf(c).includes(requested));
  const conditional = (c: Piece) =>
    Number(/whenever|if you|when you|only if|as long as/i.test(c.oracleText)) * 3 +
    Number(/discard a card|discard two cards/i.test(c.oracleText)) * 3 +
    Number((c.mv ?? 5) > rules.turn) * 5 +
    Number(!/\b(?:sorcery|instant)\b/i.test(c.typeLine));
  const wanted = recall
    ? filter.filter((c) => recall.some((ref) => ref.add === c.name))
    : filter.sort((a, b) => conditional(a) - conditional(b) || (a.mv ?? 8) - (b.mv ?? 8));
  stages.push(wanted.length + " candidates");
  if (!wanted.length)
    return stop(
      rules.owned
        ? "No eligible binder additions matched this goal. I kept the ownership limit."
        : "No eligible additions matched this goal. Try a different role or undo an exclusion.",
    );
  const supply = new Map<string, Supply>();
  const collect = (rows: BridgeRow[]) => {
    for (const r of rows) supply.set(r.card.oracleId, cost(r));
  };
  collect(await tools.stock(wanted, false));
  let stockFailed = false;
  if (restricted && !rules.owned) {
    tools.progress?.("Checking available printings and the price limit…");
    const shop = wanted.filter((c) => supply.get(c.oracleId)?.from !== "binder");
    if (shop.length)
      try {
        collect(await tools.stock(shop, true));
      } catch {
        stockFailed = true;
      }
  }
  const eligible = wanted.filter((c) => available(supply.get(c.oracleId) ?? cost(), rules));
  result.pool = eligible;
  if (restricted) stages.push(eligible.length + (rules.owned ? " owned" : " in budget"));
  if (stockFailed) stages.push("Shop unavailable");
  if (!eligible.length)
    return stop(
      stockFailed
        ? "Shop lookup failed and no owned alternative qualified. I didn’t use estimated prices."
        : rules.owned
          ? "No verified owned cards matched this goal. Try a different role or allow shopping."
          : "Nothing verified fits this limit. Try a different role or raise the budget.",
    );
  const data = { ...original, pairs, pool: eligible };
  tools.progress?.("Checking what each cut gives up and comparing matched hands…");
  const rank = (pool: Piece[], cut: string) =>
    planChanges({ ...data, pool }, rules.target, rules.goal, locked, cut);
  const proposed = recall
    ? recall.flatMap((ref) =>
        rank(
          eligible.filter((c) => c.name === ref.add),
          ref.out,
        ).filter((p) => matches(p, ref)),
      )
    : rank(eligible, focus);
  // A generic role match is not evidence of a matchup answer. Screen matching
  // cards independently so popular off-goal staples cannot crowd them out.
  const hit = new Set(rules.lane ? matchup(eligible, rules.lane, rules.turn).hits : []);
  if (!recall && hit.size) proposed.unshift(...rank([...hit], focus));
  if (!recall && requested === "Draw")
    proposed.unshift(
      ...rank(
        eligible.filter((c) => !drawLimit(c)),
        focus,
      ),
    );
  const seen = new Set<string>();
  const proof = (p: Plan) => roleProof(p.add, original.cards, rules.goal).fit;
  if (!recall && requested) proposed.sort((a, b) => proof(b) - proof(a));
  // The global ranking is truncated. Keep the previous front-runners
  // in the trial when the user opens the budget and screen inexpensive cards separately.
  if (!recall && restricted && eligible.length > 12) {
    const cheap = [...eligible].sort(
      (a, b) =>
        (supply.get(a.oracleId)?.cents ?? Infinity) - (supply.get(b.oracleId)?.cents ?? Infinity) ||
        (a.mv ?? 99) - (b.mv ?? 99),
    );
    proposed.splice(4, 0, ...rank(cheap.slice(0, 10), focus).slice(0, 4));
  }
  if (!recall && prior.length)
    proposed.unshift(
      ...prior.flatMap((ref) =>
        rank(
          eligible.filter((c) => c.name === ref.add),
          ref.out,
        ).filter((p) => matches(p, ref) && (!focus || ref.out === focus)),
      ),
    );
  const plans = proposed
    .filter(
      (p) =>
        p.out &&
        !locked.includes(p.out.name) &&
        // A remembered proposal passes its cut as a search hint. Only an
        // explicit player focus may override the automatic safety checks.
        (focus===p.out.name || rules.goal==="Bracket" ||
          (!losesOpeningPlay(p.out,p.add,rules.target) && hasRecoveryTarget(p.add,original.cards,p.out))) &&
        !seen.has(p.add.oracleId) &&
        seen.add(p.add.oracleId) &&
        (!requested ||
          !jobsOf(p.out).includes(requested) ||
          (requested === "Draw" && !!drawLimit(p.out)) ||
          (p.add.mv ?? 99) < (p.out.mv ?? 0)),
    )
    .slice(0, 12);
  if (!plans.length && !recall && before.policy.minimumBracket > rules.target)
    return stop(
      "This list already has a bracket " +
        before.policy.minimumBracket +
        " minimum. Try “Now try bracket " +
        before.policy.minimumBracket +
        "” or remove the existing flags first.",
    );
  if (!plans.length)
    return stop(
      recall
        ? "I can’t verify the same options under the current constraints. Ask for fresh choices."
        : "The eligible cards would cost a protected role, miss your goal or violate a deck constraint. I have no verified swap.",
    );
  if (!restricted)
    try {
      collect(
        await tools.stock(
          plans.map((p) => p.add),
          true,
        ),
      );
    } catch {
      stages.push("Shop unavailable");
    }
  const trials = runExperiments(data, plans, rules.target, rules.lane ?? "Sweepers", rules.turn);
  stages.push(trials.length + " trials", sampleSize.toLocaleString("en-US") + " deals each");
  const evidence = original.replays ?? [];
  const beforeId = evidence.length && globalThis.crypto?.subtle ? await fingerprint(original.cards) : null;
  for (const t of trials) {
    const supplyFor = supply.get(t.plan.add.oracleId) ?? cost();
    const after = diagnose(t.cards, rules.target, pairs);
    if (
      after.policy.minimumBracket > rules.target ||
      after.conflicts.some((issue) => !before.conflicts.includes(issue)) ||
      !available(supplyFor, rules)
    )
      continue;
    const advice = upgradeAdvice(t, rules.goal);
    const proof = roleProof(t.plan.add, t.cards, rules.goal);
    const sequence =
      rules.goal === "Draw" && proof.fit > 0 ? triggerAccess(original.cards, t.plan, rules.turn) : undefined;
    if (sequence) {
      proof.evidence = [sequence.proof, proof.evidence].filter(Boolean).join(" ");
      if (!sequence.paired) proof.fit = 0;
      else if (sequence.paired * 2 < sequence.ready) proof.fit = Math.min(1, proof.fit);
    }
    if (proof.fit <= 0 && proof.evidence) {
      if (!advice.risks.includes(proof.evidence)) advice.risks.unshift(proof.evidence);
      if (advice.stance === "trial") {
        advice.stance = "tradeoff";
        advice.reason = proof.evidence;
      }
    }
    const scenario = t.metrics.at(-1)!;
    const role = t.metrics.find((m) => m.label === rules.goal);
    const key =
      role ??
      (rules.lane
        ? scenario
        : t.metrics
            .filter((m) => m !== scenario && m.plus > m.minus)
            .sort((a, b) => b.plus - b.minus - (a.plus - a.minus))[0]);
    const gain = key ? key.plus - key.minus : 0;
    const check = key
      ? key.label +
        (role ? " access" : "") +
        " by turn " +
        rules.turn +
        " · " +
        ((100 * key.before) / sampleSize).toFixed(1) +
        "% → " +
        ((100 * key.after) / sampleSize).toFixed(1) +
        "%"
      : "No clear change by turn " + rules.turn;
    if (rules.lane && (!meaningful(scenario) || scenario.plus <= scenario.minus)) {
      advice.risks.push("No measured gain against " + rules.lane.toLowerCase() + ". " + t.tip);
      if (advice.stance === "trial") {
        advice.stance = "tradeoff";
        advice.reason = "Helps the requested role but hasn’t improved the matchup check.";
      }
    }
    if (before.conflicts.length && after.conflicts.length) {
      advice.risks.push("This list still has bracket flags. " + after.conflicts[0]);
      if (advice.stance === "trial") advice.stance = "tradeoff";
    }
    if (pairs === null) {
      advice.risks.push("Two-card combo coverage is incomplete.");
      if (advice.stance === "trial") advice.stance = "unclear";
    }
    let replay: string | undefined;
    if (beforeId) {
      const afterId = await fingerprint(t.cards);
      replay = evidence.find((r) => r.before === beforeId && r.after === afterId && r.variant.valid)?.note;
    }
    result.choices.push({ proof, trial: t, advice, supply: supplyFor, check, gain, replay });
  }
  if (!recall) result.choices.sort(compareQuality);
  result.choices = result.choices.slice(0, 3);
  if (!result.choices.length && before.policy.minimumBracket > rules.target)
    return stop(
      "The original list has a bracket " +
        before.policy.minimumBracket +
        " minimum. No single eligible change reaches bracket " +
        rules.target +
        ". Try “Now try bracket " +
        before.policy.minimumBracket +
        "” or remove the existing flags first.",
    );
  if (!result.choices.length)
    return stop(
      "No tested swap cleared the requested bracket and constraints. Check the Bracket tab for issues already in your list.",
    );
  if (!result.choices.some((c) => c.advice.stance === "trial"))
    result.why = "I’d keep the original for now. These are comparisons, not confirmed upgrades.";
  return result;
}
const score = (c: Choice) => ({ trial: 3, tradeoff: 2, unclear: 1, keep: 0 })[c.advice.stance];

export function compareQuality(a: Choice, b: Choice) {
  const price = (c: Choice) => c.supply.cents ?? Number.MAX_SAFE_INTEGER;
  return (
    score(b) - score(a) ||
    Number(a.proof.fit <= 0) - Number(b.proof.fit <= 0) ||
    b.proof.fit - a.proof.fit ||
    b.gain - a.gain ||
    price(a) - price(b)
  );
}
export function recommendation(choices: Choice[]) {
  const [best, other] = [...choices].sort(compareQuality);
  if (!best) return { text: "I need verified choices first.", focus: 0 };
  const focus = choices.indexOf(best);
  const yes = best.advice.stance === "trial" && best.proof.fit > 0;
  const label = best.trial.plan.add.name;
  const reason =
    other && compareQuality(best, other) === 0
      ? "It ties on the measured factors. My tie-break is the first displayed option."
      : other && score(best) > score(other)
        ? "The alternative has a stronger warning."
        : other && best.proof.fit > other.proof.fit
          ? "It has stronger support for the requested role."
          : other && best.gain > other.gain
            ? "It gained more matched hands on the requested check."
            : other &&
                best.supply.cents != null &&
                other.supply.cents != null &&
                best.supply.cents < other.supply.cents
              ? "The measured checks tie and it costs less."
              : "";
  return {
    focus,
    text: [
      yes
        ? "I’d test " + label + " first."
        : "I’d keep the current list. The closest candidate is " + label + ".",
      reason,
      explainChoice(best),
      ...choices
        .filter((c) => c !== best)
        .map(
          (c) =>
            "Compared with " +
            c.trial.plan.add.name +
            " · " +
            c.check +
            ". " +
            (c.advice.risks[0] ?? c.advice.reason),
        ),
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
export function choiceEvidence(c: Choice) {
  return [sourceLine(c.supply), c.check, c.proof.evidence, c.advice.reason, ...c.advice.risks, c.replay]
    .filter(Boolean)
    .join(" ")
    .slice(0, 390);
}
export function explainChoice(c: Choice, full = false) {
  const p = c.trial.plan;
  const notes = [
    p.out!.name + " → " + p.add.name + ".",
    sourceLine(c.supply) + ".",
    c.check + ".",
    c.advice.reason,
  ];
  const lost = p
    .out!.oracleText.replace(/\([^()]*\)/g, "")
    .split("\n")
    .map((s) => s.trim())
    .find((s) => s.length > 16);
  if (!full && lost && !c.advice.reason.includes(lost))
    notes.push("You give up “" + lost.slice(0, 155) + (lost.length > 155 ? "…" : "") + "”");
  if (c.proof.evidence && !c.advice.reason.includes(c.proof.evidence)) notes.push(c.proof.evidence);
  if (full) {
    const benefit = c.proof.line ?? p.add.oracleText.split("\n").find((s) => s.length > 16);
    const loss = p.out!.oracleText.split("\n").find((s) => s.length > 16);
    if (benefit) notes.push("You gain “" + benefit.slice(0, 250) + "”");
    if (loss) notes.push("You give up “" + loss.slice(0, 250) + "”");
    if (c.trial.gained.length) notes.push("Test with " + c.trial.gained.slice(0, 2).join(" and ") + ".");
    if (c.trial.lost.length)
      notes.push("Check the lost links to " + c.trial.lost.slice(0, 2).join(" and ") + ".");
    notes.push(...c.trial.gated, c.replay ?? "No matched game for this exact change.");
  }
  if (c.advice.risks.length)
    notes.push(
      c.advice.risks
        .filter((r) => !c.advice.reason.includes(r))
        .slice(0, full ? 3 : 1)
        .join(" "),
    );
  return [...new Set(notes.filter(Boolean))].join(full ? "\n" : " ");
}

export function compareKeeps(cards: Piece[], choices: Choice[]) {
  const counts = choices
    .map(({ trial }) => {
      let base = 0,
        after = 0,
        changed = 0;
      const keep = (hand: Piece[]) => {
        const lands = hand.filter(isLand);
        return (
          lands.length >= 2 &&
          lands.length <= 5 &&
          (lands.length >= 3 || hand.some((c) => !isLand(c) && manaFits(c, lands, 2)))
        );
      };
      for (let i = 0; i < sampleSize; i++) {
        const seven = matchedHands(cards, [trial.plan], i + 17).slice(0, 7);
        const a = keep(seven.map((x) => x.old)),
          b = keep(seven.map((x) => x.next));
        base += Number(a);
        after += Number(b);
        changed += Number(a !== b);
      }
      return { base, after, changed, name: trial.plan.add.name };
    })
    .sort((a, b) => b.after - a.after);
  if (!counts.length) return "I need two current versions to compare.";
  const best = counts[0],
    ties = counts.filter((x) => x.after === best.after);
  return [
    "Original · " + best.base + " of " + sampleSize + ".",
    ...counts.map(
      (x) => x.name + " · " + x.after + " (" + (x.after >= x.base ? "+" : "") + (x.after - x.base) + ").",
    ),
    ties.length > 1
      ? "The top options tie."
      : best.after > best.base
        ? "The largest gain came from " + best.name + "."
        : "No option beat the original.",
    "These are matched opening sevens that pass a first screen. Two to five land options, with a payable early spell required on two lands. No mulligans or opponents.",
  ].join(" ");
}
