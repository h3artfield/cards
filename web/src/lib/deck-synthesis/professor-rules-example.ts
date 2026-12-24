import type {ClosePlan} from "./professor-close-check";
import { commanderDemands } from "./professor-engine-evidence";

type Printed={name:string;manaCost?:string|null;typeLine?:string|null;oracleText?:string|null};
const word=(n:string)=>({one:1,two:2,three:3,four:4,five:5}[n.toLowerCase()]??Number(n))||0;

// Resolve a small supported state. All prices, opening dates and draw order
// are outside this calculation. Fall through for unsupported rules text.
export function rulesExample(cards:Printed[]): ClosePlan|undefined{
 const [leader,...others]=cards.map(c=>({...c,typeLine:c.typeLine??"",oracleText:c.oracleText??""}));
 if(!leader)return;
 // A board of same-type tokens gives a quadratic attack trigger. Require
 // uncomplicated token creation so no unrelated X or conditional rider enters.
 const anthem=[leader,...others].find(c=>/whenever a creature you control attacks, it gets \+1\/\+0 until end of turn for each other attacking creature that shares a creature type with it\./i.test(c.oracleText));
 const doubles=/if a creature attacking causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time/i.test(leader.oracleText);
 if(anthem && (doubles||anthem===leader)){
   for(const card of others){
     const creates=card.oracleText.trim().match(/^Create X (\d+)\/(\d+) ([A-Za-z ,]+) creature tokens\.$/i);
     if(!creates||!/(?:Instant|Sorcery)/.test(card.typeLine)||+creates[2]<1||!card.manaCost?.includes("{X}"))continue;
     const count=5,base=+creates[1],times=doubles?2:1;
     const amount=base+(count-1)*times;
     return {metric:"damage",starting:[40,40,40],
       setup:"Example across two of your turns. Start with "+[...new Set([leader.name,anthem.name])].join(" and ")+" on the battlefield. Pay "+card.manaCost+" with X = "+count+" for "+card.name+". Keep the "+creates[1]+"/"+creates[2]+" "+creates[3]+" tokens until your next turn. Attack one opponent with all five. Each has four other attackers sharing a type, so its unblocked power is "+base+" + 4 × "+times+" = "+amount+". No other attackers, blockers or modifiers are assumed.",
       waves:[{label:"Next combat",turn:2,effects:[{source:card.name,kind:"token",amount,available:count,scope:"single",distribution:[count,0,0],since:1}]}],
       window:"Remove an enabler before attackers are declared. Once on the stack, the triggers remain even if their source leaves. Losing an attacker before resolution also reduces the bonus for the others."};
   }
 }
 const plays=leader.oracleText.match(/you may play (an|one|two|three) additional lands? on each of your turns\./i);
 if(plays){
   const count=1+(plays[1].toLowerCase()==="an"?1:word(plays[1]));
   const makers=others.flatMap(c=>{
     const match=c.oracleText.match(/whenever a land you control enters, create a (\d+)\/(\d+) ([A-Za-z ,]+) creature token\.(?:$|\n)/i);
     return match&&+match[1]>0&&+match[2]>0?[{name:c.name,amount:+match[1],token:match.slice(1,3).join("/")+" "+match[3]}]:[];
   }).sort((a,b)=>b.amount-a.amount);
   const best=makers[0];
   if(best)return {metric:"damage",starting:[40,40,40],
     setup:"Two of your turns, starting after setup. Keep "+leader.name+" and "+best.name+" in play with "+count+" ordinary lands in hand. Play each on the first turn and resolve one "+best.token+" token per entry. Leave them in play through your next untap. Attack only with these tokens, all unblocked, at seat A. Assume no extra triggers or power changes.",
     waves:[{label:"First attack with the new tokens",turn:2,effects:[{kind:"token",source:best.name,since:1,amount:best.amount,available:count,scope:"single",distribution:[count,0,0]}]}],
     window:"Remove the landfall permanent before further entries to stop new triggers. A sweeper before combat removes the tokens. Without the additional land plays, a normal single land play produces just one token."};
 }
 const counted=commanderDemands(leader).find(d=>/number of /i.test(d.event));
 const multiplier=leader.oracleText.match(/whenever a land you control enters, any number of target players each mill X cards, where X is (twice |three times )?the number of [^.]+ you control\./i);
 if(!multiplier||!counted)return;
 const contributors=others.flatMap(c=>{
   if(!counted.accepts(c))return [];
   const text=c.oracleText.match(/whenever a land you control enters, (each opponent|target player|target opponent) mills? (\d+|one|two|three|four|five) cards?\./i);
   return text?[{name:c.name,each:text[1].toLowerCase()==="each opponent",amount:word(text[2])}]:[];
 }).slice(0,2);
 const bodies=Number(counted.accepts(leader))+contributors.length;
 if(!bodies)return;
 const amount=bodies*(multiplier[1]?.toLowerCase().startsWith("twice")?2:multiplier[1]?3:1);
 // Only use simple, untapped fetches with an actual basic named in the list.
 const basics=others.filter(c=>/Basic Land/.test(c.typeLine));
 const fetch=others.find(c=>/Land/.test(c.typeLine)&&!/\benters tapped\b/i.test(c.oracleText)&&
    /\{T\}, (?:Pay 1 life, )?Sacrifice this land: Search your library for (?:an? )?[^.]*card, put it onto the battlefield/i.test(c.oracleText)
    &&basics.some(b=>/\bbasic land card/i.test(c.oracleText)||c.oracleText.includes(b.name)));
 const hits=[{name:leader.name,amount,each:true},...contributors];
 const event=(label:string)=>({label,effects:hits.map(h=>({source:h.name,amount:h.amount,available:1,
   scope:h.each?"each" as const:"single" as const,distribution:h.each?[]:[1,0,0],kind:"ability" as const}))});
 return {metric:"mill",starting:[80,80,80],
   setup:"Start with "+hits.map(h=>h.name).join(" + ")+" on the battlefield and a land play left. "+
    (fetch?"Play "+fetch.name+". Resolve the first triggers. Then pay the activation cost, sacrifice it and find a legal basic still in the library.":"Play one land and resolve its triggers.")+
    " Choose all three legal opponents for each multi-target trigger. Aim any single-target triggers at seat A. Count "+bodies+" qualifying creatures at resolution. No other effects are active.",
   waves:[event("Land played"),...(fetch?[event("Search succeeds")]:[])],
   window:"Remove the commander before the next land enters to prevent its next trigger. Existing triggers stay on the stack. Recount qualifying creatures at resolution. A failed search gives no second land entry."};
}
