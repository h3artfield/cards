import { blueprint } from "./blueprint";
import {
  combinedGoldenOracleText,
  type GoldenCatalogOracleCard as Card,
  lookupGoldenByName,
} from "../../../scripts/lib/load-golden-catalog-index";
import {
  paperMetaForOracle,
  type DeckResolutionCatalog,
} from "../../../scripts/lib/load-deck-resolution-catalog";
import { isPlayableInCommanderFormat } from "../deck-builder/commander-format-legality-snapshot-v1";
import { deckLinks } from "../semantic-visualization/deck-links";
import { assessCommanderBracket } from "../bracket-policy/december-2026";
import { peerEvidence, popular } from "./affinity-server";
import { deckCardKeyV1, type EditableDeckV1, type EditableDeckCardV1 } from "./types-v1";
import { workshopEvidence } from "./workshop-server";
import { diagnose, chance, jobsOf, jobs, type Target, type Piece } from "./workshop";
import { cautionFor, type Bulletin } from "./bulletins";
import { strategy } from "./game-plan";
export class DraftIssue extends Error {}
const shape = (c: Card) => ({
  name: c.canonicalName,
  oracleId: c.oracleId,
  oracleText: combinedGoldenOracleText(c),
  typeLine: c.typeLine,
  land: /\bLand\b/.test(c.typeLine.split("//")[0]),
  isCommander: false,
});
export function eligible(catalog: DeckResolutionCatalog, c: Card, news: Bulletin[]) {
  return (
    paperMetaForOracle(catalog, c.oracleId).paperEligible &&
    isPlayableInCommanderFormat(c) &&
    !cautionFor(news, c.canonicalName)
  );
}
export function favorites(cat: DeckResolutionCatalog, ids: string[], news: Bulletin[]) {
  if (!ids.length || new Set(ids).size !== ids.length || ids.length > 30)
    throw new DraftIssue("Choose 1–30 different cards.");
  return ids.map((id) => {
    const c = cat.byOracleId.get(id);
    if (!c || !eligible(cat, c, news))
      throw new DraftIssue((c?.canonicalName ?? "Unknown card") + " is unavailable for Commander.");
    return c;
  });
}
export function leaders(
  cat: DeckResolutionCatalog,
  seeds: Card[],
  canLead: (name: string) => boolean,
  news: Bulletin[],
) {
  const cards = seeds.map(shape),
    colors = new Set(seeds.flatMap((c) => c.colorIdentity)),
    peers = peerEvidence(cards);
  const matches = [];
  for (const c of cat.byOracleId.values()) {
    if (
      !canLead(c.canonicalName) ||
      ![...colors].every((k) => c.colorIdentity.includes(k)) ||
      !eligible(cat, c, news)
    )
      continue;
    const card = shape(c),
      others = cards.filter((p) => p.oracleId !== card.oracleId);
    const links = deckLinks([...others, card]).filter((l) => l.from === card.name || l.to === card.name);
    const peer = peers.get(c.oracleId);
    const tribe =
      others.length > 1 &&
      !links.length &&
      others.find(
        (p) =>
          p.typeLine.includes("Creature") &&
          p.typeLine
            .split("—")[1]
            ?.trim()
            .split(" ")
            .some((t) => t.length >= 3 && card.oracleText.includes(t)),
      );
    const chosen = others.length < cards.length;
    const reasons = [
      ...links.slice(0, 2).map((l) => l.from + " → " + l.to + " · " + l.reason + "."),
      ...(tribe ? [tribe.name + " shares a creature type named in the rules text."] : []),
      ...(peer
        ? [peer.shared + " of " + peer.total + " sample lists with " + peer.with + " also ran this card."]
        : []),
      ...(chosen
        ? [
            cards.length === 1
              ? "Your favorite can start in the command zone, so you can cast it without drawing it."
              : "One of your favorites can lead.",
          ]
        : []),
    ];
    matches.push({
      name: card.name,
      id: c.oracleId,
      colors: c.colorIdentity,
      text: card.oracleText,
      reason: reasons.join(" ") || "Covers your colors. No direct interaction detected.",
      weight:
        new Set(links.map((l) => (l.from === card.name ? l.to : l.from))).size * 5 +
        links.reduce((sum, l) => sum + (l.reason.startsWith("Matches the") ? 1 : 4), 0) +
        Number(!!tribe) * 4 +
        Number(chosen) * (cards.length === 1 ? 30 : 6) +
        Math.min(8, (peer?.score ?? 0) / 7) -
        (c.colorIdentity.length - colors.size) * 2 +
        Math.log1p(popular(c.oracleId)) / 4,
    });
  }
  const ranked = matches.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
  const options = ranked.slice(0, 6);
  // If a favorite can lead all the others, let the player try that route
  // even when more popular commanders fill the first six spots.
  const selected = new Set(seeds.map((c) => c.oracleId));
  if (!options.some((c) => selected.has(c.id))) {
    const favorite = ranked.find((c) => selected.has(c.id));
    if (favorite) options[options.length - 1] = favorite;
  }
  return options;
}
function row(c: Card, seed = false): EditableDeckCardV1 {
  const markerIds = seed ? ["build-around"] : [];
  return {
    name: c.canonicalName,
    oracleId: c.oracleId,
    cardKey: deckCardKeyV1({ name: c.canonicalName, oracleId: c.oracleId }),
    isLand: shape(c).land,
    isBasicLand: /Basic Land/.test(c.typeLine),
    copies: 1,
    origin: seed ? "user" : "professor",
    board: "mainboard",
    markerIds,
    primaryMarkerId: markerIds[0] ?? null,
    professor: null,
  };
}
export async function construct(
  cat: DeckResolutionCatalog,
  deck: EditableDeckV1,
  seeds: Card[],
  target: Target,
  news: Bulletin[],
) {
  const colors = deck.commander.colorIdentity;
  const bad = seeds.filter((c) => c.colorIdentity.some((t) => !colors.includes(t)));
  if (bad.length)
    throw new DraftIssue(
      deck.commander.name +
        " cannot include " +
        bad.map((c) => c.canonicalName).join(", ") +
        ". Choose a commander covering all their colors.",
    );
  deck.cards = seeds.filter((c) => c.oracleId !== deck.commander.oracleId).map((c) => row(c, true));
  deck.markers = [{ id: "build-around", label: "Build around", scope: "deck" }];
  deck.bracket = target;
  const initial = await workshopEvidence(deck, cat, "", true);
  const { cards, pool } = initial;
  const current = diagnose(cards, target, initial.pairs);
  if (current.conflicts.length)
    throw new DraftIssue(
      "Your picks need a different bracket or a rules review. " + current.conflicts.join(" "),
    );
  const design = blueprint(cards);
  const { fit } = strategy(cards);
  const links = deckLinks([...cards, ...pool]);
  const fixed = new Set(cards.map((c) => c.name));
  const matches = (p: Piece) =>
    links.filter((l) => (l.from === p.name && fixed.has(l.to)) || (l.to === p.name && fixed.has(l.from)));
  const plan = cards.map((c) => c.oracleText).join(" ");
  const landfall = design.lands;
  const sacrifice = /when(?:ever)? [^.]* (?:dies|die)|whenever you sacrifice/i.test(plan);
  const safeFit = (c: Piece) => {
    if (
      !sacrifice &&
      !design.family &&
      !design.offspring &&
      /sacrifice (?:a|another) creature:/i.test(c.oracleText)
    )
      return false;
    if (
      !sacrifice &&
      /sacrifice an artifact/i.test(c.oracleText) &&
      !/(?:artifact|treasure|clue)/i.test(plan)
    )
      return false;
    if (/choose a creature type|chosen type|creatures of that type/i.test(c.oracleText) && !c.peer?.direct)
      return false;
    if (/land cards? from your graveyard/i.test(c.oracleText) && !landfall && !/land card/i.test(plan))
      return false;
    return true;
  };
  const base = pool
    .filter(
      (p) =>
        safeFit(p) &&
        design.compatible(p, colors) &&
        !p.land &&
        !p.flexLand &&
        !cautionFor(news, p.name) &&
        !/\{C\}/.test(colors.length ? (p.manaCost ?? "") : ""),
    )
    .map((p) => ({
      p,
      roles: jobsOf(p),
      score:
        design.bonus(p) +
        Math.min(3, matches(p).length) * 3 +
        Number(!!fit(p)) * 4 +
        Math.min(11, (p.peer?.score ?? 0) / 10) +
        Number(!!p.peer?.direct) * 3 +
        Math.log1p(popular(p.oracleId)) -
        (p.mv ?? 6) * 0.52,
    }))
    .sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name));
  const chosen = [...cards];
  const picked = new Set(fixed);
  const highCurve = design.big || (!!design.family && (cards[0].mv ?? 0) >= 7);
  const spent = new Map(
    design.goals.map((g) => [g, chosen.filter((c) => !c.isCommander && g.test(c)).length]),
  );
  let expensive = chosen.filter((c) => !c.isCommander && (c.mv ?? 0) >= 6).length;
  const take = (p: Piece) => {
    if (picked.has(p.name) || cautionFor(news, p.name)) return false;
    if (
      !p.land &&
      jobsOf(p).includes("Ramp") &&
      chosen.filter((c) => jobsOf(c).includes("Ramp")).length >= (landfall || highCurve ? 17 : 14)
    )
      return false;
    if (!p.land) {
      if ((p.mv ?? 0) >= 6 && expensive >= (design.big ? 17 : highCurve ? 15 : landfall ? 10 : 8))
        return false;
      if (design.goals.some((g) => g.test(p) && (spent.get(g) ?? 0) >= g.goal + (g.goal < 10 ? 3 : 5)))
        return false;
    }
    const policy = assessCommanderBracket([...picked, p.name], target);
    if (
      policy.conflicts.length ||
      (target <= 3 &&
        initial.pairs?.some(
          (pair) => pair.includes(p.name) && pair.every((n) => n === p.name || picked.has(n)),
        ))
    )
      return false;
    if (!p.land) {
      if ((p.mv ?? 0) >= 6) expensive++;
      for (const g of design.goals) if (g.test(p)) spent.set(g, 1 + (spent.get(g) ?? 0));
    }
    chosen.push(p);
    picked.add(p.name);
    deck.cards.push(row(cat.byOracleId.get(p.oracleId)!));
    return true;
  };
  const lands = Math.max(landfall ? 40 : highCurve ? 39 : (cards[0].mv ?? 0) >= 5 ? 38 : 37, current.lands);
  let available = 100 - lands - (chosen.length - current.lands);
  const fill = (limit: number, keep: (c: (typeof base)[number]) => boolean) => {
    for (const entry of base) {
      if (limit <= 0 || available <= 0) break;
      if (keep(entry) && take(entry.p)) {
        limit--;
        available--;
      }
    }
  };
  const count = (test: (c: Piece) => boolean) =>
    chosen.filter((c) => !c.isCommander && !c.land && test(c)).length;
  const early = (c: Piece) =>
    jobsOf(c).includes("Ramp") &&
    (c.mv ?? 9) <= 2 &&
    /^(?:\{1\}, )?\{T\}: add |search your library for [^.]*battlefield|additional land/i.test(c.oracleText) &&
    !/as an additional cost|whenever|equipped creature|activate only if|spend this mana only|sacrifice [^.]*: add/i.test(
      c.oracleText,
    );
  if (colors.length > 1)
    fill(
      3,
      (c) =>
        early(c.p) &&
        !c.p.typeLine.includes("Creature") &&
        /any color|\{C\}.*\{[WUBRG]\}|add \{[WUBRG]\}\{[WUBRG]\}/i.test(c.p.oracleText),
    );
  if (colors.length > 1)
    fill(
      4,
      (c) =>
        early(c.p) &&
        /any color|any one color|two mana of different colors|search your library|add \{[WUBRG]\}\{[WUBRG]\}|\{C\}.*\{[WUBRG]\}/i.test(
          c.p.oracleText,
        ) &&
        !/opponent/i.test(c.p.oracleText),
    );
  fill(
    3 - count((c) => early(c) && !c.manaCost?.match(/[WUBRG]/)),
    (c) => early(c.p) && !c.p.manaCost?.match(/[WUBRG]/),
  );
  fill((highCurve || colors.length >= 3 ? 10 : 8) - count(early), (c) => early(c.p));
  if (highCurve && !design.big)
    fill(3, (c) => !c.p.land && (c.p.mv ?? 9) <= 2 && c.roles.includes("Draw") && !c.roles.includes("Ramp"));
  if (design.big)
    fill(
      4,
      (c) =>
        c.roles.includes("Draw") &&
        (c.p.mv ?? 9) <= 5 &&
        /draw (?:two|three)|look at the top|draw a card/i.test(c.p.oracleText),
    );

  if (highCurve) {
    fill(
      5,
      (c) =>
        c.roles.includes("Ramp") &&
        (c.p.mv ?? 9) <= 4 &&
        /add \{.\}\{.\}|search your library for [^.]*land|add [a-z]+ mana of any color/i.test(c.p.oracleText),
    );
  }
  if (!design.goals.length) fill(14, (c) => matches(c.p).length > 0 || !!c.p.peer?.direct || !!fit(c.p));
  if (design.family) fill(9, (c) => design.goals[0].test(c.p) && (c.p.mv ?? 9) <= 4);
  if (design.suits) fill(11, (c) => design.goals[0].test(c.p) && (c.p.mv ?? 9) <= 2);
  for (const g of design.goals) fill(g.goal - count(g.test), (c) => g.test(c.p));
  // Reserve actions while waiting to cast top-heavy threats.
  const cheap = (p: Piece) => (p.mv ?? 9) <= 2 && !p.manaCost?.includes("{X}");
  const firstTurns = highCurve ? 27 : design.family ? 30 : 28;
  fill(
    Math.min(6, firstTurns - count(cheap)),
    (c) =>
      cheap(c.p) &&
      c.roles.some((j) => j === "Draw" || j === "Answers" || j === "Protection") &&
      !/each player draws|whenever an opponent discards/i.test(c.p.oracleText),
  );
  fill(4, (c) => !!c.p.peer?.direct && !design.goals.some((g) => g.test(c.p)) && (c.p.mv ?? 9) <= 5);
  fill(
    6 - count((c) => jobsOf(c).includes("Answers") && (c.mv ?? 9) <= 3),
    (c) => c.roles.includes("Answers") && (c.p.mv ?? 9) <= 3,
  );
  if (design.big)
    fill(
      2,
      (c) =>
        c.p.typeLine.includes("Artifact") &&
        (c.p.mv ?? 0) >= 3 &&
        (c.p.mv ?? 9) <= 6 &&
        /draw|add \{C\}|search your library|destroy target|exile target/i.test(c.p.oracleText),
    );
  const desired = [highCurve || landfall ? 15 : 11, 10, 10, 5, design.blink || sacrifice ? 3 : 1];
  jobs.forEach((j, i) =>
    fill(
      desired[i] - count((c) => jobsOf(c).includes(j)),
      (c) => c.roles.includes(j) && (j !== "Recovery" || !!c.p.peer?.direct || !!fit(c.p)),
    ),
  );
  fill(available, (c) => !design.goals.some((g) => g.test(c.p)) && !!c.p.peer?.direct);
  fill(
    available,
    (c) =>
      c.roles.includes("Answers") && (c.p.mv ?? 9) <= 3 && count((x) => jobsOf(x).includes("Answers")) < 12,
  );
  fill(available, (c) => !design.big && c.roles.length > 0 && ((c.p.mv ?? 10) <= 4 || design.big));
  if (design.big)
    fill(
      available,
      (c) => c.roles.length > 0 && !/each player|each opponent draws|whenever a player/i.test(c.p.oracleText),
    );
  fill(available, () => true);
  if (available)
    throw new DraftIssue("The available card pool is too small for this draft. Try another commander.");
  // Favor untapped fixing and typed duals over conditional lands that merely mention a color.
  const fixing = (c: Piece) => {
    const t = c.oracleText;
    const dual = colors.filter((k) => c.produces?.includes(k)).length >= 2;
    const tapped =
      /enters tapped/i.test(t) && !/pay 2 life|two or more opponents|two or fewer other lands/i.test(t);
    return (
      Number(dual) * 3 +
      Number(/— .*(Plains|Forest|Swamp|Island|Mountain)/.test(c.typeLine)) * 3 +
      Number(/commander.s color identity/.test(t)) * 3 -
      Number(tapped) * 6 -
      Number(
        /only|choose a creature|devotion|already|could produce|activate only|for each|unless you control|remove a|sacrifice an artifact/i.test(
          t,
        ),
      ) *
        4 +
      Math.log1p(popular(c.oracleId)) / 2
    );
  };
  const mana = pool
    .filter(
      (c) =>
        c.land &&
        !c.flexLand &&
        (c.produces?.length || /search your library for a basic land/i.test(c.oracleText)) &&
        !/Basic Land/.test(c.typeLine),
    )
    .sort((a, b) => fixing(b) - fixing(a));
  for (const c of mana) {
    if (chosen.length >= 100 - Math.max(8, lands - (colors.length ? 8 * colors.length : 6))) break;
    if (!colors.length) {
      if (
        /\{T\}: Add \{C\}/.test(c.oracleText) &&
        !/enters tapped|activate only|sacrifice this land unless/i.test(c.oracleText)
      )
        take(c);
      continue;
    }
    // Skip filter-only lands and original duals. The latter are poor default purchases.
    if (
      /^(?:Tundra|Underground Sea|Badlands|Taiga|Savannah|Scrubland|Volcanic Island|Bayou|Plateau|Tropical Island)$/.test(
        c.name,
      )
    )
      continue;
    const fetch = /search your library for (?:a|an) (?:Plains|Island|Swamp|Mountain|Forest|basic land)/i.test(
      c.oracleText,
    );
    const free =
      /^\{T\}: Add (?:\{[WUBRG]\}|one mana of any color|one mana of any type)/im.test(c.oracleText) ||
      /— (?:Plains|Island|Forest|Mountain|Swamp)/.test(c.typeLine);
    if (
      !free &&
      !/Pay 1 life, \{T\}: Add one mana of any color/i.test(c.oracleText) &&
      !(fetch && /^\{T\}, (?:Pay 1 life, )?Sacrifice/im.test(c.oracleText))
    )
      continue;
    if (
      /spend this mana only|activate only|could produce|choose a creature type/i.test(c.oracleText) &&
      !design.family
    )
      continue;
    if (
      colors.length > 1 &&
      !landfall &&
      /battlefield tapped|enters tapped/i.test(c.oracleText) &&
      !/pay 2 life|two or more opponents/i.test(c.oracleText)
    )
      continue;
    if (colors.length === 1 && !(landfall && /search your library for [^.]*land/i.test(c.oracleText)))
      continue;
    if (
      /any color|basic land card|any type of mana/i.test(c.oracleText) ||
      colors.filter((k) => c.produces?.includes(k)).length >= 2
    )
      take(c);
  }
  const names: Record<string, string> = {
    B: "Swamp",
    R: "Mountain",
    W: "Plains",
    G: "Forest",
    U: "Island",
    C: "Wastes",
  };
  const demand = (colors.length ? colors : ["C"]).map((k) => ({
    k,
    pips: 15 + chosen.reduce((a, c) => a + (c.manaCost?.split("{" + k + "}").length ?? 1) - 1, 0),
    n: deck.cards.find((c) => c.name === names[k])?.copies ?? 0,
  }));
  for (let i = chosen.length; i < 100; i++) {
    const best = demand.sort((a, b) => b.pips / (1 + b.n) - a.pips / (1 + a.n))[0];
    best.n++;
    const basic = lookupGoldenByName(cat, names[best.k]);
    if (!basic || !eligible(cat, basic, news)) throw new DraftIssue("Missing basic land in the catalog.");
    const existing = deck.cards.find((c) => c.oracleId === basic.oracleId);
    if (existing) existing.copies++;
    else deck.cards.push(row(basic));
  }
  const final = await workshopEvidence(deck, cat);
  const report = diagnose(final.cards, target, final.pairs);
  if (!report.complete || report.conflicts.length)
    throw new DraftIssue("Draft failed the final review. " + report.conflicts.join(" "));
  const relevant = report.links
    .filter((l) => fixed.has(l.from) || fixed.has(l.to))
    .sort(
      (a, b) => Number(fixed.has(b.from) && fixed.has(b.to)) - Number(fixed.has(a.from) && fixed.has(a.to)),
    );
  const distinct = new Set<string>();
  const examples = relevant.filter((l) => !distinct.has(l.reason) && distinct.add(l.reason)).slice(0, 5);
  const keyNames = new Set(seeds.map((c) => c.canonicalName));
  const support = seeds.map((c) => {
    const name = c.canonicalName;
    const connections = relevant.filter((l) => l.from === name || l.to === name);
    const friends = new Set(connections.map((l) => (l.from === name ? l.to : l.from)));
    for (const p of chosen) if (p.peer?.with === name && p.name !== name) friends.add(p.name);
    return {
      name,
      count: friends.size,
      partners: [...friends].sort((a, b) => Number(keyNames.has(b)) - Number(keyNames.has(a))).slice(0, 4),
    };
  });
  const opening = chosen
    .filter((c) => !c.isCommander && !c.land && early(c))
    .slice(0, 3)
    .map((c) => c.name);
  const protect = chosen
    .filter((c) => jobsOf(c).includes("Protection"))
    .slice(0, 2)
    .map((c) => c.name);

  deck.baselineCards = deck.cards.map((c) => ({ ...c }));
  return {
    gamePlan: design.goals.map((g) => {
      const hits = final.cards.filter((c) => !c.land && !c.isCommander && g.test(c));
      return {
        label: g.label,
        goal: g.goal,
        count: hits.length,
        why: g.why,
        examples: hits.slice(0, 4).map((c) => c.name),
        seen: chance(99, hits.length, 10, 1),
      };
    }),
    examples,
    support,
    opening,
    protect,
    score: report.score,
    floor: report.floor,
    lands: report.lands,
    roles: report.groups.map((g) => [g.job, g.total]),
    list: deck.cards.map((c) => c.copies + " " + c.name),
    comboChecked: !!final.pairs,
  };
}
