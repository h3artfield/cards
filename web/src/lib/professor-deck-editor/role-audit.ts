import type { ThemeCard } from "./retheme";
import type { Tool } from "./assistant-tools";

// Only count keywords on the creature itself. "Gains deathtouch", conditional
// abilities, reminder text and granting a keyword to a token are not equivalent.
const keywords = {
  deathtouch: /\bdeathtouch(?:ers?|ing)?\b/i,
  flying: /\b(?:flyers?|fliers?|flying)\b/i,
  haste: /\bhaste\b/i,
  trample: /\btrampl(?:e|ers?)\b/i,
  lifelink: /\blifelink(?:ers?)?\b/i,
  reach: /\breach\b/i,
  infect: /\binfect\b/i,
  menace: /\bmenace\b/i,
  vigilance: /\bvigilance\b/i,
  "double strike": /\bdouble[- ]strike(?:rs?)?\b/i,
  "first strike": /\bfirst[- ]strike(?:rs?)?\b/i,
};
function nativeKeyword(card: ThemeCard, key: string) {
  if (!/\bCreature\b/.test(card.types)) return false;
  return card.text.replace(/\([^()]*\)/g,"").toLowerCase().split("\n").some(line =>
    !/[.:]/.test(line) && line.split(",").some(item => item.trim() === key));
}
const protection = (c: ThemeCard) => /\bInstant\b/.test(c.types) &&
  /(?:target (?:\w+ )?(?:creature|permanent)|creatures you control)[^.]*\b(?:phases? out|hexproof|indestructible|protection from)\b/i.test(c.text);
const produces = (c: ThemeCard) => /\{T\}[^:\n]*: Add (?:\{|one mana|two mana|an amount)/i.test(c.text);
const draw = (c: ThemeCard) => /\bdraw(?:s)? (?:an? |\w+ |that many )?(?:additional )?cards?\b/i.test(c.text);
const recovery=(c:ThemeCard)=>/\breturn\b[^.\n]*\bfrom (?:your |a |the )?graveyard\b[^.\n]*\b(?:hand|battlefield)\b/i.test(c.text);
const ramp=(c:ThemeCard)=>produces(c)||/tapped for mana[^.\n]*adds? an additional|search your library[^.]*\b(?:land|forest|plains|island|swamp|mountain)s?\b[^.\n]*onto the battlefield/i.test(c.text);

// Keep "preserve my reach creatures" distinct from "add reach creatures".
// Removed clauses are still supplied verbatim to the model for verification.
function requestedRole(question:string){
  const target=question.replace(/\b(?:preserv\w*|leav\w*|keep|without (?:cutting|losing|removing)|do(?:n't|n’t| not) (?:cut|lose|remove))\b[^.!?]{0,155}?(?=\b(?:but |then |and )?(?:swap|replace|add|give me|instead|pick|find|i want)\b|[.!?]|$)/gi," ");
  const key=Object.entries(keywords).find(([,re])=>re.test(target))?.[0];
  return {target,key};
}

export function printedRoleMembers(question:string, pool:ThemeCard[], active:string[], previous:{remove:string;add:string}[]){
  const {key}=requestedRole(question);
  if(!key)return;
  const current=new Set(active);
  const proposed=new Set(previous.map(p=>p.add));
  const cuts=new Set(previous.map(p=>p.remove));
  const relevant=pool.filter(c=>(current.has(c.name)||proposed.has(c.name))&&nativeKeyword(c,key));
  const rows=relevant.map(c=>[c.name,c.mv,c.power,c.toughness,current.has(c.name),proposed.has(c.name)||!cuts.has(c.name)]);
  if(rows.length>115)return;
  return {key,columns:["name","mana value","printed power","printed toughness","current","proposed"],rows,
    instructions:"Printed unconditional creature keywords only. Includes commanders. Proposed means the most recent uncommitted swap preview. Check stated cost, zones and conditions separately."};
}

// Pass the planner actual legal candidates and a separate ledger to the
// reviewer. Do not infer membership, stock or price from a public catalog.
export function roleAudit(question: string, pool: ThemeCard[], names: string[], colors: string[], edits?: Tool[]) {
  const {target:objective,key}=requestedRole(question);
  const spell = /\b(?:protect(?:ion|ing)?|save|shield)\b/i.test(question) &&
    /\b(?:instants?|spells?|targeted|single|one[- ]mana|interact\w*)\b/i.test(question);
  if ((!key && !spell) || !/\b(?:suggest\w*|recommend\w*|replace\w*|swap\w*|give me|upgrad\w*|improve\w*|instead|add\w*|pick\w*|more|extra)\b/i.test(question)) return;
  const role = spell ? "protection instant" : "creature with printed " + key;
  const matches = spell ? protection : (c: ThemeCard) => nativeKeyword(c,key!);
  const exact = objective.match(/\b(single|one|two|three|four|[1-9])[- ](?:(white|blue|black|red|green) )?(?:mana|drop)s?\b/i);
  const mv = exact ? Number(exact[1]) || Math.max(1,["","one","two","three","four"].indexOf(exact[1].toLowerCase())) : null;
  const symbol = exact?.[2] ? "WUBRG"["white blue black red green".split(" ").indexOf(exact[2].toLowerCase())] : undefined;
  const target = (card:ThemeCard) => matches(card) && (mv==null || card.mv===mv)
    && (!symbol || mv!==1 || card.cost==="{"+symbol+"}");
  const current = new Set(names);
  const main=pool.filter(c=>current.has(c.name));
  const count=(cards:ThemeCard[])=>({titles:cards.filter(matches).length,atRequestedCost:cards.filter(target).length});
  const before=count(main);
  const pairs=edits?.filter(t=>t.type==="swap")??[];
  if(pairs.length){
    const cuts=new Set(pairs.map(p=>p.cards[0]));
    const incoming=new Set(pairs.map(p=>p.cards[1]));
    const additions=pool.filter(c=>incoming.has(c.name));
    const revised=[...main.filter(c=>!cuts.has(c.name)),...additions];
    const after=count(revised);
    const roles:[string,(card:ThemeCard)=>boolean][]=[
      ["graveyard recovery",recovery],["card draw",draw],["mana and ramp",ramp],
      ["land",c=>/\bLand\b/.test(c.types)],["printed reach",c=>nativeKeyword(c,"reach")],
    ];
    const losses=roles.flatMap(([label,test])=>{
      const old=main.filter(test),kept=revised.filter(test);
      if(old.length<=kept.length)return [];
      return [{label,before:old.length,after:kept.length,removed:old.filter(c=>cuts.has(c.name)).map(c=>c.name)}];
    });
    const delta=(n:number)=>n>0?"+"+n:String(n);
    const changes=[role+" · "+before.titles+" → "+after.titles+" ("+delta(after.titles-before.titles)+")"];
    if(mv!=null)changes.push("MV "+mv+" · "+before.atRequestedCost+" → "+after.atRequestedCost);
    for(const loss of losses)changes.push(loss.label+" · "+loss.before+" → "+loss.after);
    const summary="Detected card roles by title, including commanders\n"+changes.join("\n");
    return {role,mv,before,after,netTitles:after.titles-before.titles,losses,summary,
      outsideTarget:additions.filter(c=>!target(c)).map(c=>c.name),
      instructions:"Check the requested role, cost and net change. A cheaper replacement does not increase the number of titles. Review all Oracle restrictions. Explain any material losses across the ENTIRE batch, particularly multiple cards serving the same role. Counts are based on printed text."};
  }
  const candidates=pool.filter(c=>!current.has(c.name)&&c.ci.every(k=>colors.includes(k))&&target(c))
    .sort((a,b)=>a.mv-b.mv||(b.pop??0)-(a.pop??0)||a.name.localeCompare(b.name))
    .slice(0,8).map(c=>[c.name,c.cost,c.types,c.text.slice(0,230)]);
  if(!candidates.length)return;
  return {role,mv,before,candidates,
    creatures:main.filter(c=>/\bCreature\b/.test(c.types)).sort((a,b)=>b.mv-a.mv)
      .slice(0,28).map(c=>[c.name,c.mv,...(matches(c)?[role]:[]),...(draw(c)?["draw"]:[]),
        ...(ramp(c)?["mana"]:[]),...(recovery(c)?["recursion"]:[]),...(nativeKeyword(c,"reach")?["reach"]:[]),
        ...(/\bLand\b/.test(c.types)?["land"]:[])]),
    instructions:"These are real legal catalog options. Use the requested number of swap tools for a replacement request. Choose additions from candidates only unless the player specifies a name. Current creatures are possible cuts, NEVER additions. No search tool is needed to find names. Check all protected roles, including incidental draw and mana. If the user wants more of the role, replace a card without it. Do not claim ownership or availability."};
}
