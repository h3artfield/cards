import {parseBrief, type Brief} from "./fit-brief";
import type {Goal,Target} from "./workshop";
import type { ShoppingDraft } from "./conversation-memory";
import { eventQuery, eventReference } from "./shop-events";
import { mergeResultQuantities } from "./result-memory";
import type { EditableDeckV1 } from "./types-v1";
import { deckCommandersV1, deckColorIdentityV1 } from "./types-v1";
import type { ThemeCard } from "./retheme";
import { planCart, type BridgeRow } from "./deck-bridge";

export const destinations = [
  "Deck",
  "Report",
  "Matchups",
  "Table fit",
  "Card map",
  "Tune",
  "Draw odds",
  "Updates",
  "TopDeck",
  "Experiments",
] as const;
const labels = {
  undo:"Undo last deck edit",
  redo:"Redo deck edit",
  leader:"Change commander",
  plan: "Update tuning plan",
  theme: "Save Fit Check",
  grade: "Recalculate",
  reference: "Show cards",
  printing: "Use deck printing",
  purchases: "Recent counter purchases",
  binderStats: "Binder analysis",
  credit: "Check store credit",
  hold: "Review pickup cart",
  resultInspect: "Check exact printings",
  resultEstimate: "Calculate exact subtotal",
  resultCart: "Review exact printings",
  resultHold: "Review pickup printings",
  resultBuild: "Build around results",
  artwork: "Find illustrated cards",
  search: "Find cards",
  stockPick: "Find a store alternative",
  inspect: "Check binder and stock",
  cart: "Review cart",
  events: "Check shop events",
  recallShopping: "Review saved shopping plan",
  shelfCart: "Missing cards across my decks",
  binder: "Review collection additions",
  removeBinder: "Review collection removals",
  clone: "Clone deck",
  select: "Select cards",
  bench: "Move to bench",
  cut: "Review cuts",
  swap: "Compare swap",
  add: "Preview addition",
  create: "Create blank deck",
  build: "Set up Professor build",
  view: "Open",
  retheme: "Preview redesign",
  firstBuy: "Prioritize purchases",
  lookup: "Check sources",
  practice: "Deal seven",
  compare: "Compare upgrades",
  odds: "Calculate odds",
  sell: "Review sale",
  protect: "Protect cards",
};
export type Tool = {
  leader?:{id:string;ci:string[];inDeck:boolean};
  goal?:Goal;
  target?:Target;
  brief?:Brief;
  catalogSearch?:import("./scryfall-syntax").CardSearch;
  type: keyof typeof labels;
  cards: string[];
  scope?: "deck" | "selection" | "named";
  missing?: boolean;
  samePrinting?: boolean;
  numbersOnly?: boolean;
  quantity?: number;
  resultQuantities?: number[];
  savedSlots?: (number|null)[];
  name?: string;
  maxSubtotal?: number;
  page?: (typeof destinations)[number];
  from?: string;
  to?: string;
};
const fields = {
  type: { type: "string", enum: [...Object.keys(labels),"scryfall"], description: "hold = preview a pickup reservation (checks ownership, stock, price automatically). cart = preview a purchase. Neither commits. inspect alone only answers questions, it CANNOT prepare a cart or reservation." },
  cards: {
    type: "array",
    items: { type: "string" },
    description:
      "For resultCart/resultHold/resultEstimate/resultBuild only, use one-based position strings like [\"2\"] instead of names. Otherwise exact full names. For swap use [outgoing, incoming]. For create/build include the requested commander here. For clone or deck scope use [].",
  },
  scope: { type: ["string", "null"], enum: ["deck", "selection", "named", null] },
  missing: { type: "boolean", description: "For hold or cart, true automatically subtracts owned copies before quoting. No prior inspect or separate turn needed." },
  samePrinting: { type:"boolean", description:"Require identical printing and finish per title across all copies. Retain the constraint on corrections unless released." },
  quantity: { type: ["integer", "null"] },
  maxSubtotal: {
    type: ["number", "null"],
    description: "Inclusive dollars. Under is strict, no more than is inclusive.",
  },
  name: { type: ["string", "null"], description: "For scryfall use a full Scryfall expression. For artwork, a single singular visual tag (lowercase, hyphenate spaces). Otherwise deck title or full search phrase." },
  page: { type: ["string", "null"], enum: [...destinations, null] },
  from: { type: ["string", "null"] },
  to: { type: ["string", "null"] },
};
export const assistantSchema = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "tools"],
  properties: {
    reply: { type: "string" },
    tools: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: fields,
        required: Object.keys(fields),
      },
    },
  },
};
export const memoryInstructions = "costRanks are relative prices at the displayed positions (1 cheapest, equal ranks tied). When asked to drop the cheaper or more expensive item, compare only the specified subset by rank and OMIT the dropped position from the new quantities. Never guess when the ranks are missing or tied. When recentResults is present it is the latest ordered result set, even across turns. Its titles start at position 1. For follow-ups acting on these results, these rules override ordinary search, artwork, cart, hold or build tools. To check ownership of particular shown or bookmarked printings, editions or finishes use resultInspect with one cards array of the matching positions. The app verifies each exact printing privately. Never put edition, finish, collector number or other annotations inside a card name. Use inspect for any printing by name. Use resultEstimate to calculate affordability, price totals and remaining budget for the listed printings without creating a cart. Use it even when the user references them by name, and for hypothetical bundles. A bundle for a group has ONE total, never that total of each card unless each person gets a set. Use one resultEstimate, resultCart or resultHold with cards in order and quantities as a parallel array of integers. For a fixed total fill the remaining slots with the named filler: set totalCopies to the total slots, quantities to the explicit counts and a single string 'rest' for the filler. Do not calculate this remainder in prose. Omit scalar quantity when using quantities. Distinguish one of each selected card from one of each per person. Include the player's total budget as maxSubtotal. Never invent prices, stock or totals. The app shows the breakdown and difference. Use resultCart to preview purchasing exact printings, resultHold for pickup, resultBuild to generate a new Commander deck built around the matched cards. Use cards as one-based position strings, e.g. [\"2\"] for the second or [\"1\",\"3\"] for first and third. For resultBuild only, use [\"all\"] for any general request to build around a subject, a theme, or the whole search. This is the default even when only part of the gallery has loaded. Use [\"shown\"] ONLY when the player explicitly restricts it to what is visible, displayed or shown. Name the scope in the reply. Use name only for a specifically requested commander. Do not rerun a search for a follow-up on the same subject. Preserve the original ordering even if an action just happened. Do not assume a creature tribe from the artwork. No guessed positions, ask when ambiguous. If there is no result context do not invent an earlier list. Never repeat a previous action. If the player explicitly asks you to remember a result, add the root JSON field remembered with the corresponding one-based numbers, such as [2]. Use [] only to forget, otherwise omit this field. recentResults.remembered holds the exact positions deliberately bookmarked by the player. Recall those across intervening questions. Distinguish recalling a title from executing an action. For any result tool always use the cards array, not a positions property or the previous action object. Actions are previews awaiting review. recentResults.last is the previous proposal, not proof of completion. Unequal counts on the same result list use a single quantities array in cards order, including estimates. Include all retained items and remove only explicitly dropped positions. last.quantities matches last.positions in order. For a question about remaining cards after a correction, use only last.positions and the corresponding titles in last.titles. Never count positions dropped from the proposal. Keep the same quantities, positions and spending limits for corrections unless the player replaces them. 'Instead' replaces the proposal. 'Last shown' means index shown, not count. Use the shown range 1..shown for selecting results and reporting available positions, never count. Only an explicit whole-set build can include more than shown. A new visual subject clears all previous positions. For recall requests read the ordered titles and answer with no tools. Never start a search, cart, hold or build to answer a name question. If a position is outside 1..shown, ask for a valid position without proposing actions." ;
export const agentInstructions = [
  'To filter a binder by illustrator or sort it by artist use search. Include artist:"exact artist name" or sort:artist in tool.name and preserve all other constraints in root filters. Never put the artist in filters.name, type or text. For a binder artist credit lookup use search with filters.name set to the card name.',
  "Use events for store calendar, registration, match, tournament, and ordinal event follow-ups. These are read-only. Set cards:[]; from=topdeck when explicitly seeking TopDeck.gg (even for Commander), commander for other Commander events, magic or all otherwise. Field to is upcoming, today, tomorrow, weekend (this weekend), next weekend (the following one), weekday (saturday for one, saturdays recurring), or YYYY-MM-DD. Field quantity is an explicit Commander bracket 1–5. Use name ONLY for a chosen event number, e.g. string 2 for the second event, never a card or venue. Keep the last Event search filters unless changed. Never guess dates, seats, eligibility or registration. TopDeck.gg requires the player to submit there. Use view TopDeck only to open deck export.",
  "Use recallShopping as the ONLY tool with cards:[] for read-only questions about the last shopping preview's budget, quantity, contents, matching or sharing preferences when shoppingDraft exists. No order tools for a recap. The app will display exact terms. Use normal tools when asked to change a plan.",
  "shoppingDraft is a private summary of the last shopping preview. Its ceilingCents is an inclusive total in CENTS. maxSubtotal is in DOLLARS. No preview proves a transaction happened. Preserve every remaining card, count, constraint and ceiling when correcting a preview, even across page changes and interruptions. Re-issue the full corrected group. In all-decks revisions always set from=separate when separate copies are required. Omission means shared copies. A new independent request supersedes the preview. Never replay a forgotten preview, treat it as authorization or emit tools to answer a recall question.",
  "Use shelfCart for an in-stock missing-card cart across ALL, EVERY or ANY of the player's saved decks, even if the active page is a deck, no deck list is in chat, or the player mistypes my. The app retrieves their saved lists, binder and shop privately. Use a single shelfCart tool with cards:[], missing:true, no scope, maxSubtotal as the optional total dollars. Set from to separate for copies per deck, simultaneous sleeving, loaning decks, or different people playing them. Moving cards between lists means shared. Retain the prior choice on price-only corrections. Shared copies are the default. It is an editable preview. Never ask for deck names for this request or generate individual cards. Use ordinary cart for a single deck. Do not use shelfCart for a subset of decks, specific cards, exclusions or a read-only question.",
  "For inspect, cart or hold, set samePrinting true when copies must be identical or match the same printing, including follow-up requests. Keep quantity and maxSubtotal. Never promise the shop has a matching group. The app verifies this using current listings.",
  "You can look up physical printings by illustration with the artwork tool from every screen. If someone asks for cards with a subject ON them, pictured, depicted, in the background or in the art, infer a visual search even with typos and even while editing a deck. For a new simple visual search use artwork. For a named card, multiple subjects, or compound constraints use scryfall with art: filters. For follow-up actions on results, use the result tools. Set name to the singular English visual subject (e.g. cats → cat, snowy mountains → mountain), from to shop, binder, deck or catalog if specified, otherwise null, cards to [] and filters to null. The app checks exact prints and presents thumbnail results, including shop and owned copies. Do not claim no matches, discuss limitations or make up a list. Give a brief introduction only. Requests explicitly about creature types, tribal synergy or rules use normal card tools instead.",
  'For hypothetical trades, including "how many left", use separate named inspect tools with quantity and from "binder" for outgoing copies or to "binder" for incoming copies. No binder edits. For an actual trade request offer both removeBinder and binder for separate confirmations. Never say it was recorded. For recent in-store purchase history use purchases, optionally with exact card names. For store credit use credit. For binder statistics, duplicates, value or closest deck use binderStats with name equal to one of "Show duplicates","Closest deck","Value of selected cards","Most valuable cards","Show commanders","Show binder summary". For a pickup reservation or holding cards use hold instead of cart, same card parameters. Never say payment or pickup has occurred. Amounts and hold policy come from store tools. For a binder or store search use search with name set to a self-contained card search query preserving all user filters. For rules, hypothetical comparisons, strategy and brainstorming answer directly, including for cards outside this list. If specific facts are unknown, explain the uncertainty.',

  'Return JSON {"reply":"brief answer for the player","tools":[]}. Answer questions directly. Use tools for confirmed intent or necessary lookups. You can offer up to four tools in order. Nothing is executed yet. Do not claim a tool succeeded. No checkout, payment, sending messages or destructive actions. Changes require review. Use the previous conversation to resolve references, but never repeat old actions unasked.',
  'Each tool is an object with type and optional parameters. For a deck subset specify scope "named" plus cards containing exact full names, or scope "selection" for the current selection. For the entire deck including commanders specify scope "deck" and no names. Never broaden a subset. If ambiguous, ask a short question. Infer subsets by reading the actual list. Use null for irrelevant parameters, false for missing when irrelevant, [] for unused cards. Do not use quantity unless explicitly requested. Never invent an amount, price, ownership, stock or quote. The app computes these privately.',
  "For any request to prepare or review a pickup reservation, include hold in this turn even if the player wants to check their binder first. hold with scope deck and missing true compares the entire list to the binder and prepares a review. Do not stop at inspect or ask for results. Only use inspect alone if no action preview was requested.",
  "For ordinary named cards (excluding result tools), group equal quantities in a single tool. When named card quantities differ, emit distinct tools in the same response, all with the same overall spending limit. If the user wants one copy explicitly, quantity is 1. Use missing:true ONLY for explicit shortfall requests. An extra copy for a second deck, gift, trade or prize is additive, even when the player owns another copy. For additive requests use missing:false and the number of additional copies. Do not run credit for a question about what a purchase will cost unless the user asks about credit. One named inspect checks both the binder and all available shop versions. Never repeat the same inspection. Never merge explicit additive quantities with missing-only items in one tool. If the request contains both, emit two separate tools of the same type, preserving the same overall limit. A named target quantity means bring the total up to that many by subtracting owned copies. For deck and selection scopes omit quantity. Do not turn an ownership check into a purchase or binder update. A request to buy later, a hypothetical, or a request for advice is not a transaction. If the user asks to check out or pay explain that the final step is theirs.",
  "inspect checks ownership, stock, printings and cost. cart prepares a purchase. binder adds to collection. removeBinder removes owned copies. select highlights. bench and cut move out of the deck. protect prevents cuts. Use missing:true for shortfalls, including completing a deck. Only set quantity for a specified number of copies per named card. maxSubtotal is dollars, subtract one cent for a strict under limit. Use firstBuy to prioritize a purchase.",
  "swap takes cards:[out,in]. add takes cards:[in] for an open slot. retheme takes from and to creature types. compare runs upgrade experiments. clone copies this list with optional name. create starts a blank deck, build starts the full Professor setup. Both can take cards:[commander] and optional name. Do not confuse cloning, starting a different deck or adding cards to this one.",
  "Use view with page one of " +
    destinations.join(", ") +
    " (Table fit is bracket). lookup checks authoritative card text, rules and pricing for the user question. practice deals a hand. odds calculates draw odds. sell opens the sale workflow. If no tool applies, answer in your own words. No automatic navigation for strategic questions. For tool turns briefly explain the plan and let the app report the results. For advice use up to 130 words, a concrete play and relevant caveats. No markdown or links.",
].join(" ");

const norm = (name: string) => name.trim().replaceAll("’", "'").toLowerCase();
function valid(s: unknown): s is string {
  return typeof s === "string" && !!s.trim() && s.length <= 160 && !/[\r\n<>]/.test(s);
}
// A literal monetary ceiling constrains a tool even if its generated
// arguments omit it. Other numbers (turns, copy counts, prices) are not caps.
function normalizeMoney(text:string){
  text=text.replace(/\b(\d+(?:\.\d{1,2})?)\s*(?:bucks?|dollars?|usd)\b/gi,(_,n)=>"$"+n);
  const dollars:Record<string,number>={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,twenty:20,fifty:50,hundred:100};
  text=text.replace(/\b(?:i have|i['’]ve got|i can spend|within|budget is) a (five|ten|twenty|fifty|hundred)\b(?![- ](?:card|day|person|mana|player|turn)\b)/gi,(_,n)=>"budget $"+dollars[n.toLowerCase()]);
  text=text.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twenty|fifty|hundred)\s+(?:bucks?|dollars?|usd)\b/gi,(_,n)=>"$"+dollars[n.toLowerCase()]);
  text=text.replace(/\b(can spend|budget(?: is)?|limit(?: is)?)\s+(\d+(?:\.\d{1,2})?)\s+(?:total|dollars?\b|overall)/gi,(_,s,n)=>s+" $"+n);
  return text;
}
export function spendingCeiling(text: string, plan: number | null = null) {
  text=normalizeMoney(text);
  const limits = [...text.matchAll(/\b(under|below|less than|up to|at most|no more than|(?:do not|don't|don't want to|never) spend more than|max(?:imum)?(?: of)?|budget(?: is| of)?|limit(?: of| at| to| is)?|cap(?: of| at| to| is)?|capped at|allow|within|offer(?: is)?(?: now)?(?: the full)?|go to|can spend)\s*:?\s*\$\s*(\d+(?:,\d{3})*)(?:\.(\d{1,2}))?(?!\d|\.\d)/gi)];
  let cap = plan;
  for (const [,bound,dollars,fraction] of limits) {
    const cents = Number(dollars.replaceAll(",", "")) * 100 + Number((fraction ?? "").padEnd(2, "0"));
    const strict = /^(under|below|less than)$/i.test(bound);
    cap = Math.min(cap ?? Infinity, Math.max(0, cents - Number(strict)));
  }
  return cap;
}

// Account search has a single structured filter. Collapse accidental duplicate
// searches before the UI applies the patch, keeping the first useful title.
export function singleAccountSearch(steps: Tool[]): Tool[] {
  if(steps.some(t=>t.type==="artwork")) {
    const first=steps.findIndex(t=>t.type==="artwork");
    return steps.filter((t,i)=>i===first || !["search","artwork"].includes(t.type));
  }
  const search = steps.find(t => t.type === "search" && t.name?.trim()) ?? steps.find(t => t.type === "search");
  if (!search) return steps;
  const index = steps.findIndex(t => t.type === "search");
  return steps.flatMap((t,i) => i === index ? [search] : t.type === "search" ? [] : [t]);
}

// A one-time exception is applied to this preview only. Do not let an
// inferred amount lift the saved ceiling on future orders.
export function savedOrderCeiling(notes?:string[]){
  for(const note of [...(notes??[])].reverse()){
    if(!/\b(?:order|purchase|shopping|cart|spending|buying|per-order)\b/i.test(note))continue;
    const amount=spendingCeiling(note.replace(/\b(budget|limit|cap) for [^$\n]{1,50}? is (?=\$)/gi,"$1 is "));
    if(amount!=null)return amount;
  }
  return null;
}
// Preserve the exact inclusive penny ceiling through follow-up revisions.
// A change in copies or fulfillment is not permission to lift a limit.
function revisedLimit(latest:string,previous?:number){
  if(previous==null||/\b(?:new|different|unrelated|fresh) (?:cart|order|request|plan)\b|\bstart (?:over|fresh)\b/i.test(latest))return;
  const money=normalizeMoney(latest);
  if(/\b(?:never|do not|don['’]t|cannot|can['’]t|without)\s+(?:raise|lift|increase|loosen|bump|add|expand)\b/i.test(money))return previous;
  if(/\b(?:halve|cut in half)\s+(?:(?:my|the|that|our|current|last|spending|order)\s+)*(?:ceiling|budget|cap|limit)\b/i.test(money)||
     /\b(?:ceiling|budget|cap|limit)\s+(?:in half|by 50\s*%)/i.test(money))return Math.floor(previous/2);
  const adjustment=money.match(/\b(loosen|raise|lift|increase|bump|tighten|lower|decrease|reduce|cut)\s+(?:it|that|this|the (?:budget|cap|ceiling|limit))\s+by\s+\$\s*(\d+(?:\.\d{1,2})?)(?!\d|\.\d)/i);
  const relative=money.match(/\$\s*(\d+(?:\.\d{1,2})?)\s+(less|lower|cheaper|off)\b/i);
  if(adjustment){
    const direction=/^(loosen|raise|lift|increase|bump)$/i.test(adjustment[1])?1:-1;
    return Math.max(0,previous+direction*Math.round(100*Number(adjustment[2])));
  }
  if(relative)return Math.max(0,previous-Math.round(100*Number(relative[1])));
  const amount=spendingCeiling(money.replace(/\b(?:raise|increase|lower|reduce|adjust|change|set)\b[^$\n]{0,40}\bto\s*(?=\$)/i,"limit "));
  if(amount!=null)return amount;
  const change=money.match(/\b(drop|cut|knock|take|shave|lower|reduce|decrease|raise|increase|add)\s+(?:(?:my|the|that|our)\s+)?(?:(?:budget|limit|cap|ceiling)\s+)?(?:by\s+)?\$\s*(\d+(?:\.\d{1,2})?)(?!\d|\.\d)/i);
  if(change&&/\b(?:budget|ceiling|cap|limit)\b/i.test(money)){
    const sign=/^(?:raise|increase|add)$/i.test(change[1])?1:-1;
    return Math.max(0,previous+sign*Math.round(100*Number(change[2])));
  }
  return previous;
}
function requestedOrderLimit(latest:string,regular:number,proposed?:number){
  return /\b(?:saved|normal|regular|usual|standard)\b[^.?!]{0,30}\b(?:limit|budget|cap)\b/i.test(latest)&&Number.isFinite(regular)
    ? regular:Math.min(regular,proposed??Infinity);
}

export function checkTools(
  raw: unknown,
  deck: EditableDeckV1 | null,
  pool: ThemeCard[],
  locks: string[],
  cap: number | null,
  ownedOnly: boolean,
  recent?: {shown:number;titles?:string[];editions?:string[];costRanks?:number[];last?:{type:string;positions:string[];limit?:number;quantity?:number;quantities?:number[]}},
  latest = "",
  saved?:typeof recent,
  orderLimit?:number|null,
  suggestions?:{remove:string;add:string}[],
  conversation?:readonly {role:string;content:string}[],
  shoppingDraft?:ShoppingDraft,
  printingChoices?:import("./coach-fit-evidence").FitChoice[],
): Tool[] {
  if (raw == null || (Array.isArray(raw)&&!raw.length)) return eventReference(latest,conversation);
  if (!Array.isArray(raw) || raw.length > 4) throw Error("Please break that into smaller steps.");
  const active = deck
    ? [...deckCommandersV1(deck), ...deck.cards.filter((c) => c.board === "mainboard")]
    : [];
  const names = new Map(active.map((c) => [norm(c.name), c.name]));
  const catalog = new Map(pool.map((c) => [norm(c.name), c]));
  const allowed = deck ? deckColorIdentityV1(deck) : [];
  const protectedCard = (s: string) =>
    locks.some((l) => norm(l) === norm(s)) ||
    (!!deck && deckCommandersV1(deck).some((c) => norm(c.name) === norm(s)));
  // A batch occasionally arrives as adjacent swap pairs. Split only when
  // each pair has exactly one current card. All ordinary lock and legality
  // checks still apply and the combined proposal requires user review.
  // On corrections the model may collapse distinct quantities into a single
  // tool. Split only the named rows still requested, never add a dropped row.
  const previousRows=shoppingDraft?.scope==="named cards"?shoppingDraft.wants:undefined;
  const continuingOrder=!!previousRows&&/\b(?:keep|same|as before|instead|switch|change|turn|rest|take .{1,35} off|drop|remove|revise|that (?:cart|order|plan)|those|them)\b/i.test(latest)&&
    !/\b(?:start (?:fresh|over)|new order|new cart|fresh cart)\b/i.test(latest);
  // Keep order purpose independent of quantity edits and article changes.
  // Matching titles constrain this carry-over to a revision of the same list.
  const pickupDeclined=/\b(?:not|no|never|don['’]t|instead of|without|cancel|ditch(?:ed)?|skip)\b[^.,;]{0,22}\b(?:pick[- ]?up|holds?|reservations?)\b|\b(?:regular|normal|ordinary|standard)\s+(?:shopping )?cart\b|\b(?:ship it|ship them|switch to delivery)\b/i.test(latest);
  const explicitPurpose=/\b(?:pick[- ]?up|holds?|reservations?|reserve|shipping|delivery|ship|cart instead|into a cart|to a cart)\b/i.test(latest);
  const preserveCounts=continuingOrder&&!/\b(?:one each|one of each|single copies|only one|just one|halve|double|triple|copies each)\b/i.test(latest);
  const preservePrints=continuingOrder&&!/\b(?:matching|identical|different|mix|any printing|same printing)\b/i.test(latest);
  // A relaxed condition may refer to the old requirement by name. A
  // reference to matching copies alone cannot reinstate that requirement.
  const releaseMatching=continuingOrder&&/\b(?:changed? (?:my|our) mind about|forget|drop|remove|no longer (?:need|want|require)|don['’]t (?:need|want|require))\s+(?:the )?(?:same|matching|identical)\b/i.test(latest)||continuingOrder&&!/\b(?:matching|identical|same (?:printings?|copies))\b/i.test(latest)&&
    /\b(?:any|mixed|different) (?:printings?|editions?|versions?) (?:are |is )?(?:okay|ok|fine|allowed|works?)\b/i.test(latest);
  // Models can encode unequal named quantities like positional results. Decode
  // a complete, unambiguous parallel array before reusing earlier counts.
  const expanded=raw.flatMap(t=>{
    if(!["hold","cart","binder","removeBinder","inspect"].includes(t?.type)||t.quantities==null)return [t];
    if(t.quantity!=null||!Array.isArray(t.cards)||!t.cards.length||t.cards.length>110||!t.cards.every(valid)||
       (t.scope!=null&&t.scope!=="named")||!Array.isArray(t.quantities)||t.quantities.length!==t.cards.length||
       !t.quantities.every((n:unknown)=>typeof n==="number"&&Number.isInteger(n)&&n>0&&n<=99))
      throw Error("Please specify one quantity from 1 to 99 for each card.");
    const groups=new Map<number,string[]>();
    t.cards.forEach((name:string,i:number)=>{
      const count=t.quantities[i];
      const group=groups.get(count)??[];
      group.push(name);
      groups.set(count,group);
    });
    return [...groups].map(([quantity,cards])=>({...t,cards,quantity,quantities:undefined}));
  });
  // A revised order may name the same title both in a grouped tool and
  // separately. Never sum overlaps. Resolve an untouched line only when
  // its single-title row independently agrees with the saved plan.
  const overlapSafe=continuingOrder&&/\b(?:keep|leave) (?:the rest|everything else) (?:the )?(?:same|unchanged|as is|alone)\b/i.test(latest);
  const singletons=expanded.filter(t=>["cart","hold"].includes(t?.type)&&
    Array.isArray(t.cards)&&t.cards.length===1&&valid(t.cards[0])&&(!t.scope||t.scope==="named"));
  const reconciled=overlapSafe?expanded.map(t=>{
    if(!["hold","cart"].includes(t?.type)||!Array.isArray(t.cards)||t.cards.length<2||
       !t.cards.every(valid)||(t.scope&&t.scope!=="named"))return t;
    const cards=t.cards.filter((name:string)=>{
      const prior=previousRows?.find(r=>norm(r.title)===norm(name));
      if(!prior||norm(latest).includes(norm(name)))return true;
      const specific=singletons.filter(s=>s.type===t.type&&norm(s.cards[0])===norm(name));
      if(specific.length!==1)return true;
      const row=specific[0];
      return row.quantity!==prior.count||!!row.missing!==prior.missing||
        !!row.samePrinting!==prior.matching||row.maxSubtotal!==t.maxSubtotal;
    });
    return cards.length?{...t,cards}:undefined;
  }).filter(t=>t!==undefined):expanded;
  const steps=reconciled.flatMap(t=>{
    if(continuingOrder&&["hold","cart"].includes(t?.type)&&Array.isArray(t.cards)&&
       t.cards.length>0&&t.cards.length<=4&&t.cards.every(valid)&&(t.scope==null||t.scope==="named")){
      return t.cards.map((name:string)=>{
        const earlier=previousRows?.find(r=>norm(r.title)===norm(name));
        if(!earlier)return {...t,cards:[name]};
        const named=norm(latest).includes(norm(name));
        return {...t,cards:[name],
          type:!pickupDeclined&&!explicitPurpose&&shoppingDraft?.purpose==="pickup"?"hold":t.type,
          quantity:preserveCounts&&t.quantity==null?earlier.count:t.quantity,
          samePrinting:preservePrints?earlier.matching:t.samePrinting,
          missing:!named&&/\b(?:keep|leave) (?:the rest|everything else)\b/i.test(latest)&&
            !/\b(?:missing|deduct|own|binder|shortfall)\b/i.test(latest)?earlier.missing:t.missing,
        };
      });
    }
    if(t?.type!=="swap"||!Array.isArray(t.cards)||t.cards.length<4||t.cards.length>8||
       t.cards.length%2||!t.cards.every(valid))return [t];
    const pairs=[];
    for(let i=0;i<t.cards.length;i+=2){
      const cards=t.cards.slice(i,i+2);
      if(names.has(norm(cards[0]))===names.has(norm(cards[1])))throw Error("Specify each outgoing and incoming card as a pair.");
      pairs.push({...t,cards});
    }
    return pairs;
  });
  if(steps.length>4)throw Error("Please break that into smaller steps.");
  const orderRows=steps.filter(t=>["cart","hold","inspect"].includes(t?.type));
  const explicitMatching=orderRows.some(t=>t.samePrinting===true);
  // Scope a local modifier such as “two matching copies of X, three Y”
  // to that title only, unless the player also asks for a group-wide rule.
  const titles=orderRows.flatMap(row=>Array.isArray(row.cards)?row.cards.filter(valid):[]) as string[];
  const localMatches=titles.filter(name=>{
    const pos=norm(latest).indexOf(norm(name));
    return pos>=0&&/\b(?:identical|matching|same)\s+(?:(?:copies|printings|versions|editions)\s+(?:of\s+)?)?$/i.test(norm(latest).slice(0,pos));
  });
  const limitedMatches=localMatches.length>0&&localMatches.length<titles.length&&
    !/\b(?:each|all|both|every|across|throughout)\b[^.]{0,24}\b(?:identical|matching|same)\b|\b(?:identical|matching|same)\b[^.]{0,25}\b(?:each|all|both|every|across|throughout)\b/i.test(latest);
  const verified = steps.map((x) => {
    if (!x || typeof x.type !== "string" || !Object.hasOwn(labels, x.type))
      throw Error("That action isn’t available here.");
    let type = x.type as Tool["type"];
    if(type==="cart"&&!pickupDeclined&&/\b(?:pick[- ]?up (?:order|cart|reservation)|(?:make|switch|change|turn) (?:this|that|it|the cart) (?:to |into |a )?pick[- ]?up|cart for pick[- ]?up)\b/i.test(latest))type="hold";
    if(type==="hold"&&pickupDeclined&&/\bcart\b/i.test(latest))type="cart";
    const positional=["resultInspect","resultEstimate","resultCart","resultHold","resultBuild"].includes(type);
    // Some sparse model replies put a single inspected title in name.
    // Only normalize read-only named queries, never selections or orders.
    const single=type==="inspect"&&(x.scope==null||x.scope==="named")&&
      (x.cards==null||(Array.isArray(x.cards)&&!x.cards.length))&&valid(x.name);
    const args=single?[x.name]:positional && !x.cards?.length ? (x.positions??x.cards) : x.cards;
    const cards: unknown = positional&&Array.isArray(args) ? args.map((n:unknown)=>{
      if(typeof n==="number"&&Number.isSafeInteger(n))return String(n);
      if(typeof n==="string")return n.trim().replace(/^#(?=\d)/,"");
      return n;
    }) : args??[];
    if (!Array.isArray(cards) || cards.length > 110 || !cards.every(valid))
      throw Error("I need exact card names.");
    if(type==="resultInspect"||type==="resultEstimate"||type==="resultCart"||type==="resultHold"||type==="resultBuild"){
      const build=type==="resultBuild";
      const source=x.from==="saved"?saved:recent;
      const group=build&&cards.length===1&&["all","shown"].includes(cards[0]);
      if(!source||!cards.length||new Set(cards).size!==cards.length||(!group&&cards.some(s=>!(/^[1-9]\d*$/.test(s))||Number(s)>source.shown)))
        throw Error("Choose a visible result number or run the search again.");
      if(type==="resultInspect")return {type,cards,...(x.from==="saved"?{from:"saved"}:{})} as Tool;
      if(!build&&ownedOnly)throw Error("Your current plan is binder-only. Change that limit before shopping.");
      if(!build&&x.quantity!=null&&(!Number.isInteger(x.quantity)||x.quantity<1||x.quantity>99))
        throw Error("Choose a quantity from 1 to 99.");
      if(x.maxSubtotal!=null&&(!Number.isFinite(x.maxSubtotal)||x.maxSubtotal<0))throw Error("Check the spending limit.");
      const prior=source.last;
      // Prevent accidentally retaining a declined line on a relative-price correction.
      if(!build&&prior&&/\b(?:cheaper|cheapest|pricier|more expensive|most expensive)\b/i.test(latest)&&
        /\b(?:drop|skip|exclude|remove|leave out)\b/i.test(latest)&&/\b(?:singles|singletons)\b/i.test(latest)){
        const singles=prior.positions.filter((_,i)=>(prior.quantities?.[i]??prior.quantity??1)===1);
        const asc=/\b(?:cheaper|cheapest)\b/i.test(latest)?1:-1;
        const rank=(n:string)=>source.costRanks?.[Number(n)-1];
        if(singles.length<2||singles.some(n=>rank(n)==null))throw Error("Please name which printing to leave out.");
        singles.sort((a,b)=>asc*(rank(a)!-rank(b)!));
        if(rank(singles[0])===rank(singles[1])||cards.includes(singles[0]))
          throw Error("Please confirm which single to leave out of this group.");
      }
      const continuing=!build && prior && ["resultEstimate","resultCart","resultHold"].includes(prior.type) &&
        cards.every(n=>prior.positions.includes(n));
      // The user's new ceiling replaces the old one. A change of fulfillment
      // or a correction of quantities does not release the previous ceiling.
      const replacement=spendingCeiling(latest)??(continuing ? spendingCeiling(latest.replace(
        /\b(?:raise|increase|lower|reduce|adjust|change|set)\b[^$\n]{0,40}\bto\s*(?=\$)/i,"limit ")) : null);
      const previous=continuing?prior.limit:undefined;
      const regular=build||orderLimit==null?Infinity:orderLimit/100;
      const quote=requestedOrderLimit(latest,regular,x.maxSubtotal);
      const limit=Math.min(cap==null?Infinity:cap/100,replacement!=null?replacement/100:Math.min(quote,previous??Infinity));
      let amounts=x.quantities??x.resultQuantities;
      if(x.totalCopies!=null){
        if(build||x.quantity!=null||!Number.isSafeInteger(x.totalCopies)||x.totalCopies<1||
          !Array.isArray(amounts)||amounts.length!==cards.length||amounts.filter(n=>n==="rest").length>1||
          !amounts.every(n=>n==="rest"||(Number.isSafeInteger(n)&&n>=1&&n<=99)))
          throw Error("Specify one total and the number needed for each printing.");
        const left=x.totalCopies-amounts.reduce((sum,n)=>n==="rest"?sum:sum+n,0);
        if(amounts.includes("rest")){
          if(left<1||left>99)throw Error("Check how many slots are left for the last printing.");
          amounts=amounts.map(n=>n==="rest"?left:n);
        }else if(left!==0)throw Error("The requested counts don’t add up to the total. Check each printing.");
      }
      if(amounts!=null&&(build||x.quantity!=null||!Array.isArray(amounts)||amounts.length!==cards.length||
          amounts.some((n:unknown)=>typeof n!=="number"||!Number.isInteger(n)||n<1||n>99)))
        throw Error("Choose a quantity from 1 to 99 for each printing.");
      const resultQuantities=amounts??cards.map(n=>x.quantity??(continuing?prior.quantities?.[prior.positions.indexOf(n)]??prior.quantity:undefined)??1);
      return {type,cards,...(x.from==="saved"?{from:"saved"}:{}),...(build&&valid(x.name)?{name:x.name}:{}),...(!build?{resultQuantities}:{}),
        ...(Number.isFinite(limit)?{maxSubtotal:Math.floor(limit*100+1e-8)/100}:{})} as Tool;
    }
    if(type==="recallShopping"){
      if(!shoppingDraft||steps.length!==1||cards.length)throw Error("Choose a saved shopping preview to review.");
      return {type,cards:[]} as Tool;
    }
    if(type==="events"){
      if(cards.length>1||(cards.length&&!/^[1-9]\d{0,2}$/.test(cards[0])))
        throw Error("Choose one event before looking at cards.");
      return eventQuery({...x,name:cards[0]??x.name},latest,conversation);
    }
    if(type==="shelfCart"){
      if(ownedOnly)throw Error("Your current plan is binder-only. Change that limit before shopping.");
      if(cards.length||x.quantity!=null||x.scope==="selection"||x.scope==="named"||x.name||
         (x.maxSubtotal!=null&&(!Number.isFinite(x.maxSubtotal)||x.maxSubtotal<0)))
        throw Error("Please confirm the scope and total limit for all saved decks.");
      const literal=spendingCeiling(latest);
      const prior=shoppingDraft?.scope==="all decks"?shoppingDraft:undefined;
      const carry=revisedLimit(latest,prior?.ceilingCents);
      const limit=Math.min(cap??Infinity,literal??orderLimit??Infinity,carry??Infinity,
        x.maxSubtotal==null?Infinity:Math.floor(x.maxSubtotal*100+1e-8));
      const independent=/\b(?:different friend|no sharing|not sharing|cannot share|can't share|separate copies|at (?:the )?same time|simultaneously|(?:different|separate|multiple) (?:players|people|friends)|each (?:player|person) (?:gets|needs|has))\b/i.test(latest);
      const shared=/\b(?:can share|shared copies|share (?:the |my )?(?:cards|copies)|(?:swap|move|rotate|transfer) (?:the |my )?(?:copies|cards|them) between)\b/i.test(latest);
      const separate=independent||(!shared&&(x.from==="separate"||
        (prior?.copies==="separate"&&x.from!=="shared"&&/\b(?:same|keep|budget|limit|less|more|cheaper|cap|instead)\b/i.test(latest))));
      return {type,cards:[],missing:true,...(separate?{from:"separate"}:{}),
        ...(Number.isFinite(limit)?{maxSubtotal:limit/100}:{})} as Tool;
    }
    if(type==="stockPick"){
      if(deck)throw Error("Please use the shop or binder for a stock comparison.");
      const card=valid(x.name)?catalog.get(norm(x.name)):undefined;
      const identity=Array.isArray(x.to)&&x.to.every((c:unknown)=>typeof c==="string"&&/^[WUBRG]$/i.test(c))?x.to.join(""):x.to;
      if(!card||typeof identity!=="string"||!/^([WUBRG]{1,5}|C)$/i.test(identity))
        throw Error("Specify a reference card and your deck colors.");
      const bound=Math.min(cap==null?Infinity:cap/100,orderLimit==null?Infinity:orderLimit/100,x.maxSubtotal??Infinity);
      if(!(bound>0))throw Error("Check the spending limit.");
      return {type,cards:[],name:card.name,to:identity.toUpperCase(),...(Number.isFinite(bound)?{maxSubtotal:Math.floor(bound*100+1e-8)/100}:{})} as Tool;
    }
    if(type==="artwork"){
      const visual=typeof x.name==="string"?x.name.trim().toLowerCase().replace(/\s+/g,"-"):"";
      const name=new Map([["bunny","rabbit"],["bunnies","rabbit"],["kitty","cat"],["puppy","dog"]]).get(visual)??visual;
      if(!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name)||name.length>48) throw Error("Choose one visual subject.");
      // An omitted source otherwise defaults to the current page. Respect an
      // unambiguous destination even when the model only named it in prose.
      const explicit = [
        /\b(?:shop|store|in stock|for sale)\b/i.test(latest) && "shop",
        /\b(?:binder|my collection|my cards)\b/i.test(latest) && "binder",
        /\b(?:in|from|of) (?:my|this|the current) deck\b/i.test(latest) && "deck",
        /\b(?:catalog|all printings on scryfall)\b/i.test(latest) && "catalog",
      ].filter(Boolean);
      const from = ["deck","binder","shop","catalog"].includes(x.from) ? x.from :
        explicit.length===1&&typeof explicit[0]==="string"?explicit[0]:undefined;
      const limit = Math.min(cap==null?Infinity:cap/100, Number.isFinite(x.maxSubtotal)&&x.maxSubtotal>=0?x.maxSubtotal:Infinity);
      return {type, cards:[], name, from, ...(Number.isFinite(limit)?{maxSubtotal:limit}:{})} as Tool;
    }
    const list = cards.map((n) => {
      const name = names.get(norm(n)) ?? catalog.get(norm(n))?.name;
      if (!name) throw Error("I couldn’t match “" + n + "” in the card catalog.");
      return name;
    });
    if (type === "compare" && list.length === 2 && names.has(norm(list[0])) && !names.has(norm(list[1])))
      type = "swap";
    if(type==="swap"&&list.length===2&&!names.has(norm(list[0]))&&names.has(norm(list[1])))list.reverse();
    const t: Tool = { type, cards: list };
    if (new Set(list).size !== list.length) throw Error("Specify quantities separately for repeated cards.");
    if ((type === "search" || type === "binderStats") && valid(x.name)) t.name = x.name;
    if(type==="printing"){
      const key=(s:string)=>s.replace(/[ #]/g,"").toUpperCase();
      const matched=printingChoices?.filter(p=>p.name===list[0]&&valid(x.name)&&key(p.set+" #"+p.number)===key(x.name))??[];
      if(!deck||list.length!==1||!names.has(norm(list[0]))||matched.length!==1)
        throw Error("Choose one exact printing shown in Fit Check.");
      return {type,cards:list,name:matched[0].set+" #"+matched[0].number,to:matched[0].id} as Tool;
    }
    if (["plan","theme","grade","reference"].includes(type) && !deck)
      throw Error("Choose a deck first.");
    if(type==="undo"||type==="redo"){
      if(!deck||list.length||steps.length!==1)throw Error("Choose just one deck history action.");
      return {type,cards:[]} as Tool;
    }
    if(type==="leader"){
      const candidate=catalog.get(norm(list[0]??""));
      if(!deck||deck.partner||list.length!==1||!candidate?.canLead||!deck.commander.oracleId)
        throw Error("Choose one eligible commander for a single-commander list.");
      if(candidate.id===deck.commander.oracleId||protectedCard(candidate.name))
        throw Error("Choose a different, unprotected commander.");
      const matches=deck.cards.filter(c=>c.oracleId===candidate.id||norm(c.name)===norm(candidate.name));
      const promoted=matches[0];
      if(matches.length>1||promoted&&(promoted.board!=="mainboard"||promoted.copies!==1||promoted.oracleId!==candidate.id||promoted.markerIds?.length))
        throw Error("Check the candidate’s tags or bench status before changing commanders.");
      const others=active.filter(c=>c.name!==candidate.name&&(promoted||c.name!==deck.commander.name));
      const conflict=others.find(c=>!catalog.get(norm(c.name))?.ci.every(color=>candidate.ci.includes(color)));
      if(conflict)throw Error("Check "+conflict.name+" before this change. Its color identity is outside the new commander’s colors or unresolved.");
      if(!promoted&&(ownedOnly||cap!=null))throw Error("Check the commander against your binder and budget before replacing it.");
      return {type,cards:list,leader:{id:candidate.id,ci:candidate.ci,inDeck:!!promoted}} as Tool;
    }
    if(type==="plan"){
      const goals:Goal[]=["Ramp","Draw","Protection","Answers","Recovery","Connections","Balance","Bracket"];
      const goal=goals.find(g=>g.toLowerCase()===String(x.name).trim().toLowerCase());
      const target=Number(x.to);
      if(list.length||(!goal&&!target)||(x.name&&!goal)||(x.to!=null&&![1,2,3,4,5].includes(target))||x.maxSubtotal!=null)
        throw Error("Choose a tuning goal or target bracket. Manage spending limits separately.");
      return {type,cards:[],goal,target:target?target as Target:undefined} as Tool;
    }
    if(type==="theme"){
      const mode=x.from, value=valid(x.name)?x.name.trim():"";
      const brief=parseBrief(JSON.stringify({mode,terms:value,title:value,art:mode==="art"?value:undefined,sets:mode==="edition"?value:undefined}));
      if(!brief||mode==="plan"||list.length)throw Error("Choose a supported Fit Check theme and an exact value.");
      return {type,cards:[],brief} as Tool;
    }
    if(type==="grade"){
      const page=x.page==="Bracket"?"Table fit":x.page??"Report";
      if(!["Report","Table fit","Tune","Matchups","Draw odds"].includes(page)||list.length)
        throw Error("Choose a grading page.");
      return {type,cards:[],page} as Tool;
    }
    if(type==="reference"){
      if(!list.length||list.length>8||list.some(n=>!catalog.has(norm(n))))
        throw Error("Choose one to eight exact paper card names.");
      return t;
    }
    if (type === "view") {
      if(x.page==="Bracket")return {type,cards:[],page:"Table fit"} as Tool;
      if (!destinations.includes(x.page)) throw Error("Choose a deck page.");
      t.page = x.page;
    }
    if (["create", "build", "clone"].includes(type)) {
      if (list.length > (type === "clone" ? 0 : 1)) throw Error("Choose one commander to start this deck.");
      if (valid(x.name)) t.name = x.name.slice(0, 110);
    }
    if (type === "retheme") {
      if (![x.from, x.to].every((n) => valid(n) && /^[a-z '-]{2,30}$/i.test(n)))
        throw Error("Which two creature types should I compare?");
      t.from = x.from;
      t.to = x.to;
    }
    if (type === "swap" || type === "add") {
      const incoming = list.at(-1),
        card = incoming && catalog.get(norm(incoming));
      if (list.length !== (type === "swap" ? 2 : 1) || !card)
        throw Error("Check the incoming card name and commander colors.");
      const missing=card.ci.filter(c=>!allowed.includes(c));
      if(missing.length){
        const labels:Record<string,string>={W:"white",U:"blue",B:"black",R:"red",G:"green"};
        throw Error("Check color identity. "+card.name+" includes "+missing.map(c=>labels[c]??c).join(" and ")+", outside your commander's colors. Would you like a legal alternative with a similar effect?");
      }
    }
    if (
      ["inspect", "cart", "hold", "binder", "removeBinder", "select", "bench", "cut", "protect"].includes(
        type,
      )
    ) {
      const scope = x.scope ?? (list.length ? "named" : null);
      if (!["deck", "selection", "named"].includes(scope) || (scope === "named") !== !!list.length)
        throw Error("Which cards should I use? Choose specific cards, your selection or the whole deck.");
      if (scope === "deck" && ["removeBinder", "bench", "cut", "protect"].includes(type))
        throw Error("Select specific cards to change first.");
      t.scope = scope;
      if(["inspect","cart","hold"].includes(type) && (x.samePrinting===true || (!releaseMatching&&!explicitMatching&&
          /\b(?:identical|matching (?:print(?:ing)?s?|copies|versions?|editions?)|(?:the )?same (?:print(?:ing)?s?|versions?|editions?)|(?:no|without) mix(?:ed|ing)? (?:printings|editions))\b/i.test(latest))))
        t.samePrinting=true;
      if(!releaseMatching&&limitedMatches&&["inspect","cart","hold"].includes(type)&&scope==="named"){
        const matches=list.filter(name=>localMatches.some(title=>norm(title)===norm(name)));
        if(matches.length&&matches.length!==list.length)throw Error("Please split the matching copies from the other printings.");
        if(!matches.length)delete t.samePrinting;
        else t.samePrinting=true;
      }
      if(releaseMatching&&scope==="named"&&list.every(name=>
        localMatches.some(title=>norm(title)===norm(name))||
        (!localMatches.length&&previousRows?.filter(r=>r.matching).length===1&&
         previousRows.some(r=>r.matching&&norm(r.title)===norm(name)))))delete t.samePrinting;
      t.missing = x.missing === true && (type!=="inspect" || (x.from!=="binder"&&x.to!=="binder"));
      if (x.quantity != null) {
        if (
          scope !== "named" ||
          (t.missing && type!=="binder"&&type!=="cart"&&type!=="hold"&&type!=="inspect") ||
          !Number.isInteger(x.quantity) ||
          x.quantity < 1 ||
          x.quantity > 99
        )
          throw Error("Choose exact names and a quantity from 1 to 99.");
        t.quantity = x.quantity;
      }
    }
    if(type==="inspect" && t.scope==="named"){
      if(x.from==="binder"&&x.to==="binder")throw Error("Specify each side of the trade separately.");
      if(x.from==="binder")t.from="binder";
      if(x.to==="binder")t.to="binder";
    }
    if (["select", "bench", "cut", "protect", "swap"].includes(type)) {
      for (const n of type === "swap" ? list.slice(0, 1) : list) {
        if (!names.has(norm(n))) throw Error(n + " is outside the current list.");
        if (["swap", "bench", "cut"].includes(type) && protectedCard(n))
          throw Error(n + " is protected. Choose a different cut.");
      }
    }
    if (!deck && !recent && (type==="cart"||type==="hold") && t.scope==="named" &&
        /\b(?:first|second|third|fourth|fifth|last|number\s*\d+|result\s*\d+)\b|#\d+/i.test(latest) &&
        list.some(n=>!norm(latest).includes(norm(n)))) {
      // Shopping after a deck consult can refer to the ordered additions.
      // Only accept a name that agrees with the referenced proposal.
      const refs=Array.from(latest.matchAll(/\b(first|second|third|fourth|last)\b|\bnumber\s*(\d+)|#(\d+)/gi));
      const index=refs.map(([,word,number,hash])=>word?["first","second","third","fourth"].indexOf(word.toLowerCase()):Number(number||hash)-1);
      if(!suggestions?.length||index.length!==list.length||index.some((n,i)=>{
        const pos=refs[i][1]?.toLowerCase()==="last"?suggestions.length-1:n;
        return !suggestions[pos]||norm(suggestions[pos].add)!==norm(list[i]);
      }))throw Error("Choose a result from a fresh search or give the exact card name.");
    }
    const purchase = type === "cart" || type === "hold" || type === "firstBuy";
    if (purchase || type === "swap" || type === "add" || type==="inspect") {
      if (purchase && ownedOnly) throw Error("Your current plan is binder-only. Change that limit before shopping.");
      if (x.maxSubtotal != null && (!Number.isFinite(x.maxSubtotal) || x.maxSubtotal < 0))
        throw Error("Please confirm your spending limit.");
      const explicit=spendingCeiling(latest);
      // Strict "under" has already been converted to cents. An explicit
      // inclusive limit must not incur a second cent of rounding by the model.
      const quoted=explicit!=null&&Math.round(100*x.maxSubtotal)===explicit-1?explicit/100:x.maxSubtotal;
      const prior=purchase&&shoppingDraft?.scope==="named cards"&&
        list.some(name=>shoppingDraft.wants?.some(item=>norm(name)===norm(item.title)))?shoppingDraft:undefined;
      const carried=revisedLimit(latest,prior?.ceilingCents);
      const limit = Math.min(explicit==null?Infinity:explicit/100,carried==null?Infinity:carried/100,purchase && orderLimit!=null && explicit==null
        ? requestedOrderLimit(latest,orderLimit/100,quoted) : quoted ?? Infinity, cap == null ? Infinity : cap / 100);
      if (Number.isFinite(limit)) t.maxSubtotal = Math.floor(limit * 100 + 1e-8) / 100;
    }
    return t;
  });
  if(verified.some(t=>t.type==="leader")&&verified.filter(t=>!["reference","grade"].includes(t.type)).length>1)
    throw Error("Choose a commander first, then recheck the remaining edits.");
  const orderedTitles=new Set<string>();
  for(const step of verified){
    if((step.type!=="cart"&&step.type!=="hold")||step.scope!=="named")continue;
    for(const name of step.cards){
      if(orderedTitles.has(norm(name)))throw Error("Please specify a single quantity for "+name+".");
      orderedTitles.add(norm(name));
    }
  }
  // A single inspect lookup already includes both shelf and binder. Collapse
  // repeated read-only lookups without deduplicating actual purchase requests.
  if(verified.filter(t=>t.type==="events").length>1)throw Error("Check one calendar filter at a time.");
  if(verified.some(t=>t.type==="shelfCart")&&
     (verified.filter(t=>t.type==="shelfCart").length!==1||verified.some(t=>t.type!=="shelfCart"&&t.type!=="credit")))
    throw Error("Please review the all-decks cart separately.");
  // The event panel already verifies and exports the selected list.
  // A second generic TopDeck view would lose the event and previous filters.
  if(verified.some(t=>t.type==="events")){
    const redundant=verified.findIndex(t=>t.type==="view"&&t.page==="TopDeck");
    if(redundant>=0)verified.splice(redundant,1);
  }
  const inspections=new Map<string,Tool>();
  for(const t of verified){
    if(t.type!=="inspect"||t.scope!=="named")continue;
    t.cards=t.cards.filter(name=>{
      const existing=inspections.get(name);
      if(!existing){inspections.set(name,t);return true}
      if(existing.from!==t.from||existing.to!==t.to){
        if((existing.from||existing.to)&&(t.from||t.to))throw Error("Clarify the direction of the trade first.");
        if(t.from||t.to){
          existing.cards=existing.cards.filter(n=>n!==name);
          inspections.set(name,t);return true;
        }
      }
      return false;
    });
  }
  let actions=verified.filter(t=>t.type!=="inspect"||t.scope!=="named"||t.cards.length);
  const preview=actions.filter(t=>t.type==="resultCart"||t.type==="resultHold");
  const estimates=actions.filter(t=>t.type==="resultEstimate");
  const refs=(tools:Tool[])=>tools.flatMap(t=>t.cards.map((n,i)=>[t.from??"",n,t.resultQuantities?.[i]??t.quantity??1].join("/"))).sort();
  if(estimates.length&&preview.length&&JSON.stringify(refs(estimates))===JSON.stringify(refs(preview))){
    const min=Math.min(...estimates.map(t=>t.maxSubtotal??Infinity));
    for(const t of preview)if(Number.isFinite(min))t.maxSubtotal=Math.min(min,t.maxSubtotal??Infinity);
    actions=actions.filter(t=>t.type!=="resultEstimate");
  }
  // If a bookmark is also present in the visible list, combine its price
  // with that list only after an exact, unambiguous match. The client must
  // still verify the private listing ID and terms before showing the quote.
  const lines=actions.filter(t=>["resultEstimate","resultCart","resultHold"].includes(t.type));
  const slots=new Map<string,number>();
  if(lines.some(t=>t.from==="saved")&&lines.some(t=>t.from!=="saved")){
    for(const t of lines.filter(t=>t.from==="saved")){
      t.cards=t.cards.map(n=>{
        const i=Number(n)-1,edition=saved?.editions?.[i];
        const matches=recent?.titles?.flatMap((title,j)=>title&&title===saved?.titles?.[i]&&edition&&edition===recent.editions?.[j]?[String(j+1)]:[])??[];
        if(matches.length!==1)throw Error("Choose a single list or review saved printings separately.");
        slots.set(matches[0],i+1);
        return matches[0];
      });
      delete t.from;
    }
  }
  const merged=mergeResultQuantities(actions);
  if(slots.size)for(const t of merged)if(["resultEstimate","resultCart","resultHold"].includes(t.type))
    t.savedSlots=t.cards.map(n=>slots.get(n)??null);
  return merged;
}
export function toolLabel(t: Tool) {
  if(t.type==="leader")return "Make "+t.cards[0]+" commander · "+(t.leader?.inDeck?"move old leader to deck":"bench old leader");
  if(t.type==="plan")return ["Use plan",t.goal,t.target?"Bracket "+t.target:""].filter(Boolean).join(" · ");
  if(t.type==="theme"&&t.brief)return "Save "+t.brief.mode+" · "+(t.brief.title||t.brief.terms);
  if(t.type==="grade")return t.page==="Table fit"?"Recheck bracket":t.page==="Report"?"Regrade deck & Fit Check":"Refresh "+t.page;
  const target =
    t.page === "Table fit"
      ? "Bracket"
      : (t.page ??
        (t.scope === "selection"
          ? "selection"
          : t.scope === "deck"
            ? t.missing
              ? "missing cards"
              : "whole deck"
            : t.cards.length > 2
              ? t.cards.length + " cards"
              : t.cards.join(t.type === "swap" ? " → " : ", ")));
  return (
    labels[t.type] +
    (target ? " · " + target : "") +
    (t.maxSubtotal != null ? " · $" + t.maxSubtotal.toFixed(2) + " max" : "")
  );
}
export function inspectRows(t: Tool, rows: BridgeRow[], selected: string[], hasStock: boolean) {
  const names = t.scope === "selection" ? selected : t.cards;
  const group = t.scope === "deck" ? rows : rows.filter((r) => names.includes(r.card.name));
  if (!group.length || group.length < names.length) return "Select the cards to check first.";
  const need = group.reduce((n, r) => n + r.card.quantity, 0);
  const owned = group.reduce((n, r) => n + Math.min(r.card.quantity, r.owned), 0);
  const cart = planCart(group, true);
  const details =
    group.length <= 6
      ? group.flatMap((r) => {
          const offers = r.offers.filter((o) => o.maxQuantity > 0);
          if (!hasStock || !offers.length) return [];
          return [
            r.card.name +
              " · " +
              r.owned +
              " owned · " +
              offers
                .map(
                  (o) =>
                    (o.setName || o.setCode || "Store copy") +
                    " $" +
                    o.unitPrice.toFixed(2) +
                    " × " +
                    o.maxQuantity,
                )
                .join(", "),
          ];
        })
      : [];
  return [
    owned + " of " + need + " cards covered by your binder.",
    hasStock
      ? cart.count +
        " missing cards available for $" +
        cart.price.toFixed(2) +
        " · " +
        cart.covered +
        " already in cart · " +
        cart.unavailable +
        " unavailable."
      : "Store inventory is unavailable.",
    ...details,
  ].join("\n");
}
