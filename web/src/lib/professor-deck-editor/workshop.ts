import { chance, landAndRamp } from "./opening-odds";
export { chance, landAndRamp } from "./opening-odds";
import { oneCardFinishes, winningLines } from "../semantic-visualization/finishes";
import { expertLines } from "../semantic-visualization/expert-lines";
import { discoveries } from "../semantic-visualization/route-finder";
import { playLines } from "./play-lines";
import { manaChange, manaHealth, manaScreen } from "./mana-health";
import {combatReuseNote, hasRecoveryTarget, losesOpeningPlay, protectCuts, recoveryCostNote, recoveryText, repeatableSelection} from "./swap-guards";
import { strategy, cornerstone } from "./game-plan";
import { deckLinks } from "../semantic-visualization/deck-links";
import { assessCommanderBracket, cardKey, multipleTurnRisk } from "../bracket-policy/december-2026";
import { detectExtraTurnCards, detectMassLandDenial } from "../commander-bracket-rubric/v1/detectors";
import type { DeckEditOpV1 } from "./ops-v1";

export type Target = 1 | 2 | 3 | 4 | 5;
export type Piece = {
  name: string;
  oracleId: string;
  typeLine: string;
  oracleText: string;
  mv: number | null;
  power?: number;
  manaCost?: string;
  produces?: string[];
  printedColors?: string[];
  colorIdentity?: string[];
  quantity: number;
  key: string;
  roles: string[];
  isCommander: boolean;
  land: boolean;
  near?: string;
  flexLand?: boolean;
  landType?: string;
  landText?: string;
  peer?: { score: number; with: string; shared: number; total: number; direct: boolean };
  bench?: boolean;
  unknown?: boolean;
  correction?: {name:string;oracleId:string;key:string;land:boolean};
};
type GameCount = {wins:number;valid:number;excluded:number}
export type GameRecord = {before:string;after:string;out:string;add:string;opponents:string[];base:GameCount;variant:GameCount;note:string}
export type Evidence = {
  replays?:GameRecord[];
  archive?: {
    a: string;
    b: string;
    seen: number;
    expected: number;
    repeated: number;
    testExpected: number;
  }[];
  cards: Piece[];
  pool: Piece[];
  pairs: string[][] | null;
  revision: number;
};
export const jobs = ["Ramp", "Draw", "Answers", "Protection", "Recovery"] as const;
export type Job = (typeof jobs)[number];
export type Goal = Job | "Balance" | "Connections" | "Bracket";
export const targets = [10, 10, 9, 4, 3];
export function jobsOf(c: Piece): Job[] {
  const t = c.oracleText.replace(/\([^()]*\)/g, ""),
    r = c.roles;
  const has = (...names: string[]) => names.some((n) => r.includes(n));
  if (c.land) return [];
  const recovery=recoveryText(t);
  const opposing = t.replace(
    /(?:exile|destroy) target [^.]*?(?:you control|from your graveyard)[^.]*\./gi,
    "",
  );
  return jobs.filter(
    (j) =>
      ({
        Ramp:
          has("cost_reduction") ||
          /(?:^|\n|— )(?:\{1\}, )?\{T\}: (?:For each color[^.]+, )?add |\bplay (?:an|two) additional land|search your library for [^.]*(?:land|forest|plains|island|swamp|mountain)[^.]*battlefield|whenever [^.]*create [^.]*treasure token|whenever [^.]*add (?:\{|one mana)/i.test(
            t.replace(/(?:its controller|that player|an opponent) may search their library[^.]+/gi,""),
          ),
        Draw:
          !/draw a card, then put this [^.]*on top of (?:its owner.s|your) library/i.test(t) &&
          (has("card_draw", "cast_from_exile") ||
          /\bdraw (?:a|two|three|four|x|\d+) cards?|exile the top [^.]+may play/i.test(t)),
        Answers:
          has("countermagic", "board_wipe") ||
          /owner of target permanent|enchanted permanent is|damage divided as you choose|exile that creature|return (?:all creatures|target (?:nonland )?(?:permanent|creature)(?! cards?\b))|deals [^.]*damage to each creature/i.test(
            opposing,
          ) ||
          /(?:exile|destroy|counter) (?:up to [\w ]+ )?(?:target|all|each) (?:[a-z-]+ ){0,4}?(?:creature|artifact|permanent|enchantment|spell|planeswalker)s?\b(?! cards?\b)/i.test(
            opposing,
          ),
        Protection:
          /target (?:creature|permanent)[^.]*gains? (?:hexproof|indestructible|protection)|equipped creature has [^.]*?(?:hexproof|shroud|indestructible)|permanents [^.]*phase out|players can.t lose|creatures can.t die|creatures you control gain [^.]*indestructible/i.test(
            t,
          ) ||
          /target (?:creature|permanent)[^.]*\. It phases out|any number of (?:other )?target [^.]*phase out|target [^.]*phases? out|give [^.]*protection from|permanents you control gain hexproof/i.test(t),
        Recovery:
          (has("reanimation") && /graveyard/i.test(recovery)) ||
          /return [^.]*from (?:your|a) graveyard|cast [^.]*from your graveyard/i.test(recovery),
      })[j],
  );
}
const count = (cs: Piece[]) => cs.reduce((v, c) => v + c.quantity, 0);
export function diagnose(cards: Piece[], target: Target, pairs: string[][] | null) {
  const library = cards.filter((c) => !c.isCommander),
    n = count(library),
    flex = count(library.filter((c) => c.flexLand && !c.land)),
    lands = count(library.filter((c) => c.land)) + flex,
    spells = library.filter((c) => !c.land);
  const known = spells.filter((c) => c.mv != null);
  const avg = known.reduce((s, c) => s + c.mv! * c.quantity, 0) / Math.max(1, count(known));
  const cheap = count(spells.filter((c) => c.mv != null && c.mv <= 2));
  const links = deckLinks(cards);
  const linked = new Set(links.flatMap((l) => [l.from, l.to]));
  const coverage = Math.round(
    (100 * count(spells.filter((c) => linked.has(c.name)))) / Math.max(1, count(spells)),
  );
  const groups = jobs.map((job, i) => {
    const matches = library.filter((c) => jobsOf(c).includes(job) && (job!=="Recovery" || hasRecoveryTarget(c,library)));
    return { job, matches, total: count(matches), target: targets[i] };
  });
  const names = cards.map((c) => c.name);
  const mana = ["W", "U", "B", "R", "G", "C"].flatMap((color) => {
    const demand = cards.filter((c) => !c.land && (c.manaCost ?? "").includes("{" + color + "}"));
    if (!demand.length) return [];
    const sources = count(library.filter((c) => (c.land || c.flexLand) && c.produces?.includes(color)));
    const risk = demand
      .map((c) => {
        const need = c.manaCost!.split("{" + color + "}").length - 1;
        const by = Math.max(1, c.mv ?? 3);
        return { name: c.name, need, by, odds: chance(n, sources, 7 + by, need) };
      })
      .sort((a, b) => (a.odds ?? 101) - (b.odds ?? 101))[0];
    return [{ color, sources, ...risk }];
  });
  const policy = assessCommanderBracket(names, target);
  const turns = Array.from(
    new Set([...policy.extraTurns, ...detectExtraTurnCards(cards).map((c) => c.name)]),
  );
  const denial = Array.from(
    new Set([...policy.massLandDenial, ...detectMassLandDenial(cards).map((c) => c.name)]),
  );
  const present = new Map(names.map((name) => [cardKey(name), name]));
  const seen = new Set<string>();
  const live = (pairs ?? []).flatMap((pair) => {
    const keys = pair.map(cardKey);
    if (keys.length !== 2 || keys[0] === keys[1] || !keys.every((k) => present.has(k))) return [];
    const key = [...keys].sort().join("\0");
    if (seen.has(key)) return [];
    seen.add(key);
    return [keys.map((k) => present.get(k)!)];
  });
  const repeatTurns =
    multipleTurnRisk(turns) ||
    cards.some(
      (c) =>
        turns.includes(c.name) &&
        (c.quantity > 1 || /takes? (?:two|three|[2-9]) extra turns/i.test(c.oracleText)),
    );
  const floor = Math.max(target===1&&cards.some(c=>c.isCommander)&&count(cards)===100?1:2, policy.minimumBracket, denial.length ? 5 : repeatTurns || live.length ? 4 : 1);
  const conflicts = [...policy.conflicts];
  if (target < 5 && denial.some((n) => !policy.massLandDenial.includes(n)))
    conflicts.push("Check mass land denial: " + denial.join(", "));
  if (target < 4) {
    if (repeatTurns && !multipleTurnRisk(policy.extraTurns))
      conflicts.push("Check whether you plan to take multiple extra turns with " + turns.join(", ") + ".");

    for (const p of live)
      if (!policy.twoCardCombos.some((pair) => p.every((n) => pair.includes(n))))
        conflicts.push("Check this two-card line for a loop, lock or win: " + p.join(" + "));
  }
  const complete = count(cards) === 100 && !cards.some((c) => c.unknown);
  const missing = [
    ...(count(cards) !== 100 ? ["Deck size differs from 100 including the command zone."] : []),
    ...(!cards.some((c) => c.isCommander) ? ["Commander missing."] : []),
    ...(cards.some((c) => c.unknown) ? ["Unresolved cards may change the assessment."] : []),
    ...(pairs === null ? ["Spellbook unavailable. Only known name pairs were checked."] : []),
  ];
  const bracketReview = {
    countFloor: policy.countFloor,
    countConflicts: policy.countConflicts,
    reviewFlags: conflicts.slice(policy.countConflicts.length),
    missing,
    provisional: missing.length > 0,
  };
  const opener = chance(n, lands, 7, 2, 4),
    third = chance(n, lands, 10, 3),
    early = chance(n, cheap, 7, 1);
  const rampCards = groups[0].matches.filter((c) => c.mv != null && c.mv <= 2 && !c.flexLand && !c.land);
  const setup = landAndRamp(n, lands, count(rampCards));
  const balance = groups.reduce((v, g) => v + Math.min(1, g.total / g.target), 0) / groups.length;
  // Direct sources only. Use the hardest colored requirement for each symbol,
  // averaged across demanded colors. A missing catalog field is not evidence of zero sources.
  const untracked = count(library.filter((c) => (c.land || c.flexLand) && c.produces == null));
  const directOdds =
    mana.length && !untracked ? mana.reduce((sum, m) => sum + (m.odds ?? 0), 0) / mana.length : null;
  const colorWarning =
    mana.length && untracked ? "Source data missing" : mana.some((m) => !m.sources) ? "Check colors" : "";
  const landPoints = directOdds == null ? 0.25 * (third ?? 0) : 0.15 * (third ?? 0) + 0.1 * directOdds;
  const score = complete
    ? Math.round(landPoints + 0.15 * (early ?? 0) + 40 * balance + 0.2 * Math.min(100, coverage * 2))
    : null;
  return {
    target,
    setup,
    rampCards,
    flex,
    groups,
    mana,
    directOdds,
    colorWarning,
    score,
    links,
    coverage,
    n,
    lands,
    cheap,
    avg,
    opener,
    third,
    early,
    policy,
    bracketReview,
    turns,
    denial,
    live,
    conflicts,
    floor,
    complete,
  };
}
export type Plan = { existingCopies?:number; out: Piece | null; add: Piece; reason: string; weight: number };
export function planChanges(data: Evidence, target: Target, goal: Goal, locks: string[], focus: string, fitValue?: (card:Piece)=>number) {
  const { cards, pool, pairs } = data;
  const protect=!focus&&(goal==="Balance"||goal==="Connections")?protectCuts(cards,target):undefined;
  const d = diagnose(cards, target, pairs);
  const used = new Set(cards.map((c) => c.name.toLowerCase()));
  const critical = new Set([
    ...(target <= 2 ||
    (target === 3 && d.policy.gameChangers.length > 3) ||
    (target === 4 && d.policy.gameChangers.length > 6)
      ? d.policy.gameChangers
      : []),
    ...(target <= 3 || (target === 4 && d.policy.fastMana.length > 3) ? d.policy.fastMana : []),
    ...(target <= 3
      ? [
          ...(d.turns.length > 1 || d.turns.includes("Time Stretch") ? d.turns : []),
          ...d.live.flat(),
          ...d.policy.twoCardCombos.flat(),
        ]
      : []),
    ...(target <= 4 ? d.denial : []),
  ]);
  const counts = new Map<string, number>();
  for (const l of d.links) for (const key of [l.from, l.to]) counts.set(key, (counts.get(key) ?? 0) + 1);
  const size = count(cards);
  const aim = Math.round(Math.min(40, Math.max(32, 36 + (d.avg - 3) * 2 - (d.groups[0].total - 10) * 0.25)));
  const needsLand = d.lands < aim - 1;
  const finishes = winningLines(
    cards,
    cards.filter((c) => c.isCommander).map((c) => c.name),
  );
  const nearFinishes = oneCardFinishes(
    cards,
    cards.filter((c) => c.isCommander).map((c) => c.name),
  );
  const finishPieces = new Set(finishes.flatMap((line) => line.names));
  const cuts = cards.filter(
    (c) =>
      !c.isCommander &&
      !locks.includes(c.name) &&
      (focus
        ? focus === c.name
        : !finishPieces.has(c.name) || (goal === "Bracket" && critical.has(c.name))) &&
      c.quantity === 1,
  );
  const deficit = (job: Job) => {
    const g = d.groups[jobs.indexOf(job)];
    return Math.max(0, 1 - g.total / g.target);
  };
  const value = (c: Piece) => jobsOf(c).reduce((v, j) => v + (goal === j ? 8 : 0) + deficit(j) * 4 + 1, 0);
  const { fit, cheat } = strategy(cards);
  const tactical = playLines(cards);
  const intact = expertLines.filter((l) => l.names.every((n) => used.has(n.toLowerCase())));
  const routes = discoveries(
    [...cards].sort((a, b) => Number(b.isCommander) - Number(a.isCommander)),
    pool,
  );
  const combo = new Set([...d.live.flat(), ...d.policy.twoCardCombos.flat()]);
  const anchor = (c: Piece) =>
    intact.some((l) => l.names.includes(c.name)) ||
    cornerstone(c) ||
    combo.has(c.name) ||
    d.policy.gameChangers.includes(c.name) ||
    c.peer?.direct ||
    (c.peer?.score ?? 0) > 150 ||
    !!fit(c);
  const safe = (c: Piece) =>
    !(/\binstant\b/i.test(c.typeLine) && /target spell|new targets|counter target/i.test(c.oracleText)) &&
    !(jobsOf(c).includes("Ramp") && (c.mv ?? 9) <= 2) &&
    !(jobsOf(c).includes("Answers") && (c.mv ?? 9) <= 3) &&
    !/creatures you control gain|any number of target nonland permanents|all creatures to their owners|lands you control are every basic land type|all permanents you control/i.test(
      c.oracleText,
    ) &&
    !c.unknown &&
    !c.flexLand &&
    !anchor(c) &&
    !/search your library for two cards|you cascade|whenever you cascade|you cast a multicolored spell|creatures you control gain indestructible|permanents you control gain indestructible|whenever you cast a spell from your graveyard/i.test(
      c.oracleText,
    );
  const cost = (c: Piece) =>
    value(c) +
    (anchor(c) ? 14 : 0) +
    Math.min(6, (c.peer?.score ?? 0) / 20) +
    Math.min(6, counts.get(c.name) ?? 0) * (goal === "Connections" ? 2 : 1) -
    Math.min(c.mv ?? 0, 6) * 0.32 -
    (goal === "Bracket" && critical.has(c.name) && d.conflicts.length ? 15 : 0) +
    (c.land ? (d.lands > aim + 1 ? -4 : 15) : 0);
  // A creature type match alone must not protect every expensive body from a requested role upgrade.
  // Keep tactical lines, high-affinity picks, cheap answers and mana infrastructure intact.
  const surplusBody = (c: Piece) =>
    (jobs.some((j) => j === goal) || goal === "Balance") &&
    (c.mv ?? 0) >= 5 &&
    /Creature/.test(c.typeLine) &&
    !/whenever |would deal|command zone|cop(?:y|ies) of|extra (?:turn|combat)|double strike/i.test(
      c.oracleText,
    ) &&
    !c.unknown &&
    !c.flexLand &&
    !c.peer?.direct &&
    !jobsOf(c).length &&
    (c.peer?.score ?? 0) < 75 &&
    !cornerstone({ ...c, oracleText: c.oracleText.replace(/\([^()]*\)/g, "") }) &&
    !combo.has(c.name) &&
    !d.policy.gameChangers.includes(c.name) &&
    !intact.some((l) => l.names.includes(c.name)) &&
    (counts.get(c.name) ?? 0) <= 6;
  const sorted = cuts
    .filter((c) => focus || goal === "Bracket" || safe(c) || surplusBody(c))
    .sort((a, b) => cost(a) - cost(b));
  // Dense theme decks can have zero unprotected spells. Compare low-connectivity
  // bodies inside that same theme, without relaxing explicit locks or combo guards.
  const landEngine = (c:Piece) => /search(?:es)? (?:your|their) library for [^.]*land cards?[^.]*battlefield/i.test(c.oracleText);
  const peerTrial = goal === "Balance" && !focus && size === 100 && !locks.length && !sorted.some(c=>!c.land);
  if (peerTrial) {
    for(const c of cuts) {
      if (c.land || c.unknown || c.flexLand || c.peer?.direct || (c.peer?.score ?? 0) >= 75 ||
          !/Creature/.test(c.typeLine) || (c.mv ?? 0) < 3 || !fit(c) ||
          (counts.get(c.name) ?? 0) > 2 || jobsOf(c).length || cornerstone(c) ||
          combo.has(c.name) || d.policy.gameChangers.includes(c.name) ||
          intact.some(line=>line.names.includes(c.name))) continue;
      sorted.push(c);
    }
  }
  const flagged = sorted
    .filter((c) => critical.has(c.name))
    .sort((a, b) => Number(d.policy.fastMana.includes(b.name)) - Number(d.policy.fastMana.includes(a.name)));
  const ideas: Plan[] = [];
  const manaBefore = manaHealth(cards);
  const interactions = deckLinks([...cards, ...pool]);
  if (size > 100) return ideas;
  const core = new Set(cards.filter((c) => c.isCommander).map((c) => c.name));
  const spells = cards.filter((c) => !c.land && !c.isCommander);
  const supports = (re: RegExp) => spells.filter((c) => re.test(c.typeLine)).length;
  const cheapRamp = spells.filter((c) => jobsOf(c).includes("Ramp") && (c.mv ?? 9) <= 2).length;
  const essential = (c: Piece) =>
    jobsOf(c).filter((j) => d.groups[jobs.indexOf(j)].total <= targets[jobs.indexOf(j)]);
  const eligible = sorted.map((c) => ({ c, base: cost(c), jobs: jobsOf(c), essential: essential(c) }));
  for (const add of pool) {
    if (used.has(add.name.toLowerCase()) || add.unknown) continue;
    if (add.land && !needsLand && goal !== "Bracket" && !focus && !flagged.some((c) => c.land)) continue;
    if (!focus && goal !== "Bracket" && tactical.unsupported(add)) continue;
    if (!focus && /\{S\}/.test((add.manaCost??"")+" "+add.oracleText) &&
        !cards.some(c=>/\bSnow\b/.test(c.typeLine) && (c.land||c.produces?.length))) continue;
    const jobsIn = jobsOf(add);
    if (!focus && !hasRecoveryTarget(add,cards)) continue;
    if (
      !focus &&
      goal === "Balance" &&
      /\bsacrifice.*: add|^add \{/i.test(add.oracleText) &&
      /Instant|Sorcery/.test(add.typeLine)
    )
      continue;
    const theme = fit(add)||(fitValue?.(add)===1?"Chosen theme":"");
    const bridge = routes.find((l) => l.add === add.name);
    if (
      goal === "Balance" &&
      !focus &&
      !add.bench &&
      !theme &&
      !add.peer?.direct &&
      /return target creature card from (?:your|a) graveyard/i.test(add.oracleText) &&
      !cards.some((c) => c.isCommander && /creature card from (?:your|a) graveyard/i.test(c.oracleText))
    )
      continue;
    const mv = add.mv ?? 9;
    const linked = interactions.filter(
      (l) =>
        (l.from === add.name && used.has(l.to.toLowerCase())) ||
        (l.to === add.name && used.has(l.from.toLowerCase())),
    );
    const direct = linked.some((l) => core.has(l.from) || core.has(l.to));
    const peer = add.peer?.score ?? 0;
    if (!focus && goal !== "Bracket") {
      if (goal === "Balance" && /sacrifice an artifact/i.test(add.oracleText) && !direct && !add.peer?.direct)
        continue;
      if (
        goal === "Balance" &&
        !add.bench &&
        !add.land &&
        !add.peer?.direct &&
        peer < 24 &&
        add.near &&
        !jobsIn.includes("Protection") &&
        !jobsIn.includes("Answers")
      )
        continue;
      if (
        add.manaCost?.includes("{C}") &&
        cards.filter((c) => c.land && c.produces?.includes("C")).reduce((v, c) => v + c.quantity, 0) < 12
      )
        continue;
      if (cheat && /Creature/.test(add.typeLine) && mv < 5 && !theme) continue;
      if (/sacrifice an artifact/i.test(add.oracleText) && supports(/Artifact/) < 12) continue;
      if (/sacrifice a creature/i.test(add.oracleText) && supports(/Creature/) < 18 && !direct) continue;
      if (/choose a creature type|chosen type/i.test(add.oracleText) && !theme) continue;
      if (add.land && (!needsLand || !add.produces?.length)) continue;
      if (!theme && !direct && !add.bench && peer < 30 && mv >= 4) continue;
      if (
        /sacrifice (?:an? )?(?:artifact|creature)/i.test(add.oracleText) &&
        !direct &&
        !theme &&
        !add.peer?.direct &&
        goal === "Balance"
      )
        continue;
      if (add.near && !theme && !direct && !add.bench && peer < 25 && !jobsIn.length) continue;
    }
    const missing = nearFinishes.get(add.name);
    const choices = eligible.filter(({ c, essential }) => {
      if(protect?.(c,add))return false;
      if (fitValue && fitValue(c)>fitValue(add)) return false;
      if (c.land && !add.land && (!focus || d.lands <= aim)) return false;
      if (goal === "Bracket") return flagged.includes(c) && c.land === add.land;
      if (focus) return true;
      if (!hasRecoveryTarget(add,cards,c)) return false;
      if (!protect && losesOpeningPlay(c,add,target)) return false;
      if (goal === "Balance" || goal === "Connections") {
        if ((c.mv ?? 9) <= 2 && mv > 2 &&
            (jobsOf(c).includes("Protection") || /\b(?:hexproof|indestructible)\b/i.test(c.oracleText))) return false;
      }
      if (peerTrial && (!/Creature/.test(add.typeLine) || !theme || (theme !== fit(c) && !(landEngine(c) && landEngine(add))) ||
          mv > (c.mv ?? 0) || (/Legendary/.test(c.typeLine) && !/Legendary/.test(add.typeLine)) ||
          (!direct && !jobsIn.length && !add.peer?.direct && !(landEngine(c) && landEngine(add))) || tactical.lost(c,add).length)) return false;
      if (goal === "Connections" && missing?.names.includes(c.name)) return false;
      if (surplusBody(c) && !safe(c) && (mv > (c.mv ?? 0) || tactical.lost(c, add).length)) return false;
      if (goal === "Balance" && (c.mv ?? 9) <= 2 && (add.land || mv > 2)) return false;
      if (tactical.risks(c, add).length || (bridge && (bridge.from === c.name || bridge.to === c.name)))
        return false;
      if (
        goal === "Balance" &&
        jobsOf(c).includes("Ramp") &&
        d.groups[0].total <= 12 &&
        !jobsIn.includes("Ramp")
      )
        return false;
      if (
        c.land ||
        (jobsOf(c).includes("Protection") && !jobsIn.includes("Protection")) ||
        (jobsOf(c).includes("Answers") && !jobsIn.includes("Answers")) ||
        essential.some((j) => !jobsIn.includes(j))
      )
        return false;
      if (
        goal === "Balance" &&
        jobsOf(c).includes("Ramp") &&
        (c.mv ?? 9) <= 2 &&
        cheapRamp < 9 &&
        (!jobsIn.includes("Ramp") || mv > 2)
      )
        return false;
      return true;
    });
    const price = ({ c, base, jobs }: (typeof eligible)[number]) =>
      base -
      (surplusBody(c) &&
      mv <= 3 &&
      (jobsIn.includes("Ramp") || jobsIn.includes("Answers") || goal === "Draw") &&
      !tactical.lost(c, add).length
        ? 18
        : 0) +
      tactical.lost(c, add).length * 5 -
      jobs.filter((j) => jobsIn.includes(j)).length * 3 -
      Number(c.typeLine === add.typeLine) * 1.3 -
      Number((c.mv ?? 0) > mv && jobs.some((j) => jobsIn.includes(j))) * 2 +
      Number(linked.some((l) => l.from === c.name || l.to === c.name)) * 4;
    const out = size === 100 ? choices.sort((a, b) => price(a) - price(b))[0]?.c : null;
    if (size === 100 && !out) continue;
    if (add.land && !needsLand && !out?.land && !focus) continue;
    if (out?.land && add.land && !critical.has(out.name) && !focus) continue;
    const left = out ? cards.filter((c) => c !== out) : cards;
    const next = assessCommanderBracket([...left.map((c) => c.name), add.name], target);
    if (next.minimumBracket > d.floor && next.minimumBracket > target) continue;
    if (goal === "Balance" && next.minimumBracket > d.floor) continue;
    if (target < 5 && next.gameChangers.includes(add.name) && next.conflicts.length) continue;
    if (target < 4 && next.fastMana.includes(add.name)) continue;
    if (target < 5 && detectMassLandDenial([add]).length) continue;
    if (
      target < 4 &&
      (detectExtraTurnCards([add]).length ||
        [...next.twoCardCombos, ...(pairs ?? [])].some(
          (p) => p.includes(add.name) && p.every((n) => n === add.name || left.some((c) => c.name === n)),
        ))
    )
      continue;
    const partners = interactions.filter(
      (l) =>
        (l.from === add.name && used.has(l.to.toLowerCase()) && l.to !== out?.name) ||
        (l.to === add.name && used.has(l.from.toLowerCase()) && l.from !== out?.name),
    );
    const lead =
      partners.find((l) => left.some((c) => c.isCommander && (c.name === l.from || c.name === l.to))) ??
      partners[0];

    const relief =
      !!out &&
      critical.has(out.name) &&
      d.conflicts.length > 0 &&
      (next.conflicts.length < d.policy.conflicts.length ||
        d.live.flat().includes(out.name) ||
        d.denial.includes(out.name) ||
        d.turns.includes(out.name) ||
        (d.policy.gameChangers.includes(out.name) &&
          next.gameChangers.length < d.policy.gameChangers.length));
    const unlock = missing && !missing.names.includes(out?.name ?? "") ? missing : null;
    const aligns =
      goal === "Balance" ||
      (goal === "Bracket" && relief) ||
      (goal === "Connections" && (lead || bridge || unlock)) ||
      jobsIn.includes(goal as Job);
    if (!aligns) continue;
    const tempo = out && out.mv != null && add.mv != null ? out.mv - add.mv : 0;
    const old = out ? jobsOf(out) : [];
    const gains = jobsIn.filter((j) => !old.includes(j));
    const lost = old.filter((j) => !jobsIn.includes(j));
    const efficient = jobsIn.some((j) => old.includes(j)) && tempo > 0;
    const acceleration =
      !add.land &&
      cheapRamp < 8 &&
      jobsIn.includes("Ramp") &&
      mv <= 2 &&
      (!old.includes("Ramp") || tempo > 0);
    const peerFit = add.peer && add.peer.with !== out?.name ? Math.min(6, peer / 40) : 0;
    const needed = gains.filter((j) => deficit(j) > 0);
    if (
      goal === "Balance" &&
      !focus &&
      out &&
      old.includes("Draw") &&
      !jobsIn.includes("Draw") &&
      d.groups[1].total < 13
    )
      continue;
    if (!unlock && !lead && !jobsIn.length && !add.land && !relief && !theme && !peerFit) continue;
    if (goal === "Balance" && !focus) {
      if (!needed.length && !efficient && !acceleration && !theme && !direct && !add.land && peerFit < 2)
        continue;
      if (!theme && !direct && !peerFit && !add.bench && add.near && mv > 2 && !efficient) continue;
      if (tempo < -2 && !direct && !theme) continue;
    }
    // Repeated entry draws count token copies. A cast trigger or a tapped counter converter cannot do that.
    const threshold = Number(add.oracleText.match(/power ([34]) or greater/)?.[1]);
    const entryDraw =
      goal === "Draw" &&
      mv <= 4 &&
      /whenever (?:a|another) creature you control with power [34] or greater enters, draw a card/i.test(
        add.oracleText,
      ) &&
      spells.filter((c) => /Creature/.test(c.typeLine) && (c.power ?? 0) >= threshold).length >= 12 &&
      cards.some((c) => c.isCommander && /create .*token .*copy/i.test(c.oracleText));
    // A requested replacement for a cheap mana creature should still accelerate on the same turn.
    const tapSource = (c: Piece) => /(?:^|\n)\{T\}: Add (?:\{|one mana)/i.test(c.oracleText);
    const keepsStart =
      !!focus &&
      goal === "Ramp" &&
      out &&
      (out.mv ?? 9) <= 2 &&
      tapSource(out) &&
      !add.land &&
      mv <= (out.mv ?? 0) &&
      tapSource(add) &&
      !/enters tapped|spend this mana only/i.test(add.oracleText);
    const weight =
      (keepsStart ? 16 : 0) +
      (entryDraw ? 22 : 0) +
      (goal === "Balance" && mv <= 2 && jobsIn.includes("Ramp") && (direct || theme) ? 8 : 0) +
      (unlock ? (goal === "Connections" ? 22 : 4) : 0) +
      (out ? -4 * tactical.lost(out, add).length : 0) +
      (bridge ? (goal === "Connections" ? 9 : 2) : 0) +
      (theme ? 5 : 0) +
      (direct ? 4 : 0) +
      peerFit +
      (add.peer?.direct ? 3 : 0) +
      (goal === "Connections" ? Math.min(8, partners.length) : Math.min(2, partners.length) * 0.5) +
      (acceleration ? 5 : 0) +
      (efficient ? 2 : 0) +
      needed.reduce((s, j) => s + 2 + deficit(j) * 4, 0) -
      lost.length * 3 +
      (add.land && needsLand ? Math.min(14, (aim - d.lands) * 2) : 0) +
      (relief ? 10 : 0) +
      (add.bench ? 2 : 0) +
      Math.min(3, tempo) * 0.65 -
      mv * 0.35 -
      (out ? Math.min(4, counts.get(out.name) ?? 0) : 0);
    if (goal === "Balance" && weight <= 0 && !focus) continue;
    const impact = out && size===100
      ? manaChange(manaBefore,manaHealth(cards.map(c=>c.key===out.key?add:c)))
      : null;
    if(impact?.risk&&!focus&&!relief)continue;
    const trade = out?.oracleText
      .replace(/\([^()]*\)/g, "")
      .split("\n")
      .filter((t) => t.length > 15)
      .at(-1);
    const loss = out ? tactical.lost(out, add)[0] : undefined;
    const broken = out && finishes.find((line) => line.names.includes(out.name));
    const notes = [
      out && repeatableSelection(out) && !repeatableSelection(add)
        ? "This cuts repeatable early card selection. You lose a way to find your next land or answer." : "",
      out && tempo<0 && !add.land && !out.land
        ? "Mana value rises from "+out.mv+" to "+add.mv+"." : "",
      combatReuseNote(add,left),
      jobsIn.includes("Recovery") ? recoveryCostNote(add) : "",
      impact?.risk || "",
      tactical.caution(add),
      peerTrial ? "Same-theme experiment. No unprotected cuts were available. Review the ability you give up." : "",
      keepsStart
        ? "Keeps the early mana play. " + add.oracleText.split("\n").find((s) => s.includes("{T}: Add"))
        : "",
      unlock
        ? "Completes “" +
          unlock.title +
          "” with " +
          unlock.names.filter((n) => n !== add.name).join(", ") +
          ". " +
          unlock.caveat
        : "",
      broken ? "This cut breaks “" + broken.title + "”. Choose another cut to keep that finish." : "",
      bridge && bridge.from !== out?.name && bridge.to !== out?.name
        ? bridge.from +
          " → " +
          add.name +
          " → " +
          bridge.to +
          ". Check whether " +
          bridge.input +
          " can lead to " +
          bridge.output +
          "."
        : "",
      out && mv<=2 &&
      (out.mv ?? 9) <= 2 &&
      (add.manaCost?.match(/\{[WUBRG]\}/g)?.length ?? 0) > (out.manaCost?.match(/\{[WUBRG]\}/g)?.length ?? 0)
        ? "More colored mana is needed early. Test this hand before you commit."
        : "",
      loss ? "Check " + loss.label.toLowerCase() + ". " + loss.question : "",
      theme ? theme + " for " + [...core].join(" and ") + "." : "",
      acceleration ? "Early ramp " + cheapRamp + " → " + (cheapRamp + 1) + " at two mana or less." : "",
      ...needed.map(
        (j) =>
          j +
          " " +
          d.groups[jobs.indexOf(j)].total +
          " → " +
          (d.groups[jobs.indexOf(j)].total + 1) +
          " (aim for " +
          targets[jobs.indexOf(j)] +
          ").",
      ),
      peerFit && add.peer
        ? "Played alongside " +
          add.peer.with +
          " in " +
          add.peer.shared +
          " of " +
          add.peer.total +
          " sampled decks containing it."
        : "",
      out && trade && !relief
        ? "Giving up " +
          out.name +
          " means losing this ability — “" +
          trade.trim().slice(0, 135) +
          (trade.length > 135 ? "…" : "") +
          "”"
        : "",
      relief ? "Removes a flagged card. Check the remaining table expectations." : "",
      add.land
        ? out?.land
          ? "Keeps your land count steady."
          : "Adds a land source."
        : needed.length
          ? ""
          : "",
      entryDraw
        ? "Each qualifying creature that enters can draw a card, including token copies."
        : "",
      lead ? lead.from + " → " + lead.to + " — " + lead.reason + "." : "",

      out?.name === "Ancient Tomb" ? "You lose a two-mana land. Expect a slower start." : "",
      tempo > 0 && !add.land && !out?.land
        ? "Mana value drops by " + tempo + ". Check variable and alternative costs."
        : "",
      out && jobsOf(out).some((j) => !jobsIn.includes(j))
        ? "Gives up " +
          jobsOf(out)
            .filter((j) => !jobsIn.includes(j))
            .join(", ") +
          "."
        : "",
    ];
    ideas.push({ out: out ?? null, add, reason: notes.filter(Boolean).join(" "), weight:weight+Math.max(-5,Math.min(5,(impact?.delta??0)*2)) });
  }
  const gain = (p:Plan) => fitValue && p.out ? fitValue(p.add)-fitValue(p.out) : 0;
  const ranked = ideas.sort((a, b) => (target>=4?b.weight-a.weight:gain(b)-gain(a)) || gain(b)-gain(a) || b.weight - a.weight || a.add.name.localeCompare(b.add.name));
  const seen = new Set<string>();
  const distinct = ranked.filter((p) => p.out && !seen.has(p.out.key) && seen.add(p.out.key));
  const screen=manaScreen(cards);
  const accepted:Plan[]=[];
  for(const candidate of [...distinct.slice(0,4),...ranked.filter(p=>!distinct.slice(0,4).includes(p))]){
    if(!focus&&size===100&&candidate.out&&!screen(candidate.out,candidate.add))continue;
    accepted.push(candidate);
    if(accepted.length===12)break;
  }
  return accepted;
}
// An explicit swap takes one card, even when several basics share a row.
export function previewExchange(cards:Piece[],p:Plan) {
  const next=cards.slice();
  const i=next.findIndex(c=>c.key===p.out?.key);
  if(i<0)next.push(p.add);
  else {
    const old=next[i];
    next.splice(i,1,p.add,...(old.quantity>1?[{...old,quantity:old.quantity-1}]:[]));
  }
  if(p.existingCopies){
    const merged=next.filter(c=>c.key!==p.add.key);
    merged.push({...p.add,quantity:p.existingCopies+1});
    return merged;
  }
  return next;
}

export function changeOps(p: Plan) {
  const ops: DeckEditOpV1[] = [],
    undo: DeckEditOpV1[] = [];
  if (p.out && p.out.quantity>1) {
    ops.push({op:"setCopies",cardKey:p.out.key,copies:p.out.quantity-1});
    undo.push({op:"setCopies",cardKey:p.out.key,copies:p.out.quantity});
  } else if (p.out) {
    ops.push({ op: "moveCard", cardKey: p.out.key, board: "cut" });
    undo.push({ op: "moveCard", cardKey: p.out.key, board: "mainboard" });
  }
  if(p.existingCopies){
    ops.push({op:"setCopies",cardKey:p.add.key,copies:p.existingCopies+1});
    undo.unshift({op:"setCopies",cardKey:p.add.key,copies:p.existingCopies});
  }else if (p.add.bench) {
    ops.push({ op: "moveCard", cardKey: p.add.key, board: "mainboard" });
    undo.unshift({ op: "moveCard", cardKey: p.add.key, board: "considering" });
  } else {
    ops.push({
      op: "addCard",
      name: p.add.name,
      oracleId: p.add.oracleId,
      isLand: p.add.land,
      board: "mainboard",
    });
    undo.unshift({ op: "removeCard", cardKey: p.add.key });
  }
  return { ops, undo };
}

// Recompute after each accepted swap. Reusing the first three independent suggestions
// can cut the same card twice or assemble a forbidden pair.
export function tunePackage(data: Evidence, target: Target, goal: Goal, locks: string[]) {
  const first = diagnose(data.cards, target, data.pairs);
  if (!first.complete || data.pairs === null) return null;
  const swaps: Plan[] = [];
  const originalLines = playLines(data.cards);
  let model = data,
    report = first;
  for (let i = 0; i < 3; i++) {
    const proposed = planChanges(model, target, goal, [...locks, ...swaps.map((s) => s.add.name)], "");
    const step = proposed.find((p) => {
      if (!p.out) return false;
      if (goal !== "Bracket" && originalLines.lost(p.out, p.add).length) return false;
      const probe = diagnose([...model.cards.filter((c) => c.key !== p.out?.key), p.add], target, data.pairs);
      if (
        !probe.complete ||
        probe.floor > Math.max(target, report.floor) ||
        probe.conflicts.some((c) => !report.conflicts.includes(c))
      )
        return false;
      if (goal === "Bracket")
        return probe.floor < report.floor || probe.conflicts.length < report.conflicts.length;
      if (goal === "Connections") return probe.links.length > report.links.length;
      if (goal !== "Balance")
        return (
          probe.groups.find((g) => g.job === goal)!.total > report.groups.find((g) => g.job === goal)!.total
        );
      return (
        (probe.score ?? 0) > (report.score ?? 0) &&
        probe.groups.every((g, j) => g.total >= Math.min(g.target, report.groups[j].total))
      );
    });
    if (!step) break;
    swaps.push(step);
    model = {
      ...model,
      cards: [...model.cards.filter((c) => c.key !== step.out?.key), step.add],
      pool: model.pool.filter((c) => c.key !== step.add.key),
    };
    report = diagnose(model.cards, target, model.pairs);
  }
  return swaps.length < 2
    ? null
    : {
        swaps,
        report,
        ops: swaps.flatMap((p) => changeOps(p).ops),
        undo: [...swaps].reverse().flatMap((p) => changeOps(p).undo),
      };
}

// Respond to general rebuild questions only. Keep requests about specific cards,
// opponents or edits on the conversational path.
export function recoveryAdvice(cards: Piece[], question: string): string | null {
  if (
    !/\b(wipes?|wiped|wrath|sweeper|board clear)\b/i.test(question) ||
    !/\b(after|recover|rebuild|survive|bounce back|wiped)\b/i.test(question) ||
    /\b(swap|remove|replace|add|buy|sell|without|except|if|counter|prevent|artifact|enchantment|land destruction)\b/i.test(
      question,
    )
  )
    return null;
  const lead = cards.find((c) => c.isCommander);
  if (!lead) return null;
  const library = cards.filter((c) => !c.isCommander && !c.land);
  if (library.some((c) => question.toLowerCase().includes(c.name.toLowerCase()))) return null;
  const cheap = (a: Piece, b: Piece) => (a.mv ?? 99) - (b.mv ?? 99) || a.name.localeCompare(b.name);
  const recover = library
    .filter((c) => jobsOf(c).includes("Recovery") && /from (?:your|a) graveyard/i.test(c.oracleText))
    .sort(cheap)[0];
  const dig = library
    .filter(
      (c) =>
        /\b(Instant|Sorcery)\b/.test(c.typeLine.split("//")[0]) &&
        /^(?:draw (?:a|two|three|\d+) cards?|scry \d+[.,] (?:then )?draw a card)/im.test(c.oracleText) &&
        !/additional cost|as long as|only if|target|sacrifice|discard|unless|if you|pay [^.\n]*life/i.test(
          c.oracleText,
        ),
    )
    .sort(cheap)[0];
  const exile = /\bexil/i.test(question);
  const lines = [
    exile
      ? "After an exile wipe, don’t count on recovering the exiled creatures from the graveyard."
      : "Assuming a creature wipe left lands in play, rebuild in two waves.",
  ];
  if (recover && !exile) {
    const ability = recover.oracleText.split("\n").find((s) => /from (?:your|a) graveyard/i.test(s));
    lines.push("Check whether " + recover.name + " can bring back a key piece. " + ability);
  } else if (dig) {
    lines.push(
      "If you have " +
        dig.name +
        ", use it to look for the next land or a way to refill before committing your board again.",
    );
  }
  const links = deckLinks(cards);
  const support = library
    .filter(
      (c) =>
        /\bCreature\b/i.test(c.typeLine.split("//")[0]) &&
        links.some((l) => l.from === c.name && l.to === lead.name && l.strength >= 0.8),
    )
    .sort(cheap)[0];
  const trigger = lead.oracleText.split("\n").find((s) => /whenever .*enters/i.test(s));
  lines.push(
    "If you recast " +
      lead.name +
      " from the command zone, budget two extra generic mana for each prior cast from there.",
  );
  if (support && trigger) {
    lines.push(
      "If you can untap with " +
        lead.name +
        ", follow with " +
        support.name +
        ". " +
        lead.name +
        " triggers here. " +
        trigger,
    );
  }
  const finish = winningLines(
    cards,
    cards.filter((c) => c.isCommander).map((c) => c.name),
  )[0];
  if (finish) lines.push("Rebuild toward " + finish.names.join(" → ") + ". " + finish.caveat);
  else if (support) {
    const payoff = library.find(
      (c) =>
        /\b(Enchantment|Artifact)\b/.test(c.typeLine) &&
        /whenever [^.\n]*enters[^.\n]*(damage|loses? [^.\n]*life)/i.test(c.oracleText) &&
        links.some((l) => l.from === support.name && l.to === c.name),
    );
    if (payoff)
      lines.push(
        "If " +
          payoff.name +
          " survived, look for damage from the next entry. " +
          payoff.oracleText.split("\n").find((s) => /whenever .*enters.*(?:damage|life)/i.test(s)),
      );
  }
  lines.push("Hold a second threat in reserve in case the table clears again.");
  return lines.join("\n");
}
