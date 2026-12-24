import { readResultContext, resultContext, type ResultItem, type ResultMemory } from "./result-memory";

export type ConversationTurn = {role:"user"|"assistant"; content:string};
export type SuggestedChange = {remove:string;add:string};
export function readSuggestedChanges(value:unknown):SuggestedChange[]|undefined{
  if(!Array.isArray(value)||!value.length||value.length>4)return;
  const edits:SuggestedChange[]=[];
  for(const e of value){
    if(!object(e)||!text(e.add,160)||!text(e.remove,160)||/[\r\n<>@]/.test(e.add+e.remove))return;
    edits.push({remove:e.remove,add:e.add});
  }
  return edits;
}
// A closer look at a single proposal must not erase the order of the
// choices that led to it. A genuinely new suggestion starts a new group.
export function nextSuggestions(previous:SuggestedChange[]|undefined,changes:SuggestedChange[]){
  if(!changes.length)return previous;
  if(changes.length===1&&previous?.some(c=>c.remove===changes[0].remove&&c.add===changes[0].add))return previous;
  return changes;
}
// A player-facing brief, never a serialized tool call. No SKU, account,
// price, reservation or executable payload may be restored from it.
export type ShoppingDraft = {
  scope:"all decks"|"named cards";
  copies?:"separate"|"shared";
  ceilingCents?:number;
  purpose?:"cart"|"pickup";
  wants?:{title:string;count:number;missing:boolean;matching:boolean}[];
};
export function readShoppingDraft(raw:unknown):ShoppingDraft|undefined{
  if(!object(raw))return;
  const cents=raw.ceilingCents;
  if(cents!=null&&(typeof cents!=="number"||!Number.isSafeInteger(cents)||cents<0))return;
  const price=typeof cents==="number"?{ceilingCents:cents}:{};
  if(raw.scope==="all decks"&&(raw.copies==="separate"||raw.copies==="shared"))
    return {scope:"all decks",copies:raw.copies,...price};
  if(raw.scope!=="named cards"||(raw.purpose!=="cart"&&raw.purpose!=="pickup")||
    !Array.isArray(raw.wants)||!raw.wants.length||raw.wants.length>24)return;
  const wants:NonNullable<ShoppingDraft["wants"]>=[];
  for(const item of raw.wants){
    if(!object(item)||!text(item.title,160)||/[\r\n<>@]/.test(item.title)||
       typeof item.count!=="number"||!Number.isInteger(item.count)||item.count<1||item.count>99||
       typeof item.missing!=="boolean"||typeof item.matching!=="boolean")return;
    wants.push({title:item.title,count:item.count,missing:item.missing,matching:item.matching});
  }
  return {scope:"named cards",purpose:raw.purpose,wants,...price};
}
export function rememberShoppingDraft(memory:ConversationMemory,tools:ReadonlyArray<{
  type:string;cards:string[];scope?:string;quantity?:number;maxSubtotal?:number;from?:string;missing?:boolean;samePrinting?:boolean
}>):ConversationMemory{
  const shopping=tools.filter(t=>["shelfCart","cart","hold","resultHold","resultCart"].includes(t.type));
  if(!shopping.length)return memory;
  const first=shopping[0];
  const ceiling=Math.min(...shopping.map(t=>t.maxSubtotal??Infinity));
  const price=Number.isFinite(ceiling)?{ceilingCents:Math.round(100*ceiling)}:{};
  const next=first.type==="shelfCart"?{scope:"all decks",copies:first.from==="separate"?"separate":"shared",...price}
    :shopping.every(t=>t.type===first.type&&t.scope==="named")?{
      scope:"named cards",purpose:first.type==="hold"?"pickup":"cart",...price,
      wants:shopping.flatMap(t=>t.cards.map(title=>({title,count:t.quantity??1,missing:!!t.missing,matching:!!t.samePrinting})))
    }:undefined;
  return {...memory,shoppingDraft:readShoppingDraft(next)};
}
// Event identifiers stay inside the authenticated shop memory. A later reference
// must resolve to the same event even when the public schedule is reordered.
export type EventOrder={filter:string;ids:string[]};
function readEventOrder(raw:unknown):EventOrder|undefined{
  if(!object(raw)||!text(raw.filter,100)||!Array.isArray(raw.ids)||raw.ids.length>60||
    raw.ids.some(id=>!text(id,270)||/[\r\n<>]/.test(id)))return;
  return {filter:raw.filter,ids:raw.ids.slice()};
}
export type ConversationMemory = {eventOrder?:EventOrder;shoppingDraft?:ShoppingDraft;changes?:SuggestedChange[];messages:ConversationTurn[]; results?:ResultMemory; saved?:ResultMemory; notes?:string[]};
// Keep five recent turns verbatim. Carry the preceding five as brief,
 // role-separated context so an interruption does not erase the original task.
// Never mix two lists with the same commander. The account history still
// carries shopping, binder and store context. This deck's turns come from
// its own authenticated history, including after a rename or commander swap.
export function deckDialogue(account:ConversationTurn[],deck:ConversationTurn[]){
  const outside:ConversationTurn[]=[];
  let lastWasDeck=false;
  for(let i=0;i+1<account.length;i+=2){
    const user=account[i],answer=account[i+1];
    lastWasDeck=user.content.startsWith("[Deck · ");
    if(!lastWasDeck)outside.push(user,answer);
  }
  const shared=outside.slice(-Math.max(4,20-deck.length));
  const separate=deck.slice(-(20-shared.length));
  const history=lastWasDeck?[...shared,...separate]:[...separate,...shared];
  return {earlier:earlierDialogue(history),history:history.slice(-10)};
}

export function earlierDialogue(messages:ConversationTurn[]){
  return messages.slice(-20,-10).map(({role,content})=>({role,content:content.slice(0,role==="user"?340:220)}));
}
export function readEarlierDialogue(raw:unknown):ConversationTurn[]{
  if(!Array.isArray(raw)||raw.length>10||raw.length%2)return [];
  const turns:ConversationTurn[]=[];
  for(const item of raw){
    const role=turns.length%2?"assistant":"user";
    if(!object(item)||item.role!==role||!text(item.content,role==="user"?340:220))return [];
    turns.push({role,content:item.content});
  }
  return turns;
}
export const maxConversationBytes = 56000;
const object = (x:unknown):x is Record<string,unknown> => !!x && typeof x==="object" && !Array.isArray(x);
const text = (x:unknown,n:number):x is string => typeof x==="string" && x.length<=n && !!x.trim() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x);

// Only dialogue and card references cross page boundaries. Balances, purchase
// records, executable tool payloads and customer identifiers never belong here.
function printable(raw:unknown):ResultItem|undefined{
  if(!object(raw)||!text(raw.name,200)||typeof raw.id!=="string"||raw.id.length>128||/[\\/?#\s]/.test(raw.id))return;
  const item:ResultItem={id:raw.id,name:raw.name};
  for(const k of ["printedTitle","inventoryItemId","condition","finish","set","setName","number"] as const){
    const s=raw[k];
    if(s==null||s==="")continue;
    if(!text(s,240))return;
    item[k]=s;
  }
  if(raw.price!=null){
    if(typeof raw.price!=="number"||!Number.isFinite(raw.price)||raw.price<0)return;
    item.price=raw.price;
  }
  return item;
}
function restoreResults(raw:unknown):ResultMemory|undefined{
  if(!object(raw)||!Array.isArray(raw.rows)||!raw.rows.length||raw.rows.length>500)return;
  const rows:ResultItem[]=[];
  for(const x of raw.rows){
    const item=printable(x);
    if(!item)return;
    rows.push(item);
  }
  const m={source:raw.source,tag:raw.tag,searchQuery:raw.searchQuery,shown:raw.shown,remembered:raw.remembered,last:raw.last,rows} as ResultMemory;
  if(!Number.isSafeInteger(m.shown))return;
  const safe=readResultContext(resultContext(m));
  if(!safe||(raw.tag!=null&&!safe.subject)||(raw.last!=null&&!safe.last)||(raw.remembered!=null&&!safe.remembered))return;
  return {source:safe.source,shown:safe.shown,rows,...(safe.subject?{tag:safe.subject}:{}),...(safe.searchQuery?{searchQuery:safe.searchQuery}:{}),
    ...(raw.snapshot===true?{snapshot:true}:{}),...(safe.remembered?{remembered:safe.remembered}:{}),
    ...(safe.last?{last:JSON.parse(JSON.stringify(safe.last))}:{})};
}
export function readNotes(raw:unknown):string[]{
  return Array.isArray(raw)?Array.from(new Set(raw.filter((v):v is string=>text(v,300)))).slice(-12):[];
}
export function readConversationMemory(raw:unknown):ConversationMemory|undefined{
  if(!object(raw)||!Array.isArray(raw.messages)||raw.messages.length>20||raw.messages.length%2)return;
  const messages:ConversationTurn[]=[];
  for(const item of raw.messages){
    const role=messages.length%2?"assistant":"user";
    if(!object(item)||item.role!==role||!text(item.content,2000))return;
    messages.push({role,content:item.content});
  }
  const notes=readNotes(raw.notes);
  if(raw.notes!=null&&(!Array.isArray(raw.notes)||raw.notes.length!==notes.length))return;
  const results=raw.results==null?undefined:restoreResults(raw.results);
  if(raw.results!=null&&!results)return;
  const saved=raw.saved==null?undefined:restoreResults(raw.saved);
  if(raw.saved!=null&&(!saved||saved.rows.length>30||saved.rows.length!==saved.shown))return;
  const changes=readSuggestedChanges(raw.changes);
  const shoppingDraft=readShoppingDraft(raw.shoppingDraft);
  const eventOrder=readEventOrder(raw.eventOrder);
  const memory={messages,...(eventOrder?{eventOrder}:{}),...(shoppingDraft?{shoppingDraft}:{}),...(changes?{changes}:{}),...(saved?{saved}:{}),...(results?{results}:{}),...(notes.length?{notes}:{})};
  if(new TextEncoder().encode(JSON.stringify(memory)).length>maxConversationBytes)return;
  return memory;
}

export function withTurn(memory:ConversationMemory,question:string,reply:string,commander?:string,scope:"deck"|"shared"="shared"):ConversationMemory{
  const prefix=commander?"[Deck · "+commander.slice(0,140)+"] ":"";
  const messages:ConversationTurn[]=[...memory.messages.slice(-18),
    {role:"user",content:(prefix+question.trim()).slice(0,2000)},
    {role:"assistant",content:reply.trim().slice(0,1800)}];
  let notes=readNotes(memory.notes);
  let saved=memory.saved;
  // Persist the player's words for explicit preference requests. Never pin a
  // model-generated instruction, or reinterpret a bare number after a search.
  const preference=question.trim().match(/^(?:please\s+)?(?:remember|keep in mind|make a note|save as (?:a |my )?preference)(?:\s+that)?[,:]?\s+(.{1,270})$/i)?.[1];
  // Correct or remove a saved shopping cap without touching unrelated
  // style preferences, bookmarked prints, or one-off preview budgets.
  const savedCap=(s:string)=>/\b(?:order|purchase|shopping|cart|spending|buying|per-order)\b/i.test(s)&&
    /\b(?:limit|cap|budget|spend|maximum)\b/i.test(s)&&/(?:\$\s*\d|\d+\s*(?:dollars|bucks))/i.test(s);
  const forgetCap=/^(?:please )?(?:forget|clear|remove|unpin) (?:the |my )?(?:saved |usual |normal |regular )?(?:per-order|order|purchase|shopping|cart|spending|buying) (?:cap|budget|limit)[.! ]*$/i.test(question.trim());
  if(forgetCap||(preference&&!(commander&&/\b(?:this|the current) (?:list|deck|build|commander)\b/i.test(question))&&/^(?:i\b|my\b|we\b|our\b)/i.test(preference)&&savedCap(preference)))
    notes=notes.filter(n=>!savedCap(n));
  const deckOnly=/\b(?:this|the current) (?:list|deck|build|commander)\b/i.test(question);
  if(preference&&(scope!=="deck"||deckOnly)&&!(deckOnly&&commander)&&(/^(?:i\b|i['’]|my\b|we\b|our\b|for my\b)/i.test(preference)||(!commander&&deckOnly)))
    notes.push(preference);
  else if(!(commander&&deckOnly)&&/\b(?:remember|bookmark|favo[u]?rite|save (?:it|the|that|those|these|my))\b/i.test(question) &&
      !/\b(?:don['’]t|do not|never|forget|remove|unpin)\s+(?:remember|save|bookmark|favo[u]?rite)\b/i.test(question)){
    // Keep an explicitly chosen card name even after a later search replaces
    // the numbered results. This is a note, never a new cart or hold request.
    const results=memory.results;
    if(results?.remembered?.length){
      const rows=results.remembered.map(i=>results.rows[i-1]);
      saved={source:results.source,tag:results.tag,searchQuery:results.searchQuery,rows,shown:rows.length,snapshot:results.snapshot};
    }
    for(const position of results?.remembered??[]){
      const card=results?.rows[position-1];
      if(card)notes.push("Favorite card · "+(card.printedTitle?card.printedTitle+" ("+card.name+")":card.name));
    }
  }
  let shoppingDraft=memory.shoppingDraft;
  let results=memory.results;
  // Closing a review should retain the numbered list, but old quantities
  // and limits must not follow a subsequent, unrelated order.
  if(/^(?:please\s+)?(?:drop|cancel|discard|scratch|stop|forget|clear)\s+(?:that|the|my|this)\s+(?:(?:pickup|cart|hold|order|purchase|reservation|shopping|all[- ]decks?)\s+)*(?:plan|proposal|preview|request|draft)\b/i.test(question.trim())){
    shoppingDraft=undefined;
    if(results?.last)results={...results,last:undefined};
    if(saved?.last)saved={...saved,last:undefined};
  }
  const eventOrder=/\b(?:forget|clear|drop|cancel) (?:the |that |this )?(?:event|tournament|fnm|calendar)\b/i.test(question)?undefined:memory.eventOrder;
  return {...memory,eventOrder,shoppingDraft,results,saved,messages,notes:readNotes(notes)};
}

// Never silently renumber or truncate a large search. If it cannot travel,
// drop the whole set while retaining the dialogue and explicit preferences.
export function portableConversation(m:ConversationMemory){
  let messages=m.messages;
  let copy=readConversationMemory(m);
  while(!copy&&messages.length>2){
    messages=messages.slice(2);
    copy=readConversationMemory({...m,messages});
  }
  return copy??readConversationMemory({messages:m.messages,notes:m.notes,eventOrder:m.eventOrder,shoppingDraft:m.shoppingDraft,saved:m.saved,changes:m.changes})??{messages:[]};
}
