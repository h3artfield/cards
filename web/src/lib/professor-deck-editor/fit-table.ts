import {BRACKET_NAMES} from "../bracket-policy/december-2026";
import {winningLines} from "../semantic-visualization/finishes";
import {chance} from "./opening-odds";
import {countedKinds,countingMatch} from "../semantic-visualization/creature-language";
import {jobsOf,type Piece,type Target,type diagnose} from "./workshop";

// Editorial weights for Professor Fit, separate from Commander bracket rules.
// A support credit must be backed by an interaction with a direct theme match.
const priorities = {
  1: {support:0, functionWeight:0, aim:"Express the theme. A perfect illustration can earn its place on its own."},
  2: {support:25, functionWeight:20, aim:"Build a board that tells the story and grows into a win."},
  3: {support:50, functionWeight:40, aim:"Advance your own finish while leaving room for answers."},
  4: {support:50, functionWeight:60, aim:"Protect the engine and keep the route to a win efficient."},
  5: {support:50, functionWeight:75, aim:"Keep the strongest routes intact. Look at alternate printings first."}
};
export function tableProfile(target:Target){
  const bracket=priorities[target]?target:3;
  return {bracket,name:BRACKET_NAMES[bracket],...priorities[bracket]};
}

function fixedAmount(word?:string){
  if(!word)return 0;
  if(/^\d+$/.test(word))return Number(word);
  const words="one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
  return words.indexOf(word.toLowerCase())+1;
}
export function tableEvidence(cards:Piece[],report:Pick<ReturnType<typeof diagnose>,"target"|"groups"|"conflicts">){
  const profile=tableProfile(report.target);
  const library=cards.filter(c=>!c.isCommander);
  const count=(list:Piece[])=>list.reduce((n,c)=>n+c.quantity,0);
  const answers=report.groups.find(g=>g.job==="Answers")?.total??0;
  const protection=report.groups.find(g=>g.job==="Protection")?.total??0;
  const reactive=new Set(report.groups.filter(g=>g.job==="Answers"||g.job==="Protection")
    .flatMap(g=>g.matches.map(c=>c.key)));
  const interactive=library.filter(c=>reactive.has(c.key));
  const n=count(library);
  const draws=profile.bracket>=4?2:1;
  const odds=chance(n,count(interactive),10,draws);
  const advice=profile.bracket===3?count(interactive)<6?"Light on interaction. Can you race an early threat?":
    count(interactive)>14?"Heavy on interaction. Which answers also advance your finish?":"Within the 6–14 guide for a balanced list.":"";
  const interaction=profile.bracket===1?"":count(interactive)+" interaction cards ("+answers+" answers, "+protection+" protection, overlap counted once)."+
    (odds==null?"":" "+odds+"% to see at least "+draws+" in your first 10 before mulligans.")+(advice?" "+advice:"");
  // Show the work for a counted-type landfall mill engine. This is an
  // illustrative board, never a prediction that all eligible bodies stick.
  const source=cards.find(c=>c.isCommander&&/whenever a land you control enters, any number of target players each mill X cards, where X is (twice |three times )?the number of /i.test(c.oracleText)&&countedKinds(c.oracleText).length);
  let line="",sequence="";
  if(source&&profile.bracket>1){
    const kinds=countedKinds(source.oracleText);
    const eligible=(c:Piece)=>!!countingMatch(c.typeLine,c.oracleText,kinds);
    const mult=/twice the number of/i.test(source.oracleText)?2:/three times the number of/i.test(source.oracleText)?3:1;
    const bodies=count(library.filter(eligible));
    const example=Math.min(3,bodies+Number(eligible(source)));
    const amount=example*mult;
    const entries=amount?Math.ceil(75/amount):0;
    const draw=chance(n,bodies,10,example-Number(eligible(source)));
    if(amount)line="With "+example+" qualifying "+(example===1?"creature":"creatures")+(eligible(source)?" including "+source.name.split(",")[0]:"")+", each land mills "+amount+" per target. At 75 cards left each, that takes "+entries+" land entries from this ability alone. Opponents lose when they try to draw from empty libraries."+
      (draw!=null&&example>Number(eligible(source))?" "+draw+"% to see the other "+(example-Number(eligible(source)))+" in your first 10 cards, before mulligans or extra draws.":"");
    // Only use effects present in the list. Spread individually targeted
    // triggers across a pod, rather than counting them once per opponent.
    const repeat=library.find(c=>/sacrifice any number of lands\. search your library for up to that many land cards, put them onto the battlefield/i.test(c.oracleText));
    const extras=library.filter(eligible).flatMap(c=>{
      const m=c.oracleText.match(/whenever a land you control enters, (each opponent|target player|target opponent) mills (\w+) cards?\./i);
      const value=fixedAmount(m?.[2]);
      return m&&value?[{name:c.name,value,all:m[1].toLowerCase()==="each opponent"}]:[];
    }).sort((a,b)=>Number(b.all)-Number(a.all)||b.value-a.value).slice(0,2);
    const burst=library.flatMap(c=>{
      // Only unconditional effects. Never assume kicker, a copy or a doubler.
      if(!/Instant|Sorcery/.test(c.typeLine))return [];
      const value=fixedAmount(c.oracleText.match(/^each opponent mills (\w+) cards?\.(?:\s*\(|\n|$)/i)?.[1]);
      return value?[{name:c.name,value}]:[];
    }).sort((a,b)=>b.value-a.value)[0];
    if(eligible(source)&&repeat&&extras.length&&count(library.filter(c=>c.land))>=12){
      const base=mult*(1+extras.length);
      const perEntry=base+extras.reduce((n,x)=>n+(x.all?x.value:0),0);
      const split=extras.filter(x=>!x.all);
      const mills=[6*base,...extras.map(x=>(x.all?6:2)*x.value)];
      const perRival=mills.reduce((n,m)=>n+m,0);
      const left=Math.max(0,75-perRival-(burst?.value??0));
      const more=Math.ceil(left/perEntry);
      const leader=source.name.split(",")[0];
      sequence="Keep "+[leader,...extras.map(e=>e.name)].join(" + ")+" in play. "+
        "Exchange six lands for six with "+repeat.name+". Target all three opponents with every "+leader+" trigger."+
        (split.length?" Split the triggers from "+split.map(x=>x.name).join(" and ")+" evenly.":"")+
        " Each opponent mills "+mills.join(" + ")+" = "+perRival+" cards."+
        (burst?" Casting "+burst.name+" separately adds "+burst.value+" each.":"")+
        " From 75, that leaves "+left+" each."+(left?(more===1?" One more land entry empties":" Another "+more+" land entries empty")+" all three libraries using the table-wide triggers alone.":"")+
        " Assumes enough searchable lands, no other draws, replacement effects or responses.";
    }
  }
  if(!sequence&&profile.bracket>1){
    const finish=winningLines(cards,cards.filter(c=>c.isCommander).map(c=>c.name))[0];
    if(finish)sequence=[finish.title,finish.names.join(" + "),...finish.steps,finish.caveat].join(" ");
  }
  const builtIn=[...new Set(cards.filter(c=>c.isCommander).flatMap(jobsOf))];
  return {profile,interaction,line,sequence,builtIn,answers,protection,interactive,odds,conflicts:report.conflicts};
}
