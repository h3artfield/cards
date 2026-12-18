import {profile, type Story} from "./compositions";
import type {DeckLink, DeckMapCard} from "./deck-links";

export const hellkite = "Utvara Hellkite", scourge = "Scourge of Valkas";
export function dragonOutcomes(attacks: number, initial: number) {
  const total = attacks * initial + attacks * (attacks+1)/2;
  return [
    {name:scourge, effect:total+" damage", reason:"Each Dragon deals damage equal to the current Dragon count. Resolve each hit before making the next token."},
    {name:"Dragon Tempest", effect:total+" damage",reason:"Every new Dragon deals damage equal to the Dragon count. The flying tokens also gain haste, but attackers were already declared."},
    {name:"Terror of the Peaks", effect:6*attacks+" damage",reason:"Terror checks the entering creature’s power. Each unmodified 6/6 means six damage, regardless of how many Dragons you control."},
    {name:"Ganax, Astral Hunter",effect:"+"+attacks+" Treasure",reason:"Each Dragon entering gives you a Treasure. Spend that mana on protection before you move to blockers."},
    {name:"Temur Ascendancy",effect:"Draw up to "+attacks,reason:"Each 6/6 clears the four-power threshold for an optional draw. These cards are available before blockers."},
  ];
}

export type Branch = {name:string; effect:string; reason:string; incoming?:boolean};
export function branches(cards:DeckMapCard[],links:DeckLink[],origin:string):Branch[]{
  const nodes = new Map(cards.map(c=>[c.name,c]));
  const from = nodes.get(origin);
  if(!from)return [];
  const facts = profile(from);
  const result = new Map<string,Branch>();
  for(const card of cards){
    if(card.name===origin)continue;
    const next = profile(card);
    const hit = Array.from(facts.makes).find(signal=>next.uses.has(signal) && (signal!=="counter placement"||facts.canTargetOther));
    if(!hit)continue;
    const clause = card.oracleText.split("\n").find(s=>/^whenever /i.test(s)&&profile({...card,oracleText:s}).uses.has(hit))??"";
    result.set(card.name,{name:card.name,effect:hit,reason:origin+" can supply "+hit+" for "+card.name+". "+clause});
  }
  for(const edge of links){
    if(edge.from!==origin && edge.to!==origin)continue;
    const incoming=edge.to===origin;
    const name=incoming?edge.from:edge.to;
    if(!nodes.has(name)||result.has(name))continue;
    result.set(name,{name,incoming,effect:incoming?"Feeds in":"Payoff",reason:edge.from+" → "+edge.to+". "+edge.reason+"."});
  }
  return [...result.values()].sort((a,b)=>Number(!!a.incoming)-Number(!!b.incoming));
}
export function fallbackPlays(routes: Story[], unavailable: string){
  return routes.filter(s=>!s.names.includes(unavailable) && ["Win line","Table line","Forge replay","Inferred"].includes(s.source));
}
