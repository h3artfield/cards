import type { Piece } from "./workshop";
import type { GoldenCatalogOracleCard } from "../deck-builder/golden-catalog/schemas";

export function printedCardColors(c:GoldenCatalogOracleCard){
  if(["transform","modal_dfc","adventure"].includes(c.layout??""))
    return c.cardFaces?.[0]?.colors??c.colors;
  return c.colors;
}

const order = ["W", "U", "B", "R", "G"];
const basics: Record<string,string> = {plains:"W", island:"U", swamp:"B", mountain:"R", forest:"G"};
type Row = Pick<Piece, "name"|"isCommander"|"quantity"|"land"|"manaCost"|"printedColors"|"produces"|"colorIdentity"|"typeLine"|"unknown">;
export type SmokeShare = { color:string; share:number };

// One physical copy, one share. Printed color describes spells, even when
// their activated abilities have a different identity. A colorless mana
// source or land instead contributes the colors it can produce in the deck.
export function deckSmoke(cards:readonly Row[], allowed:readonly string[]):SmokeShare[]{
  const palette=order.filter(c=>allowed.includes(c));
  const weights=new Map<string,number>();
  let copies=0, resolved=0;
  for(const c of cards){
    if(c.isCommander||!Number.isFinite(c.quantity)||c.quantity<=0)continue;
    copies+=c.quantity;
    const basic=basics[c.name.toLowerCase().replace(/^snow-covered /,"")];
    const symbols=(c.manaCost??"").match(/[WUBRG]/g)??[];
    const printed=c.printedColors??symbols;
    let colors=c.land?[]:order.filter(k=>printed.includes(k));
    if(!colors.length){
      const sources=basic?[basic]:c.produces;
      if(sources?.length)colors=(basic?order:palette).filter(k=>sources.includes(k));
      else if(c.land||(!c.printedColors&&!c.manaCost))colors=order.filter(k=>c.colorIdentity?.includes(k));
    }
    if(colors.length||c.printedColors||c.manaCost||(c.typeLine&&!c.unknown))resolved+=c.quantity;
    for(const k of colors)weights.set(k,(weights.get(k)??0)+c.quantity/colors.length);
  }
  const total=[...weights.values()].reduce((sum,w)=>sum+w,0);
  if(total)return order.filter(k=>weights.has(k)).map(color=>({color,share:weights.get(color)!/total}));
  // Empty drafts have no balance yet. A genuinely colorless library stays silver.
  if((!copies||!resolved)&&palette.length)return palette.map(color=>({color,share:1/palette.length}));
  return [{color:"C",share:1}];
}

// Largest remainders keep the displayed tenths at exactly 100%. The shader
// always uses the original shares so rounding cannot remove a splash.
export function smokePercentages(mix:readonly SmokeShare[]){
  const tenths=mix.map(m=>Math.floor(m.share*1000));
  const missing=1000-tenths.reduce((n,x)=>n+x,0);
  const order=mix.map((m,i)=>({i,remainder:m.share*1000-tenths[i]}))
    .sort((a,b)=>b.remainder-a.remainder);
  for(const {i} of order.slice(0,missing))tenths[i]++;
  return tenths.map(x=>x/10);
}

// Bound local drift by the smaller adjoining share. The outer edges stay fixed.
export function smokeSeams(mix:readonly SmokeShare[]){
  let edge=0;
  return mix.map(({share},i)=>{
    edge+=share;
    return [edge,Math.min(share,mix[i+1]?.share??0)];
  });
}
