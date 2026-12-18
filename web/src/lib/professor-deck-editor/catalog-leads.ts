import {mechanicFeatures} from "../semantic-visualization/mechanic-features";
import type {ThemeCard} from "./retheme";

// Retrieve by the event and payoff in the SAME ability, independently of
// which commanders, printed names or examples the model already knows.
const conditions:[RegExp,string][]=[
  [/\b(?:enter\w*|etbs?)\b/i,"enters"],[/\b(?:dies?|dying|deaths?)\b/i,"dies"],
  [/\b(?:attack\w*|swing\w*)\b/i,"attacks"],[/\b(?:casting|cast|casts)\b/i,"cast"],
  [/\b(?:lifegain|gain\w* life)\b/i,"life gain"],[/\b(?:sacrific\w*|sac)\b/i,"sacrifice"],
  [/\b(?:connect\w*|combat damage)\b/i,"combat hit"]
];
const payoffs:[RegExp,string][]=[
  [/\b(?:drain\w*|punish\w*|burn|damage|ping\w*|lose life|hurt\w*)\b/i,"table drain"],
  [/\b(?:draw\w*|refill\w*|cards? advantage)\b/i,"draw"],
  [/\b(?:tokens?|go wide)\b/i,"creature tokens"],[/\btreasures?\b/i,"treasure"],
  [/\b(?:counters? on|\+1\/\+1|grow)\b/i,"grow creatures"],[/\bproliferat\w*\b/i,"proliferate"],
  [/\b(?:poison|toxic)\b/i,"poison"],[/\b(?:recur\w*|reanimat\w*)\b/i,"recur"]
];

export function catalogLeads(question:string,pool:ThemeCard[],active:string[],colors:string[]){
  if(!/\b(?:suggest\w*|recommend\w*|add\w*|swap\w*|find|replace\w*|upgrade\w*|options?|improve\w*|alternatives?|look for|give me)\b/i.test(question))return;
  const gates=conditions.filter(([re])=>re.test(question)).map(([,tag])=>tag);
  const outcomes=payoffs.filter(([re])=>re.test(question)).map(([,tag])=>tag);
  if(!gates.length||!outcomes.length)return;
  const kinds=[...question.matchAll(/\b(artifact|creature|enchantment|instant|sorcery|planeswalker)s?\b/gi)]
    .filter(m=>!/^(?:\s+(?:you|i|we|they) control)?\s+(?:enter|die|attack|deal|cast)/i.test(question.slice(m.index!+m[0].length)))
    .map(m=>m[1].toLowerCase());
  const excluded=new Set(active);
  const limit=question.match(/\b(under|below|less than|at most|up to)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:mana|mv|cmc)\b/i);
  const mv=limit?(Number(limit[2])||"zero one two three four five six seven eight nine ten".split(" ").indexOf(limit[2].toLowerCase())):Infinity;
  const ceiling=limit&&/under|below|less/i.test(limit[1])?mv-1:mv;
  const matches=pool.flatMap(card=>{
    if(excluded.has(card.name)||card.mv>ceiling||card.ci.some(k=>!colors.includes(k))||
      (kinds.length&&!kinds.some(t=>card.types.toLowerCase().includes(t)))||!/\b(?:when|whenever|if)\b/i.test(card.text))return [];
    const f=mechanicFeatures(card.text);
    const links=f.engine.filter(s=>gates.some(g=>s.startsWith(g+" → "))&&outcomes.some(o=>s.endsWith(" → "+o)));
    if(!links.length)return [];
    const repeatable=/whenever (?:another |an? )?(?:\w+ )?creature (?:you control )?(?:enters|dies|attacks|deals)/i.test(card.text);
    const score=links.length*3+4*Number(repeatable)+3*Number(links.some(l=>l.endsWith(" → table drain")))+Number(f.gate.includes("subject creature"))-
      Number(f.gate.includes("nontoken only")&&!/nontoken/i.test(question))*3-
      Number(f.gate.includes("limited event"))-card.mv/10;
    return [{card,links,score}];
  }).sort((a,b)=>b.score-a.score||(b.card.pop??0)-(a.card.pop??0)||a.card.name.localeCompare(b.card.name));
  return matches.length?matches.slice(0,6).map(({card,links})=>[card.name,card.types,card.cost,card.text.slice(0,500),links]):undefined;
}

// Flag existing copies of a requested function. A swap from one payoff
// to another can improve the curve but cannot increase payoff density.
export function existingEngines(cards:ThemeCard[],leads:ReturnType<typeof catalogLeads>){
  if(!leads?.length)return;
  const targets=new Set(leads.slice(0,2).flatMap(row=>row[4] as string[]));
  return cards.flatMap(c=>{
    const matches=mechanicFeatures(c.text).engine.filter(link=>targets.has(link));
    return matches.length?[{name:c.name,matches,text:c.text.slice(0,360)}]:[];
  });
}

export function manaAndRemoval(cards:ThemeCard[]){
  return cards.filter(c=>/\bLand\b/.test(c.types)||/\b(?:add (?:\{|one mana|two mana|an amount)|(?:create|creates)[^.]*treasure|search your library[^.]*land card|(?:destroy|exile|counter) (?:up to [^ ]+ )?(?:target|all|each)|return target [^.]*to its owner|target [^.]* gets -\d+\/-\d+)/i.test(c.text))
    .map(c=>c.name);
}
