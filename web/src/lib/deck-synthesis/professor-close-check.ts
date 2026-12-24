// Compute totals from individual effects. The model proposes the board and
// assignment. Only checked, per-seat arithmetic reaches the result panel.
export type ClosePlan={
 metric:"damage"|"mill"|"other";
 setup:string;
 window:string;
 starting:number[];
 waves:{label:string;turn?:number;effects:{source:string;kind?:"attack"|"token"|"ability";since?:number;animatedBy?:string;animatedTurn?:number;hasteFrom?:string;usedForMana?:boolean;amount:number;available:number;distribution:number[];scope:"each"|"single"}[]}[];
};
const integer={type:"integer"},text={type:"string"};
const row=(properties:Record<string,unknown>)=>({type:"object",properties,required:Object.keys(properties),additionalProperties:false});
const vector={type:"array",items:integer};
export const closePlanSchema=row({
 metric:{type:"string",enum:["damage","mill","other"]},setup:text,window:text,starting:vector,
 waves:{type:"array",items:row({label:text,turn:integer,effects:{type:"array",items:row({
   source:text,kind:{type:"string",enum:["attack","token","ability"]},since:integer,animatedBy:text,animatedTurn:integer,hasteFrom:text,usedForMana:{type:"boolean"},amount:integer,available:integer,distribution:vector,scope:{type:"string",enum:["each","single"]}
 })}})}
});
export const closeProtocol="For damage or mill put the precise turn in each wave. For attack (a nontoken permanent) or token (a token attacker), since is the turn you gained control of that permanent or created the token. For ability use since 0. A permanent controlled since before this turn can attack when animated. An until-end-of-turn animation expires before the next turn. Name the exact source in animatedBy and its turn in animatedTurn or use empty string and 0. Do not attack with mana sources tapped to pay costs. Mark usedForMana true if spent this way. A newly cast creature cannot attack without haste. Name the haste grant in hasteFrom or use empty string. Do not treat old noncreature artifacts as newly cast creatures. Distinguish a creature making artifacts from an artifact creature. For damage or mill put the worked example ONLY in closePlan. Three opponents, starting is exactly three remaining life totals (usually 40 each) or library counts. For each wave, one row per group of identical unblocked attackers or identical effects. source is the exact card name responsible, not the token name. amount is output per creature or single trigger per affected seat, available is the number of such attackers or triggers. For scope single, distribution gives three whole counts of attackers or triggers assigned to each opponent. Their sum must not exceed available. For each-opponent effects use scope each and distribution []. Respect targeting, actual power, summoning sickness, resource depletion and once-per-turn restrictions. Never split one attacker between players. setup describes prerequisites, mana and sequence only. window names disruption and recovery. The app computes all arithmetic. Do not predict elimination, totals or damage splits elsewhere. If no defensible example or an alternate condition, choose other with empty waves and starting, explain the alternative or limitation in winConditionAssessment. A card placed Nth from the top requires N draws to draw it absent other library changes.";

export function checkClose(plan:ClosePlan|undefined,names:readonly string[]){
 if(!plan||plan.metric==="other"||typeof plan.setup!=="string"||typeof plan.window!=="string"||!Array.isArray(plan.waves))return;
 const valid=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=100000;
 if(!["damage","mill"].includes(plan.metric)||!Array.isArray(plan.starting)||plan.starting.length!==3||!plan.starting.every(n=>valid(n)&&n>0)||!plan.waves?.length||plan.waves.length>12)return;
 const remaining=[...plan.starting],steps:string[]=[];
 const pool=new Set(names.map(n=>n.toLowerCase()));
 for(const wave of plan.waves){
   if(!wave||typeof wave.label!=="string"||!Array.isArray(wave.effects)||!wave.effects.length||wave.effects.length>24)return;
   const impact=[0,0,0];
   const parts:string[]=[];
   for(const e of wave.effects){
     if(!e||typeof e.source!=="string"||!Array.isArray(e.distribution)||!pool.has(e.source.toLowerCase())||!valid(e.available)||!valid(e.amount)||!e.available||!e.amount)return;
     if(e.scope==="each"){
       if(e.distribution.length)return;
       parts.push(e.source+" · "+e.available+" × "+e.amount+" each");
     }else if(e.scope==="single"){
       if(e.distribution.length!==3||!e.distribution.every(valid)||e.distribution.reduce((a,b)=>a+b,0)>e.available)return;
       parts.push(e.source+" · "+e.amount+" each, assigned "+e.distribution.join(" / "));
     }else return;
     for(let i=0;i<3;i++)impact[i]+=e.amount*(e.scope==="each"?e.available:e.distribution[i]);
   }
   if(!impact.some(Boolean))return;
   for(let i=0;i<3;i++)remaining[i]=Math.max(0,remaining[i]-impact[i]);
   steps.push(wave.label+" — "+parts.join(" · ")+". Remaining "+remaining.join(" / ")+".");
 }
 const outcome=remaining.some(Boolean)?"This line alone leaves opponents in the game.":plan.metric==="mill"?"All three libraries are empty. Each opponent still needs to fail a draw.":"This reaches all three life totals if the damage gets through.";
 return {remaining,steps,outcome,text:[plan.setup,"Starting "+(plan.metric==="mill"?"libraries":"life")+" · "+plan.starting.join(" / ")+".",...steps,outcome,plan.window].join("\n")};
}

type RuleFact={name:string;oracleText?:string|null;typeLine?:string|null;power?:number|string|null};
// Check combat on the proposed turn, before reporting damage. This deliberately
// declines complex states (untap loops, extra combats) it cannot substantiate.
export function combatError(plan:ClosePlan|undefined,facts:RuleFact[]){
 if(!plan||plan.metric!=="damage")return;
 const known=new Map(facts.map(c=>[c.name.toLowerCase(),c]));
 let turn=0;
 const attacked=new Set<string>();
 for(const w of plan.waves){
   if(!Number.isInteger(w.turn)||!w.turn||w.turn<turn)return "Provide chronological turn numbers.";
   turn=w.turn;
   for(const e of w.effects){
     if(e.kind==="ability")continue;
     if(e.scope!=="single")return "An attacker can attack only one player.";
     if(e.kind==="attack"&&e.available>1)return "Multiple tokens must use kind token, with their creator as source. Never count creation as damage.";
     const name=e.source.toLowerCase(),piece=known.get(name);
     if(!piece||!e.kind||!Number.isInteger(e.since)||!e.since||e.since>turn)return "Check when "+e.source+" came under your control.";
     if(e.usedForMana)return e.source+" cannot pay mana and attack tapped.";
     if(e.since===turn){
       const haste=known.get(e.hasteFrom?.toLowerCase()??"");
       if(!haste||!/\bhaste\b/i.test(haste.oracleText??""))return e.source+" needs a real haste source to attack on arrival.";
     }
     if(e.kind==="token")continue;
     if(e.available!==1||attacked.has(turn+":"+name))return "Only one untapped attacking copy of "+e.source+" is established.";
     attacked.add(turn+":"+name);
     if(!e.animatedBy&&/\bCreature\b/i.test(piece.typeLine?.split("//")[0]??""))continue;
     const animator=known.get(e.animatedBy?.toLowerCase()??"");
     if(!animator||!e.animatedTurn||e.animatedTurn>turn||e.animatedTurn<e.since)return e.source+" needs a valid animation on the attack turn.";
     const rule=animator.oracleText??"";
     if(/until end of turn|crew \d/i.test(rule)&&e.animatedTurn!==turn)return animator.name+" has expired before this attack.";
     if(/each noncreature artifact/i.test(rule)&&(!/Artifact/.test(piece.typeLine??"")||/Creature/.test(piece.typeLine??"")))return animator.name+" needs a noncreature artifact.";
   }
 }
}
