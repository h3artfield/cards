import {
  diagnose,
  jobs,
  jobsOf,
  type Piece,
  type Plan,
  type Evidence,
  type Goal,
  type Target,
} from "./workshop";
import { matchup, lanes } from "./matchup";
import { matchedHands } from "./matched-hands";
import { playLines } from "./play-lines";
import { drawLimit, drawSetup } from "./draw-quality";
import { winningLines } from "../semantic-visualization/finishes";

export const sampleSize = 2048;
export type Lane = (typeof lanes)[number];
export const isLand = (c: Piece) => !!(c.land || c.flexLand);
const basics: Record<string, string> = {
  Plains: "W",
  Island: "U",
  Swamp: "B",
  Mountain: "R",
  Forest: "G",
  Wastes: "C",
};
export function sources(c: Piece) {
  if (c.produces?.length) return c.produces;
  const name = c.name.replace(/^Snow-Covered /, "");
  return Object.hasOwn(basics, name) ? [basics[name]] : [];
}
// A source can cover at most one pip, even if it can produce all five colors.
// Count direct land colors only. No credit for unmodelled alternate costs.
export function manaFits(card: Piece, lands: Piece[], turn: number) {
  if (card.land || card.mv == null || card.mv > Math.min(turn, lands.length) || !card.manaCost) return false;
  const symbols = Array.from(card.manaCost.split("//")[0].matchAll(/\{([^}]+)\}/g), (m) => m[1]);
  if (!symbols.length || symbols.some((x) => !/^(?:\d+|[WUBRGC](?:\/[WUBRG])?)$/.test(x))) return false;
  const pips = symbols.filter((x) => !Number.isFinite(+x));
  if (pips.length > turn) return false;
  function match(i: number, used: number): boolean {
    if (i === pips.length) return true;
    return lands.some(
      (land, j) =>
        !(used & (1 << j)) &&
        sources(land).some((c) => pips[i].split("/").includes(c)) &&
        match(i + 1, used | (1 << j)),
    );
  }
  return match(0, 0);
}
// Shared with the offline study. No player, outcome, hidden cards or commander identity.
export function openerFeatures(hand: Piece[]) {
  const lands = hand.filter(isLand);
  const spells = hand.filter((c) => !isLand(c));
  const early = spells.filter((c) => manaFits(c, lands, 2));
  const cheapRamp = early.filter((c) => jobsOf({ ...c, roles: [] }).includes("Ramp"));
  return [
    1,
    Math.max(0, 3 - lands.length),
    Math.max(0, lands.length - 3),
    Math.min(early.length, 2),
    Number(!!cheapRamp.length),
    Number(early.some((c) => manaFits(c, lands, 1))),
    Number(spells.some((c) => c.mv === 3 && manaFits(c, lands, 3))),
    Math.min(3, spells.filter((c) => (c.mv ?? 0) >= 5).length),
    Number(early.some((c) => jobsOf({ ...c, roles: [] }).includes("Draw"))),
  ];
}
export function adviseHand(hand: Piece[], bottom: number[], owe: number, kept: boolean, library: Piece[]) {
  const visible = hand.filter((_, i) => !bottom.includes(i));
  const lands = visible.filter(isLand);
  const early = visible
    .filter((c) => !isLand(c) && manaFits(c, lands, 2))
    .sort((a, b) => Number(jobsOf(b).includes("Ramp")) - Number(jobsOf(a).includes("Ramp")));
  const blocked = visible.filter((c) => !isLand(c) && c.mv != null && c.mv <= 2 && !early.includes(c));
  const unseen = kept && owe ? library.slice(0, -owe) : library;
  const n = unseen.length,
    k = unseen.filter(isLand).length;
  const chance = n >= 2 ? Math.round(100 * (1 - ((n - k) * (n - k - 1)) / (n * (n - 1)))) : null;
  const pressure = lands.length < 2 || lands.length > 5 || (lands.length === 2 && !early.length);
  const call = kept
    ? "Plan your next play"
    : bottom.length < owe
      ? "Choose a card to put back"
      : pressure
        ? "Consider a mulligan"
        : early.length
          ? "Lean keep"
          : "Check the first three turns";
  const bottomCard =
    bottom.length < owe
      ? [...visible]
          .filter((c) => (lands.length > 4 ? isLand(c) : !isLand(c)))
          .sort((a, b) => (b.mv ?? 0) - (a.mv ?? 0))[0]
      : null;
  return {
    call,
    lands: lands.length,
    early: early[0]?.name,
    blocked: blocked[0]?.name,
    chance,
    bottom: bottomCard?.name,
    reason: early[0] ? jobsOf(early[0])[0] : undefined,
  };
}
export function candidates(plans: Plan[], locked: string[], limit = 3) {
  const seen = new Set<string>();
  return plans
    .filter(
      (p) =>
        p.out &&
        p.out.quantity === 1 &&
        !p.out.isCommander &&
        !locked.includes(p.out.name) &&
        !seen.has(p.add.key) &&
        seen.add(p.add.key),
    )
    .slice(0, limit);
}
// Recovery and draw can require another payment after the permanent resolves.
// A cost split over turns must wait for the actual draw slot and a new mana pool.
type Step = { cost: string; mv: number };
function step(cost: string): Step {
  const tokens = cost.match(/\{[^}]+\}/g) ?? [];
  return { cost, mv: tokens.reduce((n, x) => n + (/^\{\d+\}$/.test(x) ? Number(x.slice(1, -1)) : 1), 0) };
}
export function paymentPath(c: Piece, job: (typeof jobs)[number]): Step[] {
  if (!c.manaCost || (job === "Draw" && drawLimit(c))) return [];
  const cast = { cost: c.manaCost.split("//")[0], mv: c.mv ?? 99 };
  const levels: Step[] = [];
  for (const line of c.oracleText.split("\n")) {
    const level = line.match(/^((?:\{[^}]+\})+): Level \d/i);
    if (level) {
      levels.push(step(level[1]));
      continue;
    }
    if (!jobsOf({ ...c, oracleText: line, roles: [] }).includes(job)) continue;
    // A looting ability can precede a separate real draw activation.
    if (job === "Draw" && drawLimit({ ...c, oracleText: line })) continue;
    const activate = line.match(/^((?:\{(?:\d+|[WUBRGCX](?:\/[WUBRGP])?)\})+)(?:, [^:]+)?: /);
    return [cast, ...levels, ...(activate ? [step(activate[1])] : [])];
  }
  return [cast];
}
export function payableBy(c: Piece, path: Step[], draw: Piece[], turn: number) {
  const index = draw.indexOf(c);
  if (index < 0 || !path.length) return false;
  let i = 0;
  for (let t = Math.max(1, index - 6); t <= turn; t++) {
    const lands = draw.slice(0, t + 7).filter(isLand);
    let manaCost = "",
      mv = 0;
    while (i < path.length) {
      manaCost += path[i].cost;
      mv += path[i].mv;
      if (!manaFits({ ...c, manaCost, mv }, lands, t)) break;
      if (++i === path.length) return true;
    }
  }
  return false;
}
function state(cards: Piece[], lane: Lane, turn: number) {
  const pod = matchup(cards, lane, turn);
  const role = new Map(cards.map((c) => [c, new Map(jobsOf(c).map((job) => [job, paymentPath(c, job)]))]));
  const interaction = new Set(pod.hits);
  const commanders = cards.filter(
    (c) => c.isCommander && c.manaCost && !c.land && c.mv != null && c.mv <= turn,
  );
  const labels = [
    "3 land options",
    "MV 0–2 spell",
    "MV 0–2 creature",
    ...commanders.map((c) => "Mana for " + c.name),
    ...jobs,
    pod.title,
  ];
  function evaluate(draw: Piece[]) {
    const lands = draw.filter(isLand);
    const playable = draw.filter((c) => !isLand(c) && manaFits(c, lands, turn));
    return [
      lands.length >= 3,
      playable.some((c) => (c.mv ?? 99) <= 2),
      playable.some((c) => (c.mv ?? 99) <= 2 && /Creature/.test(c.typeLine.split("//")[0])),
      ...commanders.map((c) => manaFits(c, lands, turn)),
      ...jobs.map((job) =>
        playable.some((c) => {
          const path = role.get(c)?.get(job);
          return !!path?.length && (path.length === 1 || payableBy(c, path, draw, turn));
        }),
      ),
      playable.some((c) => interaction.has(c)),
    ];
  }
  return { evaluate, labels, pod };
}
export function runExperiments(
  data: Evidence,
  plans: Plan[],
  target: Target,
  lane: Lane,
  turn = 4,
  forceSlot = false,
) {
  const before = state(data.cards, lane, turn);
  const n = turn + 7;
  const deal = (changes: Plan[]) =>
    Array.from({ length: sampleSize }, (_, i) => {
      const draw = matchedHands(data.cards, changes, i + 17, forceSlot)
        .slice(0, n)
        .map((s) => s.old);
      return { draw, base: before.evaluate(draw) };
    });
  const random = forceSlot ? null : deal([]);
  const leaders = data.cards.filter((c) => c.isCommander).map((c) => c.name);
  const lines = winningLines(data.cards, leaders);
  const tactics = playLines(data.cards);
  const original = diagnose(data.cards, target, data.pairs);
  return plans.flatMap((plan) => {
    const out = plan.out;
    if (
      !out ||
      out.isCommander ||
      out.quantity !== 1 ||
      plan.add.isCommander ||
      plan.add.quantity !== 1 ||
      data.cards.some((c) => c.key === plan.add.key || (c.oracleId && c.oracleId === plan.add.oracleId)) ||
      !data.cards.some((c) => c.key === out.key && !c.isCommander && c.quantity === 1)
    )
      return [];
    const cards = data.cards.map((c) => (c.key === out.key ? plan.add : c));
    const after = state(cards, lane, turn);
    const metrics = before.labels.map((label) => ({ label, before: 0, after: 0, plus: 0, minus: 0 }));
    let seen = 0;
    const examples: { seed: number; names: string[]; gained: string[]; lost: string[] }[] = [];
    const paired = random ?? deal([plan]);
    paired.forEach(({ draw, base }, i) => {
      const index = draw.findIndex((c) => c.key === out.key);
      if (index >= 0) seen++;
      const result = index < 0 ? base : after.evaluate(draw.map((c) => (c.key === out.key ? plan.add : c)));
      for (let j = 0; j < metrics.length; j++) {
        const m = metrics[j];
        if (base[j]) m.before++;
        if (result[j]) m.after++;
        if (base[j] && !result[j]) m.minus++;
        if (!base[j] && result[j]) m.plus++;
      }
      if (index >= 0 && examples.length < 3 && base.some((v, j) => v !== result[j])) {
        examples.push({
          seed: i + 17,
          names: draw.map((c) => c.name),
          gained: before.labels.filter((_, j) => !base[j] && result[j]),
          lost: before.labels.filter((_, j) => base[j] && !result[j]),
        });
      }
    });
    const report = diagnose(cards, target, data.pairs);
    const dropped = lines.filter(
      (l) => l.names.includes(out.name) && !winningLines(cards, leaders).some((m) => m.title === l.title),
    );
    const losses = tactics.risks(out, plan.add);
    const partners = (list: typeof report.links, name: string) =>
      new Set(list.flatMap((l) => (l.from === name ? [l.to] : l.to === name ? [l.from] : [])));
    const prev = partners(original.links, out.name),
      next = partners(report.links, plan.add.name);
    const gained = [...next].filter((s) => !prev.has(s)),
      lost = [...prev].filter((s) => !next.has(s));
    const warning =
      tradeoff(out, plan.add) ||
      (dropped.length
        ? "Breaks " + dropped[0].title
        : report.floor > original.floor
          ? "Raises the bracket floor"
          : losses.length
            ? "Loses " + losses[0].label.toLowerCase()
            : lost.length && !next.size
              ? "All detected partners disappear"
              : null);
    const gated = jobsOf(plan.add).flatMap((j) => {
      const path = paymentPath(plan.add, j);
      return path.length > 1 ? [j + " needs " + path.map((p) => p.cost).join(" then ")] : [];
    });
    return [
      {
        plan,
        cards,
        metrics,
        seen,
        gated,
        examples,
        warning,
        lost,
        gained,
        losses,
        oldFloor: original.floor,
        newFloor: report.floor,
        tip: after.pod.tip,
      },
    ];
  });
}
export function primaryMetric(goal: Goal, metrics: ReturnType<typeof runExperiments>[number]["metrics"]) {
  const index = metrics.findIndex((m) => m.label === goal);
  return index >= 0 ? metrics[index] : metrics.slice().sort((a, b) => b.plus + b.minus - a.plus - a.minus)[0];
}
export async function fingerprint(cards: Piece[]) {
  const text = JSON.stringify(
    cards
      .map((c) => [c.isCommander ? 1 : 0, c.oracleId, c.quantity])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), "en")),
  );
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
// Separate detectable movement from a one-hand sampling wobble. Report both
// paired directions and require at least half a percentage point for advice.
export function meaningful(m: { plus: number; minus: number }) {
  const change = Math.abs(m.plus - m.minus) / sampleSize;
  const pairedError = Math.sqrt(
    Math.max(0, (m.plus + m.minus) / sampleSize - change * change) / (sampleSize - 1),
  );
  return change >= 0.005 && change > 1.96 * pairedError;
}
function specialCost(card: Piece) {
  if (isLand(card)) return false;
  return (
    !card.manaCost ||
    card.mv == null ||
    /\{X\}|\/P\}|\{S\}|\{2\//.test(card.manaCost) ||
    /rather than pay|without paying its mana cost|\b(?:delve|convoke|improvise|affinity for)\b/i.test(
      card.oracleText,
    )
  );
}
export function tradeoff(cut: Piece, card: Piece) {
  // Compare actual text, not reminder text or a coarse role shared by both cards.
  const old = cut.oracleText.replace(/\([^()]*\)/g, "");
  const next = card.oracleText.replace(/\([^()]*\)/g, "");
  const drops = (re: RegExp) => re.test(old) && !re.test(next);
  const wheel = /\bdraws? (?:seven|six|five|four|three|[3-9]|\d{2}) cards\b/i;
  if (drops(wheel))
    return "You lose a large hand refill. Count the cards you can keep after paying any discard cost.";
  if (drops(/\btake (?:an|one|two) extra turns?\b/i))
    return "You give up an extra turn. Check whether another untap and combat step is part of your finish.";
  if (drops(/create (?:three|four|five|six|seven|eight|nine|ten|x) [^.]*creature tokens? with flying/i))
    return "You lose a flying token army. Which card can still turn a stalled board into lethal damage?";
  if (drops(/search your library for [^.]*creature card[^.]*onto the battlefield/i))
    return "You lose the ability to search for a creature and put it directly onto the battlefield.";
  const tutor = old.match(/search your library for (?:an? )?([^.,\n]*?)\bcard\b/i);
  if (tutor && !/\b(?:basic|land|forest|plains|island|swamp|mountain)\b/i.test(tutor[1])) {
    const kind = tutor[1].trim().toLowerCase();
    const replacement = next.match(/search your library for (?:an? )?([^.,\n]*?)\bcard\b/i);
    if (!replacement || (replacement[1] && replacement[1].trim().toLowerCase() !== kind))
      return (
        "You lose a way to search for " +
        (kind ? kind + " cards" : "any card") +
        ". How will you still find the right piece?"
      );
  }
  if (drops(/(?:can't|can’t) be blocked[^.]*\b(?:shroud|hexproof)\b/i))
    return "You lose both unblockable attacks and protection from targeting. Check how your key attacker can still connect.";
  if (drops(/\bevoke\b/i))
    return "You lose an evoke option. Comparing only the printed mana costs can overstate the speed gain.";
  if (drops(/damage divided as you choose/i))
    return "You lose the option to divide damage across several targets. Check what still answers a wide board.";
  if (drops(/\bcreate [^.]*creature tokens?\b/i) && /(?:dies|sacrifice)[^.]*create [^.]*token/i.test(next))
    return "A creature token maker becomes a payoff. Check which creatures will die to fuel the new effect.";
  if (drops(/opponents? can.t search librar/i))
    return "You give opponents back the ability to search their libraries. What can still stop a tutor?";
  if (drops(/gain control of target opponent during/i))
    return "You give up control of an opponent’s turn. Is there another way to interrupt their finish?";
  if (
    drops(/(?:destroy|exile) target artifact, enchantment/i) &&
    !/(?:destroy|exile) target (?:[^.]*enchantment|(?:nonland )?permanent)/i.test(next)
  )
    return "You narrow the range of targets. Check whether you still have an enchantment answer.";
  if (
    /choose one or more/i.test(old) &&
    (old.match(/(?:destroy|exile) target/gi)?.length ?? 0) > 1 &&
    !/choose one or more/i.test(next)
  )
    return "You lose a way to remove several threats with one card. Test this against a mixed board.";
  if (drops(/deals X damage to each of X targets/i))
    return "You lose a way to hit multiple targets at once. Check what can still clear small attackers.";
  if (drops(/equipped creature gets [^.]*for each land/i))
    return "You lose a threat that grows with every land. Check how many hits your commander now needs.";
  if (drops(/\boverload\b/i) && /base power and toughness/i.test(old))
    return "You lose the option to boost your entire team with overload. Check your combat finish.";
  if (drops(/target nonland permanent into its owner.s library/i))
    return "You give up a flexible answer to a nonland permanent. Check what can still remove a problem enchantment.";
  if (/exile any number of target creatures/i.test(old) && !/any number of target creatures/i.test(next))
    return "A single target cannot protect the whole board. What else lets the team dodge a sweeper?";
  if (drops(/(?:^|, )deathtouch\b/im) && /(?:^|, )flying\b/im.test(old) && /\bCreature\b/.test(cut.typeLine))
    return "You lose a flying deathtouch blocker. Check how you handle a larger attacker in the air.";
  if (drops(/\b(?:when|whenever) [^.\n]*\bdies\b[^.\n]*\bdraw\b/i) && /combat damage[^.]*draw/i.test(next))
    return "You trade cards from dying creatures for a combat trigger. Check how you refill after a board wipe.";
  if (drops(/\b(?:draw|draws) two cards/i) && /\bdies\b[^.]*draw/i.test(next))
    return "The new draw depends on a creature dying. You lose a way to draw two on demand.";
  if (drops(/(?:^|, )reach\b/im) && !/(?:^|, )flying\b/im.test(next) && /\bCreature\b/.test(cut.typeLine))
    return "You give up a blocker with reach. Check what still stops a flying attacker.";
  if (drops(/\b(?:hexproof and indestructible|indestructible and hexproof)\b/i))
    return "You lose protection against both targeting and destruction on one card. Hexproof alone cannot stop a destroy-all effect.";
  if (drops(/\blifelink\b/i) && /\b(?:Creature|Vehicle)\b/.test(cut.typeLine))
    return "You lose a source of lifelink. Check whether you can still stabilize against aggressive decks.";
  if (drops(/spells as though they had flash/i))
    return "You lose the option to cast spells at instant speed. Can you still wait for an opponent to act first?";
  if (drops(/\{T\}: Add (?:\{[WUBRGC]\}){2,}/i) && /cost [^.]*less to cast/i.test(next))
    return "A spell discount replaces a direct mana source. It cannot pay activated abilities or colored mana costs.";
  if (
    /return target card from your graveyard to your hand/i.test(old) &&
    /from your graveyard to the battlefield/i.test(next)
  )
    return "Check which targets still qualify. Returning a permanent to play cannot recover a spent instant or sorcery.";
  if (
    /return target card from your graveyard to your hand/i.test(old) &&
    /\{T\}[^:]*: Return target card from your graveyard/i.test(next) &&
    !/\{T\}/i.test(old)
  )
    return "Recovering a card now requires a separate activation. Check the full cost before calling this faster.";
  if (specialCost(cut) || specialCost(card))
    return (
      "Check variable or alternative costs on " +
      [cut, card]
        .filter(specialCost)
        .map((c) => c.name)
        .join(" and ") +
      ". This comparison can miss a playable line."
    );
  if (
    /whenever [^.]*enters or attacks[^.]*return target [^.]*to the battlefield/i.test(cut.oracleText) &&
    !/whenever [^.]*return target [^.]*to the battlefield/i.test(card.oracleText)
  )
    return (
      "Keep " +
      cut.name +
      " for repeatable recovery straight to the battlefield. Compare the activation cost and destination on " +
      card.name +
      "."
    );
  if (
    /(?:\{\d+\}|\{[WUBRG]\})[^.]*: Return target [^.]*from your graveyard/i.test(cut.oracleText) &&
    !/: return target [^.]*from your graveyard/i.test(card.oracleText)
  )
    return "Check whether you still have repeatable recovery. A one-time return cannot sustain the same loop.";
  if (/attacking creature you control from combat/i.test(cut.oracleText))
    return "Check your attack plan. Pulling attackers out of combat can protect an important engine after attack triggers.";
  if (
    /deals damage equal to its power to target creature/i.test(cut.oracleText) &&
    !/deals damage equal to its power to target creature/i.test(card.oracleText)
  )
    return "Check instant-speed removal first. A single point from a creature with deathtouch can take down a much larger threat.";
  if (
    /create [^.]*token/i.test(cut.oracleText) &&
    /token/i.test(card.oracleText) &&
    !/create [^.]*token/i.test(card.oracleText)
  )
    return "Count the token makers left after this change. A payoff still needs a supply of tokens.";
  return "";
}
type Experiment = ReturnType<typeof runExperiments>[number];
export type UpgradeAdvice = {
  stance: "keep" | "tradeoff" | "trial" | "unclear";
  reason: string;
  risks: string[];
  gains: string[];
  losses: string[];
};

// Rank advice by the requested goal. An opening hand measures access only.
// Neither winning one replay nor simply having more cheap spells proves a better deck.
export function upgradeAdvice(r: Experiment, goal: Goal): UpgradeAdvice {
  const net = (m: Experiment["metrics"][number]) => m.plus - m.minus;
  const moves = r.metrics.filter(meaningful);
  const up = moves.filter((m) => net(m) > 0).sort((a, b) => net(b) - net(a));
  const down = moves.filter((m) => net(m) < 0).sort((a, b) => net(a) - net(b));
  const cut = r.plan.out!,
    add = r.plan.add;
  const gains = up.map((m) => m.label),
    losses = down.map((m) => m.label);
  const risks = new Set<string>();
  const result = (stance: UpgradeAdvice["stance"], reason: string): UpgradeAdvice => ({
    stance,
    reason,
    risks: [...risks],
    gains,
    losses,
  });

  const change = (m: (typeof moves)[number]) =>
    Math.abs(net(m)) + (net(m) > 0 ? " more" : " fewer") + " deals pass “" + m.label + "”";
  const target = up.find((m) => m.label === goal);
  const regression = down.find((m) => m.label === goal) ?? down[0];
  const progress = target ?? up.find((m) => jobs.some((j) => j === m.label)) ?? up[0];
  const text = add.oracleText.replace(/\([^()]*\)/g, "");
  const commander = r.cards
    .filter((c) => c.isCommander)
    .map((c) => c.oracleText)
    .join(" ");
  // These are lines to explore, not extra points or measured opening-hand gains.
  const interaction =
    /poison counters?/i.test(commander) && /\btoxic \d+/i.test(text) && /\bproliferate\b/i.test(text)
      ? "A hit can give poison through toxic and then proliferate it"
      : /copy of target nonlegendary creature you control/i.test(commander) &&
          /\bCreature\b/.test(add.typeLine) &&
          !/\bLegendary\b/.test(add.typeLine) &&
          /when [^.\n]* enters\b/i.test(text)
        ? "Your commander can copy this creature for another entry trigger"
        : "";
  const bracketGain = goal === "Bracket" && r.newFloor < r.oldFloor;
  const linksGain = goal === "Connections" && r.gained.length > r.lost.length;
  const objective =
    goal === "Bracket"
      ? bracketGain
      : goal === "Connections"
        ? linksGain
        : goal === "Balance"
          ? !!progress
          : !!target;
  const upside = bracketGain
    ? "The minimum bracket falls from " + r.oldFloor + " to " + r.newFloor
    : linksGain
      ? "You gain " + r.gained.length + " partners and lose " + r.lost.length
      : progress
        ? change(progress)
        : "";
  if (r.newFloor > r.oldFloor)
    risks.add("The minimum bracket rises from " + r.oldFloor + " to " + r.newFloor + ".");
  if (r.warning) risks.add(r.warning);
  for (const line of r.losses) risks.add(line.question);

  // A four-turn sample can miss a late-game job completely. Check what is left
  // after the swap, excluding the command zone from the library counts.
  const drawConcern = drawLimit(add);
  const supplied = (c: Piece) => jobsOf(c).filter((job) => job !== "Draw" || !drawLimit(c));
  const addedJobs = supplied(add);
  const lostJobs = supplied(cut).filter((j) => !addedJobs.includes(j));
  if (drawConcern && (goal === "Draw" || lostJobs.includes("Draw"))) risks.add(drawConcern);
  let lastRole = false;
  for (const job of lostJobs) {
    const count = r.cards.reduce(
      (n, c) => n + (!c.isCommander && supplied(c).includes(job) ? c.quantity : 0),
      0,
    );
    if (!count) lastRole = true;
    if (count < 3 || job === goal)
      risks.add(job + " drops to " + count + " " + (count === 1 ? "card" : "cards") + " in the library.");
  }
  const conditional = playLines(r.cards);
  const support = conditional.unsupported(add) || conditional.caution(add);
  if (support) risks.add(support);
  if (gains.includes("Ramp") && /spend this mana only/i.test(text))
    risks.add("The new mana is restricted. Verify it pays for the spells you actually need.");
  if (gains.includes("Ramp") && /cost [^.]*less to cast/i.test(text))
    risks.add("The discount only helps eligible spells with generic costs. Try a turn where you cast two.");
  if (gains.includes("Ramp") && /sacrifice (?:another|a|this) [^\n]*search your library/i.test(text))
    risks.add(
      "Fetching the land requires a sacrifice. Check that the payment still leaves you ahead on mana.",
    );
  if (gains.includes("Recovery") && /cast [^.]*from your graveyard as long as/i.test(text))
    risks.add("You need the right board to cast this card from the graveyard. Test it after a wipe.");
  if (/as an additional cost to cast [^.\n]*\b(?:discard|sacrifice|exile)\b/i.test(text))
    risks.add("Check the additional casting cost. Having the mana alone does not make the spell playable.");
  if (
    gains.includes("Draw") &&
    /(?:may|must) sacrifice (?:another|a) creature\. (?:When|If) you do,[^\n]*(?:\n• [^\n]*){0,4}\bdraw/i.test(
      text,
    )
  )
    risks.add("Drawing depends on a sacrifice. Test this when your board is empty.");
  const setup=drawSetup(add);
  if(setup&&(goal==="Draw"||gains.includes("Draw")))risks.add(setup);
  if (gains.includes("Draw") && /(?:when|whenever|if) [^.\n]*\bdraw\b/i.test(text))
    risks.add("The draw needs a trigger. Check whether you can meet it before relying on the extra cards.");
  if (gains.includes("Answers") && /(?:deals combat damage|sacrifice [^:]*: (?:destroy|exile))/i.test(text))
    risks.add("Check how you enable the removal. Paying for the spell alone may not answer the threat.");
  if (r.seen === sampleSize && (up.length || down.length))
    risks.add("Every deal includes the changed slot. Repeat with normal draws before deciding.");
  if (regression) risks.add(change(regression) + ".");

  if (goal === "Draw" && drawConcern)
    return result("keep", "Keep " + cut.name + " for now. " + drawConcern);
  if (
    r.newFloor > r.oldFloor ||
    r.warning?.startsWith("Breaks ") ||
    lastRole ||
    losses.includes(goal) ||
    lostJobs.some((job) => job === goal)
  )
    return result(
      "keep",
      "Keep " + cut.name + ". " + (losses.includes(goal) ? change(regression) + "." : [...risks][0]),
    );
  if (!objective && goal !== "Balance") {
    const missing =
      goal === "Bracket"
        ? "The minimum bracket does not fall."
        : goal === "Connections"
          ? "There is no net gain in detected partners."
          : "No clear gain for " + goal + ".";
    return result(
      regression || risks.size ? "keep" : "unclear",
      missing + (progress ? " Instead, " + upside + "." : ""),
    );
  }
  if (risks.size) {
    const detail = [...risks][0];
    const benefit = goal === "Balance" && interaction ? interaction : upside;
    return result(
      benefit ? "tradeoff" : "keep",
      (benefit ? "Tradeoff · " + benefit + ". " : "Keep " + cut.name + ". ") +
        detail +
        (/[.!?]$/.test(detail) ? "" : "."),
    );
  }
  if (bracketGain) return result("trial", "Worth a trial. " + upside + ". Recheck the rest of the list.");
  if (linksGain)
    return result("trial", "Worth a trial. " + upside + ". Test how the new partners work together.");
  if (!progress && interaction)
    return result("unclear", interaction + ". The opening hands show no clear gain.");
  if (!progress)
    return result(
      "unclear",
      "No clear improvement in these deals. Keep " + cut.name + " unless the swap solves a specific matchup.",
    );
  if (progress.label.startsWith("MV ") && up.every((m) => m.label.startsWith("MV ")))
    return result(
      "unclear",
      change(progress) + ". A cheaper card alone does not establish a better game plan.",
    );
  const detail =
    isLand(add) && jobs.some((j) => j === progress.label)
      ? "Extra mana helps pay for other cards in this role."
      : "Check the actual play against your table.";
  return result("trial", "Worth a trial. " + change(progress) + ". " + detail);
}

export function decision(r: Experiment, goal: Goal) {
  const advice = upgradeAdvice(r, goal);
  // The experiment card already prints the warning immediately before this line.
  if (r.warning && advice.reason.includes(r.warning)) {
    const text = advice.reason
      .replace(r.warning, "")
      .trim()
      .replace(/\. \.$/, ".");
    return text || advice.reason;
  }
  return advice.reason;
}
export function experimentRequest(raw: string) {
  const prompt = raw
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .replace(/^(?:please |can you |could you )/i, "");
  const m =
    /^(?:(?:run |show |open |start )?(?:deck experiments?|playtests?|multiplayer results)|(?:show|compare|test|try|find)(?: me)?(?: three| 3)?(?: deck)?(?: (ramp|draw|answers|recovery|protection|bracket|connections))? (?:upgrades?|swaps?|experiments?))(?: (under|for|within|up to) \$?(\d{1,4}(?:\.\d{1,2})?)(?: dollars?)?)?(?: (?:against|vs\.?) (sweepers|swarm|combo|graveyard|air force))?$/i.exec(
      prompt,
    );
  if (!m) return null;
  const cap = m[3] ? Math.round(Number(m[3]) * 100) - Number(m[2].toLowerCase() === "under") : null;
  if (cap != null && (cap < 0 || cap > 999900)) return null;
  const goal: Goal | undefined = ([...jobs, "Bracket", "Connections"] as Goal[]).find(
    (g) => g.toLowerCase() === m[1]?.toLowerCase(),
  );
  const lane = lanes.find((l) => l.toLowerCase() === m[4]?.toLowerCase());
  return {
    goal,
    lane,
    budget: cap != null ? (cap / 100).toFixed(2) : null,
    history: /playtest|multiplayer/i.test(prompt),
  };
}
