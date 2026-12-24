import {artistName,engineMatch} from "./fit-patterns";
import {variants,familyFor} from "../semantic-visualization/creature-language";
import {assessFit} from "./fit-assessment";
import {discoverTheme} from "./theme-discovery";
import { diagnose, type Piece, type Plan } from "./workshop";
import {manaHealth,manaChange} from "./mana-health";
import {hasRecoveryTarget, protectCuts} from "./swap-guards";
import type { EditableDeckV1 } from "./types-v1";

import {setCodes, type Brief, type PrintIndex, type FitPrint, type VisualReport, parseBrief} from "./fit-brief";
export {setCodes,validSets,parseBrief,type Brief} from "./fit-brief";
import type {DeckCardPrintingV1} from "./types-v1";

export type PrintMap=ReadonlyMap<string,string>&{
  visual?:VisualReport; artists?:Map<string,string>; shown?:Map<string,string>; chosen?:Map<string,DeckCardPrintingV1>; options?:Map<string,FitPrint[]>; partial?:boolean;
};
export function withVision(index:PrintIndex|undefined,visual:VisualReport|undefined,brief:Brief|null):PrintIndex|undefined{
  if(!visual?.model)return index;
  const hits=new Map(visual.hits.map(p=>[p.id,p]));
  for(const hit of index?.hits??[]){
    const v=hits.get(hit.id);
    hits.set(hit.id,v?{...v,...hit,tagged:hit.art}:hit);
  }
  const partial=brief?.mode==="palette"||brief?.mode==="style"?visual.read.length<visual.requested:!!index?.partial;
  return {hits:[...hits.values()],partial,noArtHits:index?.noArtHits&&!visual.hits.length};
}
export function selectedSets(deck:Pick<EditableDeckV1,"commander"|"partner"|"cards">,index?:PrintIndex):PrintMap{
  const chosen=new Map<string,DeckCardPrintingV1>(), options=new Map<string,FitPrint[]>();
  const sets=new Map<string,string>();
  for(const row of [deck.commander,deck.partner,...deck.cards.filter(c=>c.board==="mainboard")]){
    if(row?.printing?.setCode){sets.set(row.name,row.printing.setCode.toUpperCase());chosen.set(row.name,row.printing)}
  }
  for(const hit of index?.hits??[]){
    const list=options.get(hit.name)??[];
    list.push(hit);
    options.set(hit.name,list);
  }
  return Object.assign(sets,{chosen,options,partial:!index||index.partial||!!index.noArtHits});
}
export function optionsFor(c:Piece,prints?:PrintMap){
  return (prints?.options?.get(c.name)??[]).filter(hit=>!c.oracleId||!hit.oracleId||hit.oracleId===c.oracleId);
}
export function exactPrint(c:Piece,prints?:PrintMap){
  const pick=prints?.chosen?.get(c.name);
  return pick&&optionsFor(c,prints).find(hit=>hit.id===pick.scryfallId&&hit.number===pick.collectorNumber&&hit.set.toUpperCase()===pick.setCode.toUpperCase());
}
export function readBrief(key:string){
  try{return parseBrief(localStorage.getItem(key))}catch{return null}
}
const words = (s: string) => s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const normalize = (s: string) => words(s).join(" ");
const subtypes = (c: Piece) => c.typeLine.split(" // ")[0].split("—")[1]?.trim().split(/\s+/) ?? [];
const creature = (c: Piece) => /\bCreature\b/.test(c.typeLine.split(" // ")[0]);
export const themesFor=discoverTheme;

// A measure of the chosen brief's presence. Freeze the inferred strategy for both
// lists so that a proposed change can't improve its own grade by changing the goal.
export function fitLens(cards: Piece[], brief: Brief, prints?:PrintMap) {
  const {theme} = themesFor(cards);
  const terms = [...new Set(brief.terms.split(",").flatMap(t=>brief.mode==="type"?familyFor(t)?.types??[t]:[t]).map(normalize).filter(Boolean))];
  const relatedWords=new Set(terms.flatMap(variants));
  const familyTheme=brief.mode==="type"&&brief.terms.split(",").some(t=>familyFor(t));
  const codes=setCodes(brief.sets);
  const label = brief.title||[brief.mode==="plan"?theme.themes.join(" · "):brief.terms,brief.art,...codes].filter(Boolean).join(" · ");
  const active = codes.length>0||!!brief.art||(brief.mode==="plan" ? !!theme.themes.length : !!terms.length);
  const related=(brief.related??"").split(",").map(normalize).filter(Boolean);
  function artLevel(c:Piece){
    if(!brief.art)return 0;
    const p=exactPrint(c,prints);
    if(!p?.art)return 0;
    const review=prints?.chosen?.get(c.name)?.fitArt;
    // A Tagger hit alone cannot establish prominence.
    if(review?.tags!==brief.art)return p.visualMatch&&!p.tagged?0:.5;
    return review.level==="subject"?1:review.level==="detail" ? .5:0;
  }
  const art=(c:Piece)=>artLevel(c)>0;
  const phrase=(c:Piece,terms:string[])=>{
    const line=" "+normalize(c.name+" "+c.typeLine+" "+c.oracleText)+" ";
    return terms.some(t=>line.includes(" "+t+" "));
  };
  const edition=(c:Piece)=>codes.includes(prints?.get(c.name)??"");
  function grade(c: Piece) {
    if (c.unknown || !active) return null;
    if(brief.mode==="palette"||brief.mode==="style"){
      const v=exactPrint(c,prints)?.vision;
      if(!v)return 0;
      return (brief.mode==="palette"?v.palette.split(" & ")[0]:v.style)===brief.terms?1:0;
    }
    if(brief.mode==="artist"){
      const name=prints?.chosen?.get(c.name)?.artist??exactPrint(c,prints)?.artist;
      return name&&artistName(name)===artistName(brief.terms)?1:0;
    }
    if(brief.mode==="engine")return engineMatch(brief.terms,c)?1:0;
    if (edition(c)||artLevel(c)===1) return 1;
    const secondary=(art(c)||(related.length&&phrase(c,related))) ? .5:0;
    if (brief.mode==="edition"||brief.mode==="art")return secondary;
    if (brief.mode==="type") {
      if (creature(c) && subtypes(c).some(t => variants(normalize(t)).some(word=>terms.includes(word)))) return 1;
      // Mechanical support is interesting, but doesn't prove a visual match.
      // A rules wildcard supplies creature types in play, never art.
      if(familyTheme)return secondary;
      const rules=words(c.oracleText);
      if (/(?:^|\n)Changeling\b/i.test(c.oracleText)||rules.some(w=>relatedWords.has(w)||variants(w).some(t=>terms.includes(t)))) return .5;
      return secondary;
    }
    if (brief.mode==="plan") return theme.fit(c) ? 1 : secondary;
    return phrase(c,terms)?1:secondary;
  }
  function read(list: Piece[]) {
    let direct=0, adjacent=0, total=0, selected=0, editions=0, illustrated=0, unresolved=0;
    for(const c of list){
      const g=grade(c);
      if(prints?.has(c.name))selected+=c.quantity;
      if(edition(c))editions+=c.quantity;
      if(art(c))illustrated+=c.quantity;
      // An exhaustive public index can rule out a matching alternative.
      // Never ask the player to pick 100 prints when only a few can help.
      if(g!==1&&(brief.art||codes.length||brief.mode==="artist"||brief.mode==="palette"||brief.mode==="style")){
        const missing=!prints?.has(c.name);
        const pending=prints?.partial!==false;
        if(missing?(!brief.selectedOnly&&(pending||optionsFor(c,prints).length>0)):(pending&&(!!brief.art||brief.mode==="artist"||brief.mode==="style"||brief.mode==="palette")))unresolved+=c.quantity;
      }
      total+=c.quantity;
      if(g===1)direct+=c.quantity;
      if(g===.5)adjacent+=c.quantity;
    }
    const ready=total===100 && active && list.some(c=>c.isCommander) &&
      !list.some(c=>c.unknown||!Number.isInteger(c.quantity)||c.quantity<1);
    // One point per confirmed slot. No guessed multipliers for quality,
    // adjacent themes, or missing art. Until all editions are chosen this
    // is a lower bound, so don't publish it as a final score.
    return {total,direct,adjacent,selected,editions,illustrated,unresolved,score:ready&&!unresolved?direct:null};
  }
  return {label,active,grade,read,edition,art,artLevel,strict:brief.mode==="palette"||brief.mode==="style"||brief.mode==="artist"||brief.mode==="art"||brief.mode==="edition"};
}

export function deckFit(cards:Piece[],brief?:Brief|null,prints?:PrintMap,report?:Parameters<typeof assessFit>[2],suggestion?:Brief){
  const lens=fitLens(cards,brief??suggestion??themesFor(cards).initial,prints);
  const read=lens.read(cards);
  const detail=report?assessFit(cards,lens,report,!!brief).summary:null;
  return {...read,score:detail?detail.score:null,detail,label:lens.label,confirmed:!!brief};
}
export type DeckFit = ReturnType<typeof deckFit>;

// Group by supporting card and DISTINCT matches. Duplicate edges for the
// same interaction must not turn one partner into several votes.
export function themeSupports(cards:Piece[], lens:ReturnType<typeof fitLens>,
  links:ReadonlyArray<{from:string;to:string;reason:string}>){
  const direct=new Set(cards.filter(c=>lens.grade(c)===1).map(c=>c.name));
  const groups=new Map<string,Map<string,string>>();
  for(const {from,to,reason} of links){
    if(direct.has(from)===direct.has(to))continue;
    const [helper,match]=direct.has(from)?[to,from]:[from,to];
    if(!groups.has(helper))groups.set(helper,new Map());
    groups.get(helper)!.set(match,reason);
  }
  return cards.filter(c=>groups.has(c.name)).map(c=>{
    const pairs=[...groups.get(c.name)!];
    return {card:c,count:pairs.length,example:pairs[0][0],reason:pairs[0][1]};
  }).sort((a,b)=>b.count-a.count);
}

export type Swap = Plan & {out:Piece};
// Availability of a fitting edition can rank a prospective addition, but does
// not imply the player has chosen it. The actual deck grade remains unchanged.
export function prospectiveFit(c:Piece,lens:ReturnType<typeof fitLens>,prints?:PrintMap){
  const grade=lens.grade(c)??0;
  if(grade===1||c.bench||c.unknown)return grade;
  const options=optionsFor(c,prints);
  return Math.max(grade,options.some(p=>p.language==="en"&&p.oracleId===c.oracleId&&p.image)?0.5:0);
}
export function discoveryQueue(cards: Piece[], plans: Plan[], brief: Brief, locked: string[],prints?:PrintMap,target:import("./workshop").Target=3,pairs:string[][]|null=null) {
  const lens=fitLens(cards,brief,prints), seen=new Set<string>();
  // A remembered, focused or role-specific plan is not automatic approval
  // to cut an engine. Verify the current copy and its actual Oracle text.
  const protect=protectCuts(cards,target);
  const present=new Map(cards.map(c=>[c.key,c]));
  const eligible:Swap[]=plans.flatMap(p=>{
    const out=p.out&&present.get(p.out.key);
    if(!out || out.name!==p.out?.name || out.unknown || out.isCommander || out.quantity!==1 ||
      p.add.unknown || p.add.isCommander || p.add.quantity!==1 || locked.includes(out.name) ||
      protect(out,p.add) || !hasRecoveryTarget(p.add,cards,out) ||
      cards.some(c=>c.name===p.add.name || (!!p.add.oracleId && c.oracleId===p.add.oracleId)))return [];
    return [{...p,out}];
  });
  // Never trade away a stronger theme match for a weaker one in discovery.
  // Compare actual matching copies, so cutting an unrelated creature alone is no gain.
  const gain=(p:Swap)=>(lens.grade(p.add)??0)-(lens.grade(p.out)??0);
  const rank=(p:Swap)=>prospectiveFit(p.add,lens,prints)-(lens.grade(p.out)??0);
  const baseline=lens.read(cards).score;
  const ranked=eligible.filter(p=>{
    if(gain(p)<0)return false;
    if(brief.mode==="type" && !creature(p.out) && creature(p.add) && !lens.grade(p.add))return false;
    if(brief.art||brief.sets)return true; // A new card needs a printing. Preserve known matches above.
    if(baseline==null)return true;
    const next=lens.read(cards.map(c=>c.key===p.out.key?p.add:c)).score;
    return next!=null && next>=baseline;
  }).sort((a,b)=>(target>=4?b.weight-a.weight:0)||rank(b)-rank(a)||gain(b)-gain(a)||(lens.grade(b.add)??0)-(lens.grade(a.add)??0)||b.weight-a.weight);
  // Lead with distinct decisions. Offer at most one alternative per outgoing card.
  const first:Swap[]=[], alternatives:Swap[]=[];
  const cuts=new Map<string,number>();
  const sourceCheck=manaHealth(cards);
  const original=ranked.length&&cards.reduce((n,c)=>n+c.quantity,0)===100?diagnose(cards,target,pairs):null;
  const before=original?assessFit(cards,lens,original,true).summary:null;
  // An on-entry ability on a copied creature can resolve twice. A card
  // making unrelated tokens must not qualify just by matching "tokens".
  const copyEngines=cards.filter(c=>c.isCommander && /enters[^.\n]*create [^.\n]*token[^.\n]*copy/i.test(c.oracleText));
  const checked=new Set<string>();
  for(const p of ranked){
    const count=cuts.get(p.out.key)??0;
    if(manaChange(sourceCheck,manaHealth(cards.map(c=>c.key===p.out.key?p.add:c))).risk)continue;
    if(seen.has(p.add.name)||count>=2)continue;
    if(original&&before){
      const key=p.out.key+"|"+p.add.key;
      if(checked.has(key))continue;
      checked.add(key);
      const list=cards.map(c=>c.key===p.out.key?p.add:c);
      const check=diagnose(list,target,pairs);
      if(/\bCreature\b/.test(p.out.typeLine) && /\bwhen [^.\n]* enters,/i.test(p.out.oracleText) &&
        copyEngines.some(leader=>original.links.some(l=>l.from===p.out.name && l.to===leader.name) &&
          !check.links.some(l=>(l.from===p.add.name && l.to===leader.name) || (l.from===leader.name && l.to===p.add.name))))continue;
      if(check.conflicts.some(note=>!original.conflicts.includes(note)))continue;
      if(check.mana.some(m=>m.sources===0&&p.add.manaCost?.includes("{"+m.color+"}")))continue;
      const score=assessFit(list,lens,check,true).summary;
      // Each automatic offer needs positive evidence beyond candidate popularity.
      // A faster curve by itself can be a downgrade if the old card did a job.
      if((check.score??0)<(original.score??0)||score.linked<before.linked||
        (check.third??0)<(original.third??0))continue;
      if((score.provisional??0)<=(before.provisional??0)&&score.play<=before.play&&
        score.theme<=before.theme&&(check.score??0)<=(original.score??0)&&score.linked<=before.linked)continue;
      // A frozen brief prevents moving the goalposts. The second pass catches
      // a mechanical theme which would drift after actually saving the swap.
      if(score.play<before.play||score.theme<before.theme||
        (score.provisional??-1)<(before.provisional??-1))continue;
      if(brief.mode==="plan"){
        const live=assessFit(list,fitLens(list,brief,prints),check,true).summary;
        if((live.provisional??-1)<(before.provisional??-1)||live.theme<before.theme)continue;
      }
      if(first.length>=12)break;
    }
    seen.add(p.add.name);
    cuts.set(p.out.key,count+1);
    (count ? alternatives : first).push(p);
  }
  return [...first,...alternatives].slice(0,12);
}
