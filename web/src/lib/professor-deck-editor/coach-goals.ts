import { jobs, type Goal, type Piece, type Target } from "./workshop";
import type { Lane } from "./experiments";
import { lanes } from "./matchup";
import { normalizeCardName as id } from "../collection/owned-index";

export type Rules = {
  goal: Goal;
  cap: number | null;
  owned: boolean;
  target: Target;
  locks: string[];
  reject: string[];
  lane: Lane | null;
  turn: number;
  protect: string[];
};
export type Ref = { out: string; add: string };
export type SessionPlan = {
  rules: Rules;
  refs: Ref[];
  previous?: Ref[];
  history?: Ref[];
  focus?: number;
  topic?: "holdings" | "supply" | "oracle" | "explain";
  revision: number;
};
export type Step =
  | "search"
  | "explain"
  | "compare"
  | "pick"
  | "cart"
  | "recall"
  | "forget"
  | "save"
  | "clear"
  | "adjust"
  | "hands"
  | "prior"
  | "decide"
  | "supply"
  | "oracle";
export type Order = {
  step: Step;
  rules: Rules;
  index: number;
  error?: string;
  save?: boolean;
  cheaper?: boolean;
  cycle?: string[];
  first?: boolean;
  holdings?: boolean;
};
export const emptyRules = (target: Target = 3): Rules => ({
  goal: "Balance",
  cap: null,
  owned: false,
  target,
  locks: [],
  reject: [],
  lane: null,
  turn: 4,
  protect: [],
});
const goodNames = (x: unknown): x is string[] =>
  Array.isArray(x) &&
  x.length <= 150 &&
  x.every((n) => typeof n === "string" && n.trim().length > 0 && n.length <= 250 && !/[\r\n]/.test(n));
export function readRules(raw: unknown): Rules | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Rules;
  if (
    ![...jobs, "Balance", "Bracket", "Connections"].includes(r.goal) ||
    typeof r.owned !== "boolean" ||
    ![1, 2, 3, 4, 5].includes(r.target) ||
    !(r.lane === null || lanes.includes(r.lane)) ||
    ![3, 4, 5, 6].includes(r.turn) ||
    !(r.cap === null || (Number.isSafeInteger(r.cap) && r.cap >= 0 && r.cap <= 999900)) ||
    !goodNames(r.locks) ||
    !goodNames(r.reject) ||
    !goodNames(r.protect)
  )
    return null;
  return {
    goal: r.goal,
    owned: r.owned,
    target: r.target,
    lane: r.lane,
    turn: r.turn,
    cap: r.cap,
    locks: r.locks,
    reject: r.reject,
    protect: r.protect,
  };
}
export function summary(r: Rules) {
  return [
    r.goal,
    "Bracket " + r.target,
    r.owned ? "Binder only" : r.cap === null ? "Open pool" : "Binder + shop",
    r.cap !== null ? "$" + (r.cap / 100).toFixed(2) + " max" : "",
    r.lane ? "vs " + r.lane : "",
    "Turn " + r.turn,
    r.locks.length ? "Keep " + r.locks.join(", ") : "",
    r.protect.length ? "Protect " + r.protect.join(", ") : "",
    r.reject.length ? "Skip " + r.reject.join(", ") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
const unique = (list: string[]) => [...new Set(list)];
export function pins(r: Rules, cards: Piece[]) {
  return unique([
    ...r.locks,
    ...cards
      .filter((c) =>
        r.protect.some((t) =>
          t === "lands"
            ? c.land || c.flexLand
            : t === "creatures"
              ? /\bCreature\b/i.test(c.typeLine)
              : c.typeLine
                  .split("—")[1]
                  ?.toLowerCase()
                  .split(/[^a-z]+/)
                  .includes(t),
        ),
      )
      .map((c) => c.name),
  ]);
}
function protection(s: string, cards: Piece[], ref?: Ref) {
  const locks: string[] = [],
    protect: string[] = [],
    missing: string[] = [];
  // Match entire card names before splitting on commas and conjunctions.
  const options = cards
    .map((c) => ({ name: c.name, key: id(c.name) }))
    .filter((c) => c.key)
    .sort((a, b) => b.key.length - a.key.length);
  let rest = id(s);
  if (/^(?:it|that|that one|that card|the original|original|the cut)$/.test(id(s)))
    return ref ? { locks: [ref.out], protect, missing } : { locks, protect, missing: ["the previous cut"] };
  while (rest) {
    const c = options.find((c) => rest === c.key || rest.startsWith(c.key + " "));
    if (c) {
      locks.push(c.name);
      rest = rest.slice(c.key.length).trim();
    } else {
      if (/^(?:all|my|the) /.test(rest)) {
        rest = rest.slice(rest.indexOf(" ") + 1);
        continue;
      }
      const word = rest.split(" ")[0],
        type = word.replace(/ies$/, "y").replace(/s$/, "");
      if (word === "lands" || word === "creatures") protect.push(word);
      else if (
        word.length >= 3 &&
        cards.some((c) =>
          c.typeLine
            .split("—")[1]
            ?.toLowerCase()
            .split(/[^a-z]+/)
            .includes(type),
        )
      )
        protect.push(type);
      else if (!["commander", "commanders"].includes(word)) {
        missing.push(rest);
        break;
      }
      rest = rest.slice(word.length).trim();
    }
    rest = rest.replace(/^and /, "");
  }
  return { locks, protect, missing };
}
export function readOrder(raw: string, prior: SessionPlan | null, base: Rules, cards: Piece[]): Order | null {
  const q = raw
    .trim()
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .replace(/^(?:please |can you |could you )/, "");
  if (
    /^(?:which|what|how many|are|is|do i|does|show)\b/.test(q) &&
    /\b(?:worth|market (?:price|value)|priced|costs?)\b/.test(q) &&
    !/\b(?:upgrade|swap|improve|suggest|recommend|budget)\b/.test(q)
  )
    return null;
  const ix = q.match(
    /\b(?:option|trial|choice|swap|pick|number|#)\s*([123abc])\b|\b(first|second|third)(?: one| choice| option| swap)?\b/,
  );
  const index = ix
    ? ["1a", "2b", "3c"].findIndex((s) =>
        s.includes(ix[1] ?? String(["first", "second", "third"].indexOf(ix[2]) + 1)),
      )
    : (prior?.focus ?? 0);
  const ref = prior?.refs[index];
  const rules = { ...base };
  const command = (step: Step): Order => ({ step, rules, index });
  const fail = (error: string): Order => ({ ...command("adjust"), error });
  if (
    /^(?:reset|clear|forget|remove) (?:all |my |the |this |saved )*(?:preferences|plan|constraints|memory|instructions|rules|everything)(?: for (?:this|my) deck)?$/.test(
      q,
    )
  )
    return command("forget");
  if (
    /^(?:what (?:was|is) my (?:budget|limit|goal|target|bracket)|(?:what|which)(?: cards)? did i ask you to (?:protect|keep|lock)|which cards (?:are protected|did i (?:protect|lock))|what (?:are|were) (?:my|the) (?:limits|rules|preferences|constraints|goals|instructions)|what (?:do you remember|did i ask you to remember)(?: about (?:this deck|me))?|show (?:my |saved )*(?:preferences|memory|constraints|plan))$/.test(
      q,
    )
  )
    return command("recall");
  if (
    /^(?:save|remember) (?:it|that|this|these|my|the|these settings)(?: (?:plan|settings|preferences|limits|instructions|rules|for this deck))*$/.test(
      q,
    )
  )
    return command("save");
  const unlock = q.match(/^(?:unpin|unlock|forget|stop protecting) (.+)$/);
  if (unlock) {
    const release = protection(unlock[1], cards, ref);
    if (release.missing.length) return fail("Which card should I release? Use its full name.");
    rules.locks = rules.locks.filter((n) => !release.locks.includes(n));
    rules.protect = rules.protect.filter((t) => !release.protect.includes(t));
    return command("adjust");
  }
  if (/^(?:clear|remove|forget|reset) (?:my |the )?(?:budget|cap|spending limit)$/.test(q)) {
    rules.cap = null;
    return command("adjust");
  }
  if (/^(?:clear|remove|forget|reset) (?:my |the )?(?:pins|locks|protections)$/.test(q)) {
    rules.locks = [];
    rules.protect = [];
    return command("adjust");
  }
  if (prior) {
    if (
      ix &&
      prior.topic &&
      /^(?:and|what about|how about|same (?:thing|question) (?:for|on)|now|also)(?: for)? (?:the )?(?:(?:option|trial|choice|number) [abc123]|(?:first|second|third)(?: option| one| choice)?)(?: instead| too)?$/.test(
        q,
      )
    ) {
      return prior.topic === "holdings" ? { ...command("supply"), holdings: true } : command(prior.topic);
    }
    const pointsToChoice =
      ix || /\b(?:it|that one|this one|that card|this card|that pick|your pick|that upgrade)\b/.test(q);
    if (
      pointsToChoice &&
      !/\b(?:buy|add to|purchase|remove|cut|explain|why|compare|instead|under|budget)\b/.test(q)
    ) {
      if (
        /^(?:do i (?:already )?(?:have|own)|is .+ (?:in stock|in my binder|available)|how much (?:is|does|would)|price |which printings|what printings|show (?:me )?(?:the )?(?:printings|versions|editions))/.test(
          q,
        ) &&
        !/\b(?:mana|damage|life)\b/.test(q)
      )
        return { ...command("supply"), holdings: /^do i\b|in my binder/.test(q) };
      if (/^(?:what does .+ do|(?:show|read) (?:me )?(?:the )?oracle text (?:of|for) .+)$/.test(q))
        return command("oracle");
    }
    if (
      /\b(kept|keepable|mulligan|would you keep)\b/.test(q) &&
      /\b(hands?|which|better|more|most)\b/.test(q)
    )
      return command("hands");
    if (
      /compare (?:that|it|this|them) (?:with|to) (?:the )?(?:first|previous|last)/.test(q) &&
      (prior.previous?.length || prior.history?.length)
    )
      return { ...command("prior"), index: prior.focus ?? 0, first: q.includes("first") };
    if (
      /^(?:why|explain|how does|what (?:do i|would i|will i|am i|are the)|what's the|what is the|what about|show (?:me )?(?:the )?(?:proof|evidence|math|tradeoff))\b/.test(
        q,
      ) &&
      !/\$|cheaper|under |budget/.test(q) &&
      (/\b(?:that|this|it|tradeoffs?|lose|gain|give up|swap|proof|evidence|math|downside|replay)\b/.test(q) ||
        q === "why" ||
        ix)
    )
      return command("explain");
    if (
      /^(?:compare (?:them|those|both|the options|the results|that with the first one)|which (?:one |option )?(?:would you (?:pick|choose)|is (?:best|better)))$/.test(
        q,
      )
    )
      return command(q.startsWith("which") ? "decide" : "compare");
    if (
      /^(?:preview|show|select|try|use|pick|choose|go with|take|apply|swap in)?\s*(?:the )?(?:(?:option|trial|choice|swap|number) [abc123]|(?:first|second|third)(?: option| one| choice)?|that one|that swap|it)$/.test(
        q,
      )
    )
      return command("pick");
    if (
      /^(?:buy|put|add|purchase) (?:the )?(?:it|that|that one|that card|(?:option|trial|choice) [abc123]|(?:first|second|third)(?: one)?)(?: (?:in|to) (?:my |the )?cart)?$/.test(
        q,
      )
    )
      return command("cart");
  }
  if (
    /^(?:clone|duplicate|sell|price|buy|purchase|move|delete|how (?:many|much)|show (?:me )?my|check (?:my|the)|score|grade)\b/.test(
      q,
    ) ||
    /\b(?:cart|add to (?:my )?(?:binder|collection)|swap all|replace all|instead of|with a new commander)\b/.test(
      q,
    )
  )
    return null;
  const remember = /\b(?:remember|save (?:this|my|these))\b/.test(q);
  const next =
    /\b(?:another|different|next|one more|something else|something cheaper|cheaper|don't suggest|do not suggest|skip (?:it|that)|reject)\b/.test(
      q,
    );
  const owned =
    /\b(?:binder only|owned only|only owned|collection only|only (?:use |suggest )?(?:cards? )?(?:that )?i (?:already )?(?:have|own)|from (?:my|the) (?:binder|collection)|(?:using|use|with|in) (?:only )?(?:my |the )?(?:binder|collection)|no purchases|without buying|no buying)\b/.test(
      q,
    );
  const open =
    /\b(?:allow (?:the )?(?:store|shop|shopping|purchases|buying)|include (?:the )?(?:store|shop)|(?:not|no longer) (?:binder|owned) only|buying is (?:fine|ok)|can buy|open (?:the )?pool)\b/.test(
      q,
    );
  const uncap =
    /\b(?:no (?:price |spending )?(?:limit|cap|budget)|remove (?:the |my )?(?:cap|budget|limit)|ignore (?:the |my )?budget|unlimited budget)\b/.test(
      q,
    );
  const price = q.match(
    /(?:\b(under|below|less than|up to|at most|no more than|max(?:imum)?(?: of)?|limit(?: of)?|budget(?: is| of| to)?|within|spend|for(?=\s*\$)|to(?=\s*\$)|cap(?: of| at)?)\s*(?:a budget of )?\$?|\\?\$)(\d+(?:\.\d{1,2})?)(?![\d.])/,
  );
  const bracket = q.match(/\b(?:bracket\s*|b)([1-5])\b/);
  const turn = q.match(/\bturn\s*([3-6])\b/);
  const goalText = cards.reduce(
    (text, c) =>
      c.name.includes(" ") ? text.replaceAll(c.name.toLowerCase().replaceAll("’", "\'"), " ") : text,
    q,
  );
  const goal: Goal | undefined = /\b(ramp|acceleration|accelerate|faster mana|mana rocks?)\b/.test(goalText)
    ? "Ramp"
    : /\b(draw|drawing|refill|card advantage)\b/.test(goalText)
      ? "Draw"
      : /\b(removal|interaction|answers?|disruption)\b/.test(goalText)
        ? "Answers"
        : /\b(protection|protect my board|survive wipes)\b/.test(goalText)
          ? "Protection"
          : /\b(recursion|recovery|rebuild after)\b/.test(goalText)
            ? "Recovery"
            : /\b(synergy|synergies|connections)\b/.test(goalText)
              ? "Connections"
              : /\b(balance|balanced|overall)\b/.test(goalText)
                ? "Balance"
                : undefined;
  const lane: Lane | undefined =
    /\b(against|vs|versus|losing to|face|heavy|beat|fight|stop|prepare for|my pod|lots of|survive)\b/.test(q)
      ? /\b(combo|combos|storm)\b/.test(q)
        ? "Combo"
        : /\b(wipes?|sweepers?|wraths?)\b/.test(q)
          ? "Sweepers"
          : /\b(graveyard|reanimat\w*)\b/.test(q)
            ? "Graveyard"
            : /\b(flyers|fliers|flying|air force)\b/.test(q)
              ? "Air force"
              : /\b(aggro|swarm|tokens)\b/.test(q)
                ? "Swarm"
                : undefined
      : undefined;
  const experiment = /^(?:compare|open|show|run|start) (?:deck )?experiments?\b/.test(q);
  const seek =
    experiment ||
    /\b(?:upgrade|upgrades|improve|stronger|swaps?|alternatives?|suggest|recommend|tune|tuning|more (?:ramp|draw|removal|protection|interaction)|help me (?:beat|survive)|losing to)\b/.test(
      q,
    );
  const lock =
    /\b(?:keep(?:ing)?|save|don't cut|do not cut|never cut|protect|lock|don't remove|do not remove|preserve)\s+/.test(
      q,
    );
  const follow =
    !!prior &&
    (next ||
      !!lane ||
      !!turn ||
      /^(?:now |instead |how about |what about |make it |and |switch to |use |same (?:limits|rules|constraints|budget)|do (?:it|that) again|try again|run (?:that|it) again)/.test(
        q,
      ) ||
      !!price ||
      open ||
      uncap ||
      owned);
  const wants =
    seek ||
    remember ||
    follow ||
    /^(?:keep |never cut |don't cut |lock |protect |binder only|owned only|use only|my budget|budget |set (?:my |the )?(?:budget|limit)|against |show (?:me )?(?:three|3) |try again)/.test(
      q,
    );
  if (/^(?:show|open|run) (?:me )?(?:the )?(?:deck )?experiments?$/.test(q) && prior)
    return command("search");
  if (
    /\b(?:explain|oracle|ruling|printings?|artwork|different versions|editions?)\b/.test(q) &&
    !price &&
    !lock
  )
    return null;
  if (/^(?:compare|open|show|run|start) (?:deck )?experiments?$/.test(q)) return command("search");
  if (
    !wants ||
    (/^swap .+ (?:for|with) /.test(q) && !next && !price && !owned) ||
    /\b(?:how does|how do|what does|what is|explain the rules)\b/.test(q)
  )
    return null;
  if (/^(?:suggest|show|give)(?: me)? (?:a |an )?(?:upgrade|swap|suggestion)$/.test(q))
    return command("search");
  if (
    !prior &&
    !lock &&
    !remember &&
    !price &&
    !owned &&
    !open &&
    !uncap &&
    !lane &&
    !bracket &&
    !goal &&
    !q.includes("$")
  )
    return null;
  if (
    /\$\s*\d+[.,]\d{3}|(?:\$\d+(?:\.\d+)?).*\$|\b(?:each|per card|per swap|euros|gbp)\b/.test(q) ||
    (q.includes("$") && !price)
  )
    return fail("Give me one USD limit for a single swap, such as “up to $10”.");
  if (/\b(?:under|below|for|to) \d+ (?:lands|creatures|cards|mana|dragons|turns)\b/.test(q)) return null;
  if (price) {
    const cap = Math.round(+price[2] * 100) - Number(["under", "below", "less than"].includes(price[1]));
    if (cap < 0 || cap > 999900) return fail("That spending limit is outside $0–$9,999.");
    rules.cap = cap;
  }
  if (uncap) rules.cap = null;
  if (open) rules.owned = false;
  else if (owned) rules.owned = true;
  if (bracket) rules.target = +bracket[1] as Target;
  if (turn) rules.turn = +turn[1];
  if (lane) rules.lane = lane;
  if (goal) rules.goal = goal;
  if (lock) {
    // Temporarily mask titles so names like "Go for the Throat" and "All Is Dust"
    // cannot be parsed as prepositions or quantifiers inside a protection clause.
    const titles = cards
      .map((c) => c.name.toLowerCase().replaceAll("’", "'"))
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    let masked = q;
    for (const [i, t] of titles.entries()) {
      if (!masked.includes(t)) continue;
      masked = masked.replace(
        new RegExp("(?<![a-z0-9])" + t.replace(/[.*+?^${}()|[\]\\]/g, (c) => "\\" + c) + "(?![a-z0-9])", "g"),
        "zztitle" + i + "zz",
      );
    }
    const trimmed = masked
      .replace(/\b(?:remember|save) (?:this|my|these) (?:settings|preferences|rules|plan|limits)\b/g, "")
      .replace(
        /\b(?:keep|preserve|stay (?:at|in)) (?:it |this |my |the |at |in )*(?:bracket|b)\s*[1-5]\b/g,
        "",
      );
    for (const m of trimmed.matchAll(
      /\b(?:keep(?:ing)?|don't cut|do not cut|never cut|protect|lock|don't remove|do not remove|preserve) (.+?)(?=(?:[,;.] | and | but | )(?:(?:and |but )?(?:under |at most |against |below |for |from my |in my |using |with |only |use |no |never |do not |don't |suggest |keep |find |compare |show |improve |add |remember |without |stay |bracket |turn |try |skip |i |now |give |binder only|owned only))|[.;]|$)/g,
    )) {
      const part = m[1].replace(/[,;]$/, "").replace(/^(?:the )?(?:first|second|third) cut$/, "that card");
      if (
        /^(?:my board|this deck|the same budget|my budget|the same bracket|the bracket|my commander|my creatures safe)$/.test(
          part,
        )
      )
        continue;
      if (/^(?:those|these)(?: two| three| cards)?$/.test(part) && rules.locks.length > base.locks.length)
        continue;
      const expanded = part.replace(/zztitle(\d+)zz/g, (v, n) => titles[+n] ?? v);
      const result = protection(
        expanded,
        cards,
        /^(?:the )?first cut$/.test(m[1]) ? (prior?.history?.[0] ?? ref) : ref,
      );
      if (result.missing.length)
        return fail(
          "I couldn't identify “" +
            result.missing[0] +
            "” in this deck. Use the full card name. I left the previous plan in place.",
        );
      rules.locks = unique([...rules.locks, ...result.locks]);
      rules.protect = unique([...rules.protect, ...result.protect]);
    }
  }
  let cycle: string[] | undefined;
  if (next && prior?.refs.length && !lock) {
    if (!ref) return fail("There isn’t a choice with that number. Choose one of the displayed options.");
    const skipped = ix || /skip|reject|don't suggest|do not suggest/.test(q) ? [ref] : prior.refs;
    if (/skip|reject|don't suggest|do not suggest/.test(q))
      rules.reject = unique([...rules.reject, ...skipped.map((r) => r.add)]).slice(-100);
    else cycle = unique([...(prior.history ?? []), ...skipped].map((r) => r.add));
  }
  const onlyPrefs = !seek && !follow && !next && (lock || remember || owned || !!price);
  return {
    ...command(onlyPrefs ? "adjust" : "search"),
    save: remember,
    cycle,
    cheaper: /\bcheaper\b/.test(q),
  };
}
