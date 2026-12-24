import {manaChange,manaTrial,type ManaCard} from "./mana-health";
import {deckCommandersV1,type EditableDeckV1} from "./types-v1";
import type {ThemeCard} from "./retheme";
import type {Tool} from "./assistant-tools";

// Give planning and independent review the same evidence. Never infer mana
// production from a card's color identity or from the background blend.
export function coachMana(deck:EditableDeckV1,pool:ThemeCard[],tools:Tool[]=[]){
  const byName=new Map(pool.map(c=>[c.name,c]));
  function piece(name:string,quantity=1,isCommander=false):ManaCard{
    const row=byName.get(name);
    return {name,quantity,isCommander,land:/\bLand\b/.test(row?.types??""),mv:row?.mv??null,
      typeLine:row?.types??"",oracleText:row?.text??"",manaCost:row?.cost,produces:row?.produces,
      colorIdentity:row?.ci,unknown:!row,landType:row?.landType,landText:row?.landText,flexLand:!!row?.landType};
  }
  const cards=[...deckCommandersV1(deck).map(c=>piece(c.name,1,true)),
    ...deck.cards.filter(c=>c.board==="mainboard").map(c=>piece(c.name,c.copies))];
  const evaluate=()=>manaTrial(cards,1600);
  const original=evaluate();
  if(!original.reliable)return {incomplete:true};
  const summarize=(m:typeof original)=>({landOptions:m.lands,delayedOrConditional:m.tapped,fetches:m.fetches,
    deadFetches:m.deadFetches,ramp:m.ramp,commanderTurn:m.turn,estimatedReadyPct:m.commander,
    colors:m.rows.map(({color,direct,fetch,demand,untapped})=>({color,direct,fetch,demand,untapped}))});
  let before=original;
  const changes=[];
  for(const t of tools){
    if(t.type!=="swap"&&t.type!=="add")continue;
    const incoming=t.cards.at(-1);
    if(!incoming||!byName.has(incoming))return {incomplete:true};
    if(t.type==="swap"){
      const i=cards.findIndex(c=>!c.isCommander&&c.name===t.cards[0]);
      if(i<0)return {incomplete:true};
      const cut=cards[i];
      cards.splice(i,1,piece(incoming),...(cut.quantity>1?[{...cut,quantity:cut.quantity-1}]:[]));
    }else cards.push(piece(incoming));
    const after=evaluate();
    changes.push({cards:t.cards,warning:manaChange(before,after).risk,after:summarize(after)});
    before=after;
  }
  return {initial:summarize(original),changes,assumptions:"First commander at printed cost in 1,600 sampled multiplayer openers, one draw each turn, no mulligans. Supported ramp, tapped lands and matching fetch targets. Conditional abilities may be omitted. Timing estimates only. Direct and fetch counts can overlap across colors."};
}
