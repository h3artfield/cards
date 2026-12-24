import {publicExpression} from "./scryfall-syntax";
import type { Tool } from "./assistant-tools";
import type { ProfessorDeckInventoryEntryV43 } from "../deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import type { CartLine } from "../store-inventory/cart";
import type { CollectionCard } from "../types";
import type { ArtHit } from "./artwork";
import { normalizeCardName } from "../collection/owned-index";
import { MAX_CHECKOUT_LINES } from "../store-inventory/validate-cart";

export type ResultItem=Pick<ArtHit,"name"|"id"|"printedTitle"|"inventoryItemId"|"price"|"condition"|"finish"|"onlineQty"|"available"> & Partial<Pick<ArtHit,"set"|"number"|"setName">>;
export type ResultMemory={
  source:"binder"|"shop"|"deck"|"catalog";
  tag?:string; searchQuery?:string; rows:ResultItem[]; shown:number; snapshot?:boolean;
  remembered?:number[];
  last?:{type:string;positions:string[];quantity?:number;quantities?:number[];titles?:string[];limit?:number;commander?:string};
};
// The model cannot calculate private prices. Let the verified quote
// answer compact requests without an introductory assistant message.
export function estimateDisplay(steps:Tool[],prompt:string):Tool[]{
  if(steps.length===1&&steps[0].type==="resultEstimate"&&
    /\b(?:(?:just|only) (?:give me )?(?:the )?(?:numbers?|figures?|math|amount|total)|(?:numbers?|figures?) only)\b/i.test(prompt))
    return [{...steps[0],numbersOnly:true}];
  return steps;
}
export const resultAction=(t:Tool)=>["resultCart","resultHold","resultEstimate","resultInspect","resultBuild"].includes(t.type);

const validCopies=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=1&&n<=99;
function validQuantities(value:unknown,size:number):value is number[]{
  return Array.isArray(value)&&value.length===size&&Array.from(value).every(validCopies);
}

function proposalCopies(tool:Tool){
  if(tool.resultQuantities!=null){
    if(!validQuantities(tool.resultQuantities,tool.cards.length))throw Error("Choose a quantity from 1 to 99 for each result.");
    return [...tool.resultQuantities];
  }
  const quantity=tool.quantity??1;
  if(!validCopies(quantity))throw Error("Choose a quantity from 1 to 99 for each result.");
  return tool.cards.map(()=>quantity);
}

// A planner may emit separate steps for different quantities. Merge only
// compatible steps. One reviewed basket must have a single combined cap.
export function mergeResultQuantities(tools:Tool[]):Tool[]{
  const shopping=tools.filter(t=>t.type==="resultCart"||t.type==="resultHold"||t.type==="resultEstimate");
  if(!shopping.length)return tools;
  const [first]=shopping;
  if(shopping.some(t=>t.type!==first.type||t.from!==first.from)||tools.some(t=>t.type==="resultBuild"))
    throw Error("Choose one action for this group: estimate, cart or pickup.");
  const cards=shopping.flatMap(t=>t.cards);
  if(!cards.length||cards.length>MAX_CHECKOUT_LINES||new Set(cards).size!==cards.length)
    throw Error("Choose each result once and specify how many copies you need.");
  const amounts=shopping.flatMap(proposalCopies);
  const cap=Math.min(...shopping.map(t=>t.maxSubtotal??Infinity));
  if(Number.isNaN(cap)||cap<0)throw Error("Check your spending limit.");
  const merged:Tool={type:first.type,cards,...(first.from?{from:first.from}:{}),
    ...(amounts.every(q=>q===amounts[0])?{quantity:amounts[0]}:{resultQuantities:amounts}),
    ...(Number.isFinite(cap)?{maxSubtotal:cap}:{})};
  return tools.flatMap(t=>t===first?[merged]:shopping.includes(t)?[]:[t]);
}

// The last proposal is a reference, never proof of a completed action.
// Send only public titles, positions and the player's requested parameters.
// Keep inventory IDs, print IDs, quantities, prices and account records here.
export function resultContext(m?:ResultMemory){
  if(!m?.shown)return;
  // Provide relative ordering only for the displayed store listings.
  // Rank ties remain ties. The UI still rechecks the actual private quote.
  const rows=m.rows.slice(0,Math.min(30,m.shown));
  const cents=rows.map(r=>Math.round((r.price??0)*100));
  const sorted=[...new Set(cents)].sort((a,b)=>a-b);
  const costRanks=m.source==="shop"&&cents.every(n=>Number.isSafeInteger(n)&&n>0)?
    cents.map(n=>sorted.indexOf(n)+1):undefined;
  return {source:m.source,subject:m.tag,searchQuery:m.searchQuery,count:m.rows.length,shown:m.shown,last:m.last,remembered:m.remembered,costRanks,
    editions:m.rows.slice(0,Math.min(30,m.shown)).map(r=>[r.set?.toUpperCase()||r.setName,r.number&&"#"+r.number,r.finish].filter(Boolean).join(" ")),
    titles:m.rows.slice(0,Math.min(30,m.shown)).map(r=>r.printedTitle? r.printedTitle+" ("+r.name+")":r.name)};
}
export function readResultContext(raw:unknown){
  if(!raw||typeof raw!=="object")return;
  const r=raw as NonNullable<ReturnType<typeof resultContext>>;
  if(!["binder","shop","deck","catalog"].includes(r.source)||!Number.isSafeInteger(r.count)||r.count>100000||
     !Number.isSafeInteger(r.shown)||r.shown<1||r.shown>r.count||!Array.isArray(r.titles)||r.titles.length!==Math.min(r.shown,30))return;
  const titles=r.titles.map(n=>typeof n==="string"&&!/[\r\n<>@]/.test(n)?n.slice(0,120):"");
  const editions=Array.isArray(r.editions)&&r.editions.length===titles.length?
    r.editions.map(s=>typeof s==="string"&&!/[\r\n<>@]/.test(s)?s.slice(0,95):""):undefined;
  const costRanks=r.source==="shop"&&Array.isArray(r.costRanks)&&r.costRanks.length===titles.length&&
    r.costRanks.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=titles.length)?r.costRanks:undefined;
  const remembered=readFocus(r.remembered,r.shown);
  const action=r.last;
  let last: ResultMemory["last"];
  if(action && ["resultCart","resultHold","resultEstimate","resultBuild"].includes(action.type) &&
    Array.isArray(action.positions)&&action.positions.length>0&&action.positions.length<=100&&
    new Set(action.positions).size===action.positions.length&&
    (action.quantities==null||(action.type!=="resultBuild"&&validQuantities(action.quantities,action.positions.length)))&&
    action.positions.every(n=>typeof n==="string"&&((/^[1-9]\d*$/.test(n)&&Number(n)<=r.shown)||
      (action.type==="resultBuild"&&action.positions.length===1&&["all","shown"].includes(n))))){
    last={type:action.type,positions:action.positions,
      quantity:action.quantities==null&&validCopies(action.quantity)?action.quantity:undefined,
      ...(action.quantities?{quantities:[...action.quantities]}:{}),
      limit:Number.isFinite(action.limit)&&action.limit!>=0?action.limit:undefined,
      titles:action.positions.map(n=>titles[Number(n)-1]??""),
      commander:typeof action.commander==="string"&&!/[<>@\r\n]/.test(action.commander)?action.commander.slice(0,120):undefined};
  }
  return {source:r.source,last,remembered,searchQuery:publicExpression(r.searchQuery),subject:typeof r.subject==="string"&&/^[a-z0-9-]{1,48}$/.test(r.subject)?r.subject:undefined,
    count:r.count,shown:r.shown,titles,editions,costRanks};
}

export function readFocus(numbers:unknown,shown:number){
  if(!Array.isArray(numbers)||numbers.length>30)return;
  const positions=numbers.map(n=>typeof n==="string"&&/^[1-9]\d*$/.test(n)?Number(n):n);
  if(positions.some(n=>!Number.isSafeInteger(n)||n<1||n>shown))return;
  return Array.from(new Set<number>(positions));
}

export function rememberProposal(memory:ResultMemory,tool:Tool):ResultMemory{
  if(tool.type==="resultInspect")return memory;
  const last={type:tool.type,positions:[...tool.cards],quantity:tool.resultQuantities?undefined:tool.quantity,...(tool.resultQuantities?{quantities:proposalCopies(tool)}:{}),limit:tool.maxSubtotal,commander:tool.name};
  return {...memory,last};
}

// A model can say "under $9" while the approved ceiling is $9.00.
// Use the validated action for short budget confirmations. Keep explanations
// and multi-tool answers intact, with the exact limit on the preview itself.
export function confirmResultLimit(reply:string,tools:Tool[],context?:ReturnType<typeof readResultContext>){
  const [tool]=tools;
  if(context&&tools.length===1&&tool.type==="resultEstimate"&&tool.cards.length>1){
    const quantities=proposalCopies(tool);
    const count=quantities.reduce((a,b)=>a+b,0);
    const lines=tool.cards.map((pos,i)=>quantities[i]+" × "+(context.titles[Number(pos)-1]||"#"+pos));
    return "Estimate for "+count+" cards · "+lines.join(", ")+".";
  }
  if(!context||tools.length!==1||!["resultCart","resultHold"].includes(tool.type)||
    tool.maxSubtotal==null||!reply.includes("$")||reply.length>260)return reply;
  const positions=tool.cards.map(n=>"#"+n);
  if(tool.resultQuantities){
    const amounts=proposalCopies(tool);
    const parts=positions.map((n,i)=>amounts[i]+" × "+n);
    return (tool.type==="resultHold"?"Pickup review":"Cart review")+" · "+parts.join(", ")+" · Maximum subtotal $"+tool.maxSubtotal.toFixed(2)+".";
  }
  const choice=positions.length===1&&context.titles[Number(tool.cards[0])-1];
  const selection=choice?choice+" ("+positions[0]+")":positions.join(", ");
  const kind=tool.type==="resultHold"?"Pickup review":"Cart review";
  return kind+" for "+selection+" · "+(tool.quantity??1)+" × "+(positions.length===1?"this printing":"each printing")+
    " · Maximum subtotal $"+tool.maxSubtotal.toFixed(2)+".";
}

export function verifySavedSlots(memory:ResultMemory|undefined,saved:ResultMemory|undefined,t:Tool){
  if(!t.savedSlots)return;
  const failure=()=>{throw Error("The saved printing no longer matches the displayed listing. Review it separately.")};
  if(t.savedSlots.length!==t.cards.length)failure();
  t.savedSlots.forEach((slot,i)=>{
    if(slot==null)return;
    const original=saved?.rows[slot-1],shown=memory?.rows[Number(t.cards[i])-1];
    if(!original||!shown||!original.inventoryItemId||
       original.inventoryItemId!==shown.inventoryItemId||original.id!==shown.id||original.name!==shown.name||
       original.finish!==shown.finish||original.condition!==shown.condition||original.price!==shown.price)failure();
  });
}

export function resultPicks(memory:ResultMemory|undefined,t:Tool){
  if(!memory||!memory.shown)throw Error("Run your search again so I can match the right printing.");
  const group=t.cards.length===1&&["all","shown"].includes(t.cards[0]);
  if(group&&t.type!=="resultBuild")throw Error("Choose specific result numbers to put in the cart.");
  if(group)return memory.rows.slice(0,t.cards[0]==="all"?memory.rows.length:memory.shown);
  if(!t.cards.length||new Set(t.cards).size!==t.cards.length)throw Error("Choose distinct result numbers.");
  return t.cards.map(n=>{
    if(!/^[1-9]\d*$/.test(n)||Number(n)>memory.shown||!memory.rows[Number(n)-1])
      throw Error("That position wasn’t shown. Choose a visible result number.");
    return memory.rows[Number(n)-1];
  });
}

export function uniqueSeeds(rows:ResultItem[]){
  const names=new Set<string>();
  return rows.filter(row=>{
    const key=normalizeCardName(row.name);
    if(!key||names.has(key))return false;
    names.add(key);return true;
  });
}

// Keep names alongside the shelf rows: some legacy binders have an edition
// and collector number but no Scryfall ID. Different conditions are distinct offers.
export function resultOffers(inventoryByName: Record<string, ProfessorDeckInventoryEntryV43>): ResultItem[] {
  const seen = new Map<string, ResultItem>();
  for (const [name, entry] of Object.entries(inventoryByName)) {
    for (const o of entry.shelfCopies?.length ? entry.shelfCopies : [entry]) {
      if (!o.cartEligible || !o.inventoryItemId || seen.has(o.inventoryItemId)) continue;
      seen.set(o.inventoryItemId, {
        name,
        id: o.scryfallId ?? "",
        inventoryItemId: o.inventoryItemId,
        price: o.listPrice ?? undefined,
        finish: o.finish,
        condition: o.condition,
        setName: o.setName,
        set: o.setCode,
        number: o.collectorNumber,
        onlineQty: o.onlineQty,
        available: o.quantity,
      });
    }
  }
  return [...seen.values()];
}

const key = (s?: string) => s?.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() ?? "";

function finish(item: ResultItem) {
  const label = key(item.finish).replace(/[ _-]+/g, "");
  if (["etched", "etchedfoil", "foiletched"].includes(label)) return "etched";
  if (["standard", "normal", "regular", "nonfoil"].includes(label)) return "nonfoil";
  if (label) return label;
  const condition = key(item.condition);
  if (/\betched\b/.test(condition)) return "etched";
  return /\bfoil\b/.test(condition) && !/\bnon[ -]?foil\b/.test(condition) ? "foil" : "nonfoil";
}

function editionMatches(pick: ResultItem, offer: ResultItem) {
  if (pick.inventoryItemId && pick.inventoryItemId !== offer.inventoryItemId) return false;
  if (pick.id && offer.id && pick.id !== offer.id) return false;
  if (pick.number && offer.number && key(pick.number) !== key(offer.number)) return false;
  if (pick.set && offer.set && key(pick.set) !== key(offer.set)) return false;
  if (pick.id && offer.id) return true;
  const title = normalizeCardName(pick.name);
  if (!title || title !== normalizeCardName(offer.name)) return false;
  const sameSet =
    pick.set && offer.set
      ? key(pick.set) === key(offer.set)
      : Boolean(pick.setName && key(pick.setName) === key(offer.setName));
  // Older sets may predate collector numbers. A displayed shop copy has
  // a stable listing key, price and condition. Never infer a binder match
  // from just a card title and set.
  if (pick.inventoryItemId && !pick.number && !offer.number && !pick.id && !offer.id) return sameSet;
  return sameSet && Boolean(pick.number && key(pick.number) === key(offer.number));
}

// Inspect each physical printing separately. Missing scan details cannot prove
// either ownership or absence. In particular, a default nonfoil on an imported
// card isn't a finish the player confirmed.
export function inspectResults(picks: ResultItem[], binder: CollectionCard[]) {
  const ownedRows = binder.filter(c => c.status === "owned" && (c.category ?? "magic") === "magic" &&
    Number.isSafeInteger(c.quantity ?? 1) && (c.quantity ?? 1) > 0);
  return picks.map(pick => {
    let owned = 0, uncertain = 0;
    const expected = pick.inventoryItemId || pick.finish ? finish(pick) : undefined;
    const names = [normalizeCardName(pick.name), normalizeCardName(pick.printedTitle)].filter(Boolean);
    const sets = [key(pick.setName), key(pick.set)].filter(Boolean);
    for (const card of ownedRows) {
      const byId = !!(pick.id && card.scryfallId);
      if (byId ? pick.id !== card.scryfallId : !names.includes(normalizeCardName(card.displayName))) continue;
      const differentNumber = !!(pick.number && card.cardNumber && key(pick.number) !== key(card.cardNumber));
      const differentSet = !!(sets.length && card.setName && !sets.includes(key(card.setName)));
      if (!byId && (differentNumber || differentSet)) continue;

      const edition = byId ? !differentNumber : !!(sets.length && card.setName && pick.number && card.cardNumber);
      const actual = card.detailsChosen && card.finish ? key(card.finish) : undefined;
      if (expected && actual && expected !== actual) continue;
      const count = card.quantity ?? 1;
      if (!edition || card.needsReview || (expected && !actual)) uncertain += count;
      else owned += count;
    }
    return {pick, owned, uncertain};
  });
}

function purchasable(offer: ResultItem) {
  return Boolean(
    offer.inventoryItemId?.trim() &&
    !offer.inventoryItemId.includes("/") &&
    !offer.inventoryItemId.startsWith("catalog:") &&
    Number.isFinite(offer.price) &&
    offer.price! > 0 &&
    Number.isSafeInteger(offer.available) &&
    offer.available! > 0 &&
    Number.isSafeInteger(offer.onlineQty) &&
    offer.onlineQty! >= 0 &&
    offer.onlineQty! <= offer.available!,
  );
}

// A printing chosen from the shop must match that exact listing. In a
// binder or catalog search it must match the exact printing, never the title.
function priceSelections(rows: ResultItem[], offers: ResultItem[], lines: CartLine[], tool: Tool) {
  if (tool.type === "resultInspect") throw Error("An ownership check cannot create a cart or quote.");
  const selected: CartLine[] = [];
  const quantities=proposalCopies(tool);
  if(rows.length!==quantities.length)throw Error("Please confirm each selected printing and quantity.");
  for (const [i,pick] of rows.entries()) {
    const qty=quantities[i];
    const candidates = offers.filter(
      (o) =>
        purchasable(o) &&
        editionMatches(pick, o) &&
        // A search may specify a foil or etched binder copy. Unspecified art
        // results should surface ambiguous listings rather than guessing one.
        (pick.inventoryItemId || !pick.finish || finish(pick) === finish(o)),
    );
    const offer = candidates[0];
    if (!offer) throw Error("That exact printing of " + pick.name + " isn’t available here.");
    if (candidates.length > 1)
      throw Error("There are multiple listings of that printing. Choose one in the Shop results.");
    if (
      pick.inventoryItemId &&
      (offer.price !== pick.price ||
        finish(pick) !== finish(offer) ||
        key(pick.condition) !== key(offer.condition))
    )
      throw Error("The listing changed. Search again to review the new price or finish.");
    const id = offer.inventoryItemId!;
    const prior = lines.find((l) => l.inventoryItemId === id);
    if (
      prior &&
      (prior.unitPrice !== offer.price ||
        (prior.finish && finish({ ...offer, finish: prior.finish }) !== finish(offer)) ||
        (prior.condition && key(prior.condition) !== key(offer.condition)) ||
        (prior.collectorNumber && offer.number && key(prior.collectorNumber) !== key(offer.number)))
    )
      throw Error("The existing cart listing changed. Review your cart.");
    if (selected.some((l) => l.inventoryItemId === id))
      throw Error("Use one position and a quantity for the same listing.");
    if ((prior?.quantity ?? 0) + qty > Math.min(99, offer.available!))
      throw Error("There aren’t enough copies of " + pick.name + " after counting your cart.");
    selected.push({
      inventoryItemId: id,
      name: pick.name,
      unitPrice: offer.price!,
      quantity: qty,
      maxQuantity: Math.min(99, offer.available!),
      setCode: offer.set,
      collectorNumber: offer.number,
      setName: offer.setName,
      finish: offer.finish,
      condition: offer.condition,
      onlineQty: offer.onlineQty,
      gameKey: "magic",
    });
  }
  if (
    !selected.length ||
    new Set([...lines, ...selected].map((l) => l.inventoryItemId)).size > MAX_CHECKOUT_LINES
  )
    throw Error("Check your cart size.");
  const cents = selected.reduce((s, l) => s + Math.round(l.unitPrice * 100) * l.quantity, 0);
  if (!Number.isSafeInteger(cents)) throw Error("Check the listed prices.");
  const ceiling = tool.maxSubtotal == null ? undefined : Math.floor(tool.maxSubtotal * 100 + 1e-8);
  if (ceiling != null && (!Number.isSafeInteger(ceiling) || ceiling < 0)) throw Error("Check your spending limit.");
  return { items: selected, cents, ceiling };
}

// Price just the requested printings, without touching the player's cart.
// Using cents throughout preserves an inclusive cap and a one-cent shortfall.
export function estimateResults(
  picks: ResultItem[], offers: ResultItem[], tool: Tool,
): {items: CartLine[]; total: number; limit?: number; delta?: number} {
  const {items, cents, ceiling} = priceSelections(picks, offers, [], tool);
  return { items, total: cents / 100,
    ...(ceiling != null ? {limit: ceiling / 100, delta: (cents - ceiling) / 100} : {}) };
}

export function exactCart(rows: ResultItem[], offers: ResultItem[], lines: CartLine[], tool: Tool) {
  if (tool.type === "resultEstimate") throw Error("This is an estimate only. Request a cart preview to shop.");
  const {items,cents,ceiling}=priceSelections(rows,offers,lines,tool);
  if (ceiling != null && cents > ceiling)throw Error("These copies exceed your limit. $"+(cents/100).toFixed(2)+" total · $"+((cents-ceiling)/100).toFixed(2)+" over budget.");
  return {items,total:cents/100};
}
