import { entryEvents } from "./entry-events";
import { reasoningEvidence } from "./deck-reasoning";
import { observed } from "../semantic-visualization/observed";
import { expertLines } from "../semantic-visualization/expert-lines";
import { planThemeChange, readTheme, type ThemeCard } from "./retheme";
import { deckCommandersV1, type EditableDeckV1 } from "./types-v1";

// Normal timing only (CR 117.1a, 702.8). A card mentioning flash can grant
// it to something else, or require an additional cost or condition. Include
// those cards for review rather than treating them as unconditional answers.
export function castingTiming(
  cards: readonly (Pick<ThemeCard, "name" | "types" | "text"> | undefined)[],
) {
  const fast = new Set<string>();
  const review = new Set<string>();
  for (const card of cards) {
    if (!card) continue;
    const frontType = card.types.split(" // ")[0].split(" — ")[0];
    if (/\bInstant\b/.test(frontType) || /^Flash(?:$|[,;]| \()/m.test(card.text))
      fast.add(card.name);
    else if (/\bflash\b|any time you could cast an instant/i.test(card.text))
      review.add(card.name);
  }
  return {
    defaultTiming:
      "Normal casting from hand with priority, listed face only. Instants and printed flash can respond. Other spells require your main phase with an empty stack unless a specific exception applies. Lands aren't spells. Check restrictions and permissions in Oracle. Activating an ability is separate from casting its source.",
    instantOrFlash: [...fast],
    checkOracleForExceptions: [...review],
  };
}

// Only the straightforward case of one optional mana-only kicker on
// a single face. Keep spell mana value separate from the total paid.
export function kickerPayments(cards:readonly (Pick<ThemeCard,"name"|"cost"|"text">|undefined)[]){
  const payments=new Map<string,{base:string;kicker:string;total:string}>();
  for(const card of cards){
    if(!card?.cost||!card.text||!/^(\{(?:\d+|[WUBRGC])\})+$/.test(card.cost))continue;
    const kicker=card.text.match(/^Kicker ((?:\{(?:\d+|[WUBRGC])\})+)(?: \([^)]*\))?$/m)?.[1];
    if(!kicker||card.text.includes(" // "))continue;
    const tokens=(card.cost+kicker).match(/\{[^}]+\}/g)??[];
    const generic=tokens.reduce((n,s)=>n+(Number(s.slice(1,-1))||0),0);
    const specific=tokens.filter(s=>/[WUBRGC]/.test(s)).join("");
    payments.set(card.name,{base:card.cost,kicker,total:((generic?"{"+generic+"}":"")+specific)||"{0}"});
  }
  return Object.fromEntries(payments);
}

// "Those three creatures" is not permission to assume the fourth one
// mentioned in an earlier example. Resolve against the last answer, not
// the entire library. Keep unresolvable counts explicit for the planner.
export function boardReference(question:string,previous:string,library:ThemeCard[]){
  const match=question.match(/\b(?:those|these|the same|only the|just the)\s+(two|three|four|five|six|seven|eight|nine|ten|[2-9]|10)\s+(creatures?|lands?|artifacts?|enchantments?|planeswalkers?|instants?|sorceries|sorcery|cards?)\b/i);
  if(!match||!previous)return;
  const numbers="zero one two three four five six seven eight nine ten".split(" ");
  const count=Number(match[1])||numbers.indexOf(match[1].toLowerCase());
  const type=match[2].toLowerCase().replace(/sorceries/,"sorcery").replace(/s$/,"");
  const norm=(s:string)=>s.toLowerCase().replaceAll("’","'");
  const last=norm(previous),now=norm(question);
  const aliases=library.map(c=>norm(c.name.split(",")[0]));
  const candidates=library.filter((c,i)=>{
    const short=aliases[i];
    const mentioned=mentionsCard(last,frontName(c))||short.length>=3&&aliases.indexOf(short)===aliases.lastIndexOf(short)&&mentionsCard(last,short);
    return mentioned&&(type==="card"||c.types.split(" // ")[0].split(" — ")[0].toLowerCase().split(/\s+/).includes(type));
  }).map(c=>c.name);
  const explicit=candidates.filter(c=>mentionsCard(now,norm(c)));
  const names=explicit.length===count?explicit:candidates;
  return {count,type,names,ambiguous:names.length!==count};
}

// Extract only explicit "cost: effect" clauses, in Oracle order. An activation
// is separate from the spell's mana cost. Quoted abilities granted to other
// objects, parenthetical keyword reminders and colons in names aren't costs.
export function activatedCosts(
  cards: readonly (Pick<ThemeCard, "name" | "text"> | undefined)[],
): Record<string, string[]> {
  const result = new Map<string, string[]>();
  for (const card of cards) {
    if (!card?.text || result.has(card.name)) continue;
    const costs: string[] = [];
    for (const line of card.text.replace(/\([^()]*\)/g, "").split("\n")) {
      const colon = line.indexOf(":");
      if (colon < 1) continue;
      const prefix = line.slice(0, colon);
      if (/["“”]/.test(prefix)) continue;
      const cost = prefix.split(" — ").at(-1)!.trim().replace(/^\d+\+\s*\|\s*/, "");
      if (
        /^(?:\{[^}]+\}|[+−-]?(?:\d+|X)$|(?:Sacrifice|Tap|Remove|Discard|Pay|Exile|Return|Put|Reveal|Collect|Waterbend) )/.test(
          cost,
        )
      )
        costs.push(cost);
    }
    if (costs.length) result.set(card.name, costs);
  }
  return Object.fromEntries(result);
}

// Match a complete name or printed front face. A shorter title such as
// "Opt" must not count as evidence for ordinary words such as "options".
// Callers normalize case and apostrophes once outside the catalog scan.
export function mentionsCard(text: string, name: string) {
  if (name.length < 3) return false;
  for (let pos = text.indexOf(name); pos >= 0; pos = text.indexOf(name, pos + 1)) {
    if (
      !/[\p{L}\p{N}]/u.test(text[pos - 1] ?? "") &&
      !/[\p{L}\p{N}]/u.test(text[pos + name.length] ?? "")
    )
      return true;
  }
  return false;
}

const frontName = (card: ThemeCard) => card.name.split(" // ")[0].toLowerCase().replaceAll("’", "'");

// Only the server catalog can supply rules text and command-zone options.
export function coachFacts(
  deck: EditableDeckV1,
  pool: ThemeCard[],
  question: string,
  summary: string,
  proposals: { in: string; out: string }[],
  locks: string[] = [],
  priorConversation = "",
  explaining = false,
) {
  const ids = new Map(pool.map((c) => [c.id, c])),
    names = new Map(pool.map((c) => [c.name.toLowerCase(), c]));
  const resolve = (c: { name: string; oracleId?: string | null }) =>
    ids.get(c.oracleId ?? "") ?? names.get(c.name.toLowerCase());
  const commanders = deckCommandersV1(deck).map(resolve);
  const body = deck.cards.filter((c) => c.board === "mainboard");
  const counts = new Map<string, number>();
  const references = (question + " " + summary + " " + priorConversation).toLowerCase().replaceAll("’", "'");
  const priority = new Set(proposals.slice(0, 5).flatMap((p) => [p.in, p.out]));
  // Include a specifically named comparison card even when it isn't in a
  // proposal. Keep it out of the library and subtype counts.
  const mentioned = question.toLowerCase().replaceAll("’", "'");
  const activeNames = new Set([...commanders, ...body].map((c) => c?.name));
  const comparisons = pool
    .filter((c) => !activeNames.has(c.name) && mentionsCard(mentioned, frontName(c)))
    .sort((a, b) => frontName(b).length - frontName(a).length)
    .slice(0, 4);
  const library = body.map((c) => {
    const card = resolve(c);
    if (card && /\bCreature\b/.test(card.types))
      for (const type of card.types.split("—")[1]?.trim().split(/\s+/) ?? [])
        counts.set(type, (counts.get(type) ?? 0) + c.copies);
    return [c.name, c.copies, card?.types ?? "?"];
  });
  const evidence = reasoningEvidence(
    [...deckCommandersV1(deck), ...body].map((c, i) => {
      const card = resolve(c);
      return {
        name: c.name,
        isCommander: i < commanders.length,
        typeLine: card?.types ?? "",
        oracleText: card?.text ?? "",
        mv: card?.mv,
        quantity: "copies" in c ? Number(c.copies) : 1,
      };
    }),
  );
  const related = new Set([
    ...evidence.recordedExamples.flatMap((e) => e.names),
    ...evidence.inferredLinks.flatMap(([a, b]) => [a, b]),
  ]);
  const rules: Record<string, string> = {};
  const mana: Record<string, string | number> = {};
  let used = 0;
  const order = (c: ThemeCard) =>
    mentionsCard(references, frontName(c))
      ? 0
      : related.has(c.name)
        ? 1
        : priority.has(c.name)
          ? 2
          : /Creature/.test(c.types)
            ? 3
            : 4;
  const cards = [
    ...commanders,
    ...comparisons,
    ...body.map(resolve).filter((c): c is ThemeCard => !!c && order(c) < 2),
    ...[...priority].map((n) => names.get(n.toLowerCase())),
    ...body
      .map(resolve)
      .filter((c): c is ThemeCard => !!c)
      .sort((a, b) => order(a) - order(b)),
  ];
  for (const c of cards) {
    if (!c || rules[c.name]) continue;
    if (c.cost || Number.isFinite(c.mv)) mana[c.name] = c.cost || c.mv;
    if (used + c.text.length > 13500) continue;
    const t = c.text.trim();
    if (t) {
      used += t.length + c.name.length;
      rules[c.name] = t;
    }
  }
  const available = new Set([...deckCommandersV1(deck), ...body].map((c) => c.name));
  const replay =
    explaining &&
    [...observed, ...expertLines].find(
      (r) => summary.includes(r.title) && r.names.every((n) => available.has(n)),
    );
  const theme = readTheme(question);
  const plan = theme ? planThemeChange(deck, pool, theme, locks) : undefined;
  const decision =
    plan && "kind" in plan
      ? { ...plan, alternative: plan.alternative ? { ...plan.alternative, picture: undefined } : undefined }
      : undefined;
  if (replay) {
    const shown = replay.names.map((n) => names.get(n.toLowerCase()));
    return {
      replay,
      decision: undefined,
      activatedCosts: activatedCosts(shown),
      castingTiming: castingTiming(shown),
      rules: Object.fromEntries(replay.names.map((n) => [n, names.get(n.toLowerCase())?.text])),
    };
  }
  return {
    ...evidence,
    entryScenarios: entryEvents([...commanders,...body.map(resolve)].filter((c): c is ThemeCard=>!!c)),
    replay: undefined,
    library,
    mana,
    kickerPayments:kickerPayments(cards),
    activatedCosts: activatedCosts(cards),
    castingTiming: castingTiming(cards),
    printedPowerToughness: Object.fromEntries(
      cards.flatMap((c) => (c?.power != null ? [[c.name, [c.power, c.toughness ?? null]]] : [])),
    ),
    commanderTypes: commanders.map((c) => [c?.name, c?.types]),
    printedCreatureCountsInLibrary: Object.fromEntries(counts),
    rules,
    decision,
  };
}
