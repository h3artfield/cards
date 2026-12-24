import {deckLinks} from "../semantic-visualization/deck-links";
import {chance} from "./opening-odds";
import {landFunction,multipleEntries,commanderDemands,jointEngineAccess} from "../deck-synthesis/professor-engine-evidence";
import {strategy} from "./game-plan";
import {jobsOf,type Piece} from "./workshop";

const count=(cards:Piece[])=>cards.reduce((a,c)=>a+c.quantity,0);
const unique=(names:string[])=>[...new Set(names)];
const number=(n:string)=> ({one:1,a:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10}[n.toLowerCase()]??Number(n))||0;
const escape=(word:string)=>word.replace(/[.*+?^{}()|[\]\\]/g,"\\$&");
function countsBody(c:Piece,types:string){
  if(!/\bCreature\b/.test(c.typeLine.split("//")[0]))return false;
  if(/\bchangeling\b/i.test(c.oracleText))return true;
  const subtypes=c.typeLine.split("//")[0].split("—")[1]?.trim().split(/\s+/)??[];
  return subtypes.some(t=>new RegExp("\\b"+escape(t)+"(?:s|es)?\\b","i").test(types));
}

export function millProfile(cards:Piece[]){
  const live=cards.filter(c=>!c.bench);
  const threats=live.filter(c=>/(?:each opponent|target (?:player|opponent)|any number of target players)(?: each)? mills?\b/i.test(c.oracleText));
  const direct=threats.filter(c=>/each opponent mills? (?:\d+|\w+) cards?\b/i.test(c.oracleText));
  const source=threats.find(c=>c.isCommander && /whenever a land you control enters, any number of target players each mill X cards/i.test(c.oracleText));
  if(!source&&threats.length<4&&!threats.some(c=>c.isCommander))return null;
  const formula=source?.oracleText.match(/where X is (twice |three times )?the number of (.+?) you control\./i);
  const bodies=formula?live.filter(c=>countsBody(c,formula[2])):[];
  const perCreature=formula?.[1]?.startsWith("twice")?2:formula?.[1]?3:1;
  const flat=live.flatMap(c=>{
    if(c===source)return [];
    const m=c.oracleText.match(/whenever a land you control enters, (each opponent|target player|target opponent) mills? (\d+|\w+) cards?\./i);
    if(!m||!number(m[2]))return [];
    return [{name:c.name,each:m[1].toLowerCase()==="each opponent",amount:number(m[2]),body:bodies.includes(c)}];
  });
  const multipliers=live.filter(c=>/if an opponent would mill one or more cards, they mill twice that many cards instead/i.test(c.oracleText)).map(c=>c.name);
  const singles=direct.filter(c=>/Instant|Sorcery/.test(c.typeLine)).map(c=>c.name);
  const fuel=live.filter(c=>multipleEntries(c.oracleText));
  return {multipliers,source:formula?source?.name:undefined,perCreature,bodies:bodies.map(c=>c.name),flat,singles,fuel:fuel.map(c=>c.name),threats:threats.map(c=>c.name)};
}

export function resolveMill(profile:NonNullable<ReturnType<typeof millProfile>>,active:Set<string>,entries:number,extraBodies:number,left:number[]){
  const bodies=profile.bodies.filter(b=>active.has(b)).length+extraBodies;
  const base=profile.source&&active.has(profile.source)?bodies*profile.perCreature:0;
  const enabled=profile.flat.filter(f=>active.has(f.name));
  const multiplier=2**profile.multipliers.filter(name=>active.has(name)).length;
  const table=multiplier*entries*(base+enabled.filter(f=>f.each).reduce((a,f)=>a+f.amount,0));
  const targeted=multiplier*entries*enabled.filter(f=>!f.each).reduce((a,f)=>a+f.amount,0);
  return {multiplier,table,targeted,bodies,remaining:left.map((n,i)=>Math.max(0,n-table-(i===0?targeted:0)))};
}

export function pilotProfile(cards:Piece[]){
  const live=cards.filter(c=>!c.bench), crew=live.filter(c=>!c.isCommander);
  const leaders=live.filter(c=>c.isCommander), names=leaders.map(c=>c.name);
  const links=deckLinks(live);
  const direct=links.filter(e=>names.includes(e.from)||names.includes(e.to));
  const others=links.filter(e=>!names.includes(e.from)&&!names.includes(e.to));
  const connected=unique(direct.flatMap(e=>[e.from,e.to])).filter(n=>!names.includes(n));
  const independent=unique(others.flatMap(e=>[e.from,e.to]));
  const plan=strategy(live);
  const support=unique(leaders.flatMap(c=>{
    const text=c.oracleText;
    const roles=jobsOf(c);
    return [...roles,
      ...(/create (?:a|one|two|three|\w+) tokens? (?:that are|that's|that's a|that’s) (?:a )?cop/i.test(text)?["Token copies"]:[]),
      ...(/triggers? an additional time/i.test(text)?["Extra triggers"]:[]),
      ...(/additional lands? (?:on|during|each)/i.test(text)?["Additional land plays"]:[]),
      ...(/(?:target (?:players?|opponents?)|each opponent) (?:each )?mills? /i.test(text)?["Mill"]:[])];
  }));
  const requirements=leaders.flatMap(c=>commanderDemands(c).map(d=>{
    const inputs=crew.filter(d.accepts);
    const cheap=inputs.filter(x=>x.mv!=null&&x.mv<=2&&!x.land);
    return {condition:d.event,total:count(inputs),cheap:count(cheap),examples:inputs.slice().sort((a,b)=>(a.mv??20)-(b.mv??20)).map(x=>x.name)};
  }));
  const recovery=crew.filter(c=>jobsOf(c).includes("Recovery"));
  const protection=crew.filter(c=>jobsOf(c).includes("Protection"));
  const landfall=leaders.some(c=>/landfall|whenever a land you control enters/i.test(c.oracleText))||live.filter(c=>/landfall/i.test(c.oracleText)).length>=3;
  const colors=unique(leaders.flatMap(c=>c.colorIdentity??[]));
  const lands=crew.filter(c=>c.land);
  const engine=landfall?{
    fetches:lands.filter(c=>landFunction(c.oracleText,colors.length?colors:["W","U","B","R","G"]).fetch),
    bounce:lands.filter(c=>landFunction(c.oracleText,colors).bounce),
    bursts:crew.filter(c=>!c.land&&multipleEntries(c.oracleText))
  }:null;
  const full=count(crew)===99 && leaders.length===1;
  const sourceCount=engine?count(engine.fetches):undefined;
  const tests=requirements.map(r=>({...r,opening:full&&r.cheap?
    jointEngineAccess(count(lands),r.cheap,sourceCount):undefined}));
  const responses=crew.filter(c=>!c.land&&c.mv!=null&&c.mv<=2&&/Instant/.test(c.typeLine)&&
    /counter target [^.]*?spell|(?:gains?|has|have|gets?) [^.]*?(?:hexproof|indestructible|protection from)|phase[sd]? out/i.test(c.oracleText));
  return {responses,responseChance:full?chance(99,count(responses),11,1):null,
    leaders,requirements:tests,connected,independent,support,recovery,protection,engine,theme:plan.themes,focus:count(crew.filter(c=>!c.land&&plan.fit(c))),nonlands:count(crew.filter(c=>!c.land)),first:direct[0],backup:others[0]};
}
