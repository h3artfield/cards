import {findPatterns} from "./fit-patterns";
import {assessFit} from "./fit-assessment";
import {exactPrint,fitLens,optionsFor,themesFor,type Brief,type PrintMap} from "./deck-fit";
import type {FitPrint} from "./fit-brief";
import type {Piece,diagnose} from "./workshop";
import type {DeckCardPrintingV1} from "./types-v1";

export function printChoices(card:Piece,prints:PrintMap){
  const current=prints.chosen?.get(card.name)?.scryfallId;
  const present=exactPrint(card,prints);
  const unique=new Set<string>();
  return optionsFor(card,prints).filter(p=>p.id!==current&&p.image)
    .sort((a,b)=>Number(b.art)+Number(b.edition)-Number(a.art)-Number(a.edition)||Number(b.tagged??false)-Number(a.tagged??false)||Number(b.visualMatch??false)-Number(a.visualMatch??false)
       ||Number(b.language==="en")-Number(a.language==="en")
       ||(a.usd??Infinity)-(b.usd??Infinity)||a.id.localeCompare(b.id))
    .filter(p=>{
      const key=p.edition?p.set+"-"+(p.illustration??p.id):p.illustration??p.id;
      if(unique.has(key)||!p.edition&&!!p.illustration&&p.illustration===present?.illustration)return false;
      unique.add(key);return true;
    });
}
export const choicePrinting=(p:FitPrint):DeckCardPrintingV1=>({
  scryfallId:p.id,setCode:p.set,collectorNumber:p.number,language:p.language,
  imageNormal:p.image,setName:p.setName,...(p.artist?{artist:p.artist}:{})
});

export function fitCoachEvidence(cards:Piece[],pool:Piece[],brief:Brief|null,prints:PrintMap,report:ReturnType<typeof diagnose>,suggestion?:Brief){
  const inferred=themesFor(cards);
  const intent=brief??suggestion??inferred.initial;
  const lens=fitLens(cards,intent,prints);
  const review=assessFit(cards,lens,report,true);
  const {summary,table,rows}=review;
  const choices=rows.filter(r=>r.card.name&&!r.card.unknown)
    .sort((a,b)=>a.grade-b.grade||b.specific.length-a.specific.length)
    .flatMap(r=>{
      const p=printChoices(r.card,prints)[0];if(!p)return [];
      const reason=[p.visualMatch?"Visual suggestion · "+[p.vision?.motif,p.vision?.palette,p.vision?.style].filter(Boolean).join(", "):p.art?"Art tag: "+intent.art:intent.mode==="artist"?"Same illustrator":"Edition: "+p.set,p.artist?"Artist: "+p.artist:"",
        r.specific[0]?.reason||r.roles.join(", ")].filter(Boolean).join(" · ").slice(0,225);
      return [{name:r.card.name,set:p.set,number:p.number,id:p.id,language:p.language,image:p.image,
        setName:p.setName,art:p.art,reason}];
    }).slice(0,6);
  const visual=prints.visual;
  const observations=visual?.read.filter(r=>!!r.motif||!!r.style).slice(0,10)
    .map(r=>[r.name,r.set+" #"+r.number,r.palette,r.style,r.motif&&("possible "+r.motif)].filter(Boolean).join(" · "));
  if(visual)for(const {to} of visual.echoes.slice(0,3)){
    if(choices.some(p=>p.name===to.name))continue;
    choices.push({name:to.name,set:to.set,number:to.number,id:to.id,language:to.language,image:to.image,setName:to.setName,art:false,
      reason:["Closer to the commander illustration",to.vision?.palette,to.vision?.style,to.artist].filter(Boolean).join(" · ")});
  }
  return {observations,patterns:findPatterns(cards,prints.artists).slice(0,8).map(g=>({name:g.name,kind:g.kind,count:g.cards.length,examples:g.cards.slice(0,3)})),theme:lens.label,confirmed:!!brief,score:brief?summary.score:null,provisional:summary.provisional,
    why:brief||suggestion?[intent.mode,intent.terms,intent.art,intent.style,intent.sets].filter(Boolean).join(" · "):inferred.why,
    table:report.target,links:rows.filter(r=>r.direct.length&&!r.card.isCommander).slice(0,5).map(r=>({from:r.card.name,to:r.direct[0].partner,reason:r.direct[0].reason})),withoutCommander:summary.independent,interaction:table.interaction,
    finish:table.sequence||table.line,partial:!!prints.partial&&!!(intent.art||intent.sets||intent.mode==="artist"),
    printingChoices:choices,
    candidates:pool.filter(c=>lens.grade(c)===1&&!c.unknown).slice(0,6).map(c=>c.name),
    unresolved:cards.filter(c=>c.unknown).map(c=>({name:c.name,suggestion:c.correction?.name})).slice(0,5)};
}
