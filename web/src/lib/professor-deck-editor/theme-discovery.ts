import type {Piece} from "./workshop";
import type {Brief} from "./fit-brief";
import {familyFor,families,countedKinds,variants} from "../semantic-visualization/creature-language";
import {strategy} from "./game-plan";

type Engine=[string,RegExp,RegExp,string?];
// Conditions on the commander, then evidence to look for in the 99.
// A payoff's vocabulary needn't occur on the cards that enable it.
const engines:Engine[]=[
  ["Shared draw",/each player draws|each player.s draw step/i,/each player draws|each opponent draws|whenever [^.]*draws|draw step/i,"moon"],
  ["Legendary toolbox",/search your library for a legendary card/i,/\bLegendary\b|\bhistoric\b/i],
  ["Small creature triggers",/power 2 or less/i,/\bCreature\b[\s\S]*\b(?:when|whenever|at the beginning)\b|power 2 or less/i],
  ["Tap & untap",/tap or untap target permanent/i,/\{T\}:|tap or untap|whenever [^.]*becomes tapped|untap target|can't be blocked/i],
  ["Artifact sacrifice",/sacrifice (?:two |an? )foods?/i,/\bfoods?\b|discard (?:a|one)|sacrifice an artifact/i,"food"],
  ["Sacrifice & damage",/whenever you sacrifice/i,/sacrifice (?:a|another|X|one)|whenever [^.]*sacrifice|create [^.]*treasure/i,"treasure"],
  ["Artifact & legend triggers",/legendary permanent or an artifact entering/i,/\b(?:Legendary|Artifact)\b|whenever [^.]*artifact/i,"construct"],
  ["Blink & returns",/exile any number of other nonland|airbend/i,/when [^.\n]* enters[, ]|exile [^.\n]*return|airbend|leaves the battlefield/i,"portal"],
  ["Devotion & evasion",/your devotion to/i,/devotion|can't be blocked|combat damage to a player/i,"god"],
  ["Token swarm",/for each opponent, create/i,/create [^.]*tokens?|creatures you control|whenever [^.]*attack/i,"army"],
  ["Pilot tokens & vehicles",/pilot creature token/i,/\bvehicle\b|\bpilot\b|artifacts? you control|untap target artifact|create [^.]*tokens?/i,"vehicle"],
  ["Deathtouch & poison",/deathtouch[\s\S]+poison counter/i,/\b(?:deathtouch|proliferate|infect|toxic|poison counters?)\b/i,"venom, snake"],
  ["Artifact toolbox",/search your library for an artifact card/i,/\bArtifact\b|create [^.]*treasure|return [^.]*artifact/i,"construct"],
  ["Enchantments & auras",/search your library for an enchantment/i,/\bEnchantment\b|whenever [^.]*enchantment|auras? you control/i,"aura"],
  ["Legendary recursion",/legendary [^.]*from your graveyard/i,/\bLegendary\b|\bRat\b|you mill|surveil|from your graveyard/i],
  ["Legendary permanents",/legendary permanent|cast a legendary spell|number of legendary creatures/i,/\bLegendary\b|historic spell/i],
  ["Attack triggers",/creature attacking causes|whenever (?:one or more |you attack|a creature you control attacks)/i,/\bwhenever [^.\n]*(?:attacks?|attacking)\b|additional combat|myriad|battle cry/i,"army"],
  ["Death triggers & sacrifice",/creature dying causes|whenever (?:another |a )?creature you control dies/i,/\b(?:dies|die|afterlife|undying|persist)\b|sacrifice (?:a|another) creature|create [^.]*creature tokens?/i,"skeleton"],
  ["Small creatures & sweepers",/opponents control have base toughness/i,/creatures? [^.\n]{0,55}gets? [+-]\w+\/-\w+|deals? [^.]*damage to (?:each|target) creature|-\d\/-\d counter/i],
  ["Shared abilities",/each combat[\s\S]+(?:first strike|flying)[\s\S]+same is true/i,/first strike|double strike|deathtouch|flying|haste|hexproof|indestructible|lifelink|menace|reach|skulk|trample|vigilance/i],
  ["Life gain & counters",/gain life, put [^.\n]*counter/i,/lifelink|gain [^.\n]*life|\+1\/\+1 counters?|proliferate/i,"healing"],
  ["Exile & blink",/put into exile from graveyards|exile [^.]+return [^.]*battlefield/i,/exile (?:all|target|another|a|up to|any number)|from exile|leaves the battlefield/i,"portal"],
  ["Damage into card advantage",/life your opponents lost|opponent lost life/i,/opponent loses|each player loses|deals? [^.]*damage to (?:any|target|each opponent)|life loss|lifelink|spectacle/i,"fire"],
  ["Evasion & combat damage",/can't be blocked|deals combat damage to a player/i,/can't be blocked|combat damage to (?:a|an)|ninjutsu|shadow|double strike/i],
  ["Copies & enters triggers",/token that's a copy|token that.s a copy/i,/when [^.\n]* enters[, ]|copy of|untap target|enters the battlefield/i,"reflection"],
  ["Graveyard & sacrifice",/creature cards? in your graveyard|sacrifice another creature[\s\S]+power/i,/sacrifice (?:a|another) creature|from your graveyard|surveil|you mill|creature cards? in your graveyard/i,"graveyard"],
  ["Creature tokens",/create [^.\n]*creature tokens?|for each creature token/i,/create [^.\n]*creature tokens?|populate|tokens you control|creatures you control get/i,"army"],
  ["Spells & tokens",/cast an instant or sorcery spell/i,/\bInstant\b|\bSorcery\b|magecraft|noncreature spell/i],
  ["Counter growth",/proliferate|\+1\/\+1 counters? on/i,/proliferate|\+1\/\+1 counter|counter on target|modular|adapt \d|toxic \d/i],
  ["Landfall",/landfall|whenever a land/i,/landfall|whenever a land|play [^.]*additional land|search your library for [^.]*land[^.]*battlefield|play lands from/i,"landscape"],
  ["Food & sacrifice",/\bfoods?\b/i,/\bfood\b|sacrifice (?:an? |two )?artifacts?|artifacts? you control/i,"food"],
  ["Vehicles & crew",/pilot creature token|\bcrew \d/i,/\bvehicle\b|\bpilot\b|artifacts? you control|untap target artifact/i,"vehicle"],
  ["Banding & combat",/\bbanding\b/i,/banding|bands with|blocked|combat damage|attacking creature/i],
  ["Opponents’ turns",/whenever an opponent (?:casts|attacks)|whenever a player casts/i,/whenever (?:an opponent|a player)|opponents? [^.\n]*can't|during (?:an opponent|each opponent)|unless [^.]*pays?/i],
  ["Token removal",/opponent creates [^.\n]*tokens?/i,/destroy (?:all|target)|damage to each creature|a creature dies|creatures? [^.\n]*get -/i],
];
function facts(c:Piece){return c.typeLine+" "+c.oracleText.replace(/\([^()]*\)/g,"")}
// Oracle references to a permanent type can be removal, a restriction or
// reminder text. Test what the card actually is before counting it as fuel.
function engineCriterion(title:string,test:RegExp,text:string){
  const devotion=new Set([...text.matchAll(/your devotion to ((?:(?:blue|black|white|red|green)(?: and )?)+)/gi)]
    .flatMap(m=>m[1].toLowerCase().split(" and ").map(color=>({blue:"U",black:"B",white:"W",red:"R",green:"G"})[color])));
  const costCap=text.match(/enchantment card with mana value (\d+) or less/i)?.[1];
  return (c:Piece)=>{
    const front=c.typeLine.split(" // ")[0];
    const rules=c.oracleText.replace(/\([^()]*\)/g,"");
    switch(title){
      case "Tap & untap":
        // Basics aren't an untap engine. Nonland mana sources, lands
        // producing multiple mana per activation and tap payoffs are.
        return /tap or untap|whenever [^.]*becomes tapped|untap target|can't be blocked/i.test(rules)||
          /\{T\}: (?!Add\b)/i.test(rules)||
          (!c.land&&/\{T\}: Add\b/i.test(rules))||
          /\{T\}: Add (?:\{[WUBRGC]\}\{[WUBRGC]\}|two|three|[^.]*for each)/i.test(rules);
      case "Small creature triggers":
        return /power 2 or less/i.test(rules)||(/\bCreature\b/.test(front)&&c.power!=null&&c.power<=2&&/\b(?:when|whenever|at the beginning)\b/i.test(rules));
      case "Devotion & evasion":{
        const symbols=(c.manaCost??"").split(" // ")[0].match(/\{[^}]+\}/g)??[];
        const pips=symbols.filter(s=>s.slice(1,-1).split("/").some(m=>devotion.has(m))).length;
        // A single on-color pip is routine. Reward concentrated devotion.
        return test.test(rules)||(!c.land&&/\b(?:Creature|Artifact|Enchantment|Planeswalker|Battle)\b/.test(front)&&pips>=2);
      }
      case "Artifact toolbox":
        return /\bArtifact\b/.test(front)||/create [^.]*treasure|return [^.]*artifact|sacrifice (?:an|another) artifact/i.test(rules);
      case "Artifact & legend triggers":
        return /\b(?:Legendary|Artifact)\b/.test(front)||/whenever [^.]*artifact|create [^.]*artifact tokens?/i.test(rules);
      case "Legendary permanents":
        return /\bLegendary\b/.test(front)&&!/(?:Instant|Sorcery)/.test(front)&&(!c.land||!/cast a legendary spell/i.test(text))||
          /whenever you cast a (?:historic|legendary) spell|legendary (?:creatures|permanents) you control/i.test(rules);
      case "Legendary toolbox":
        return /\bLegendary\b/.test(front)||/whenever you cast a historic spell/i.test(rules);
      case "Enchantments & auras":
        return /\bEnchantment\b/.test(front)&&(!costCap||c.mv!=null&&c.mv<=Number(costCap))||
          /whenever [^.]*enchantment|auras? you control/i.test(rules);
      case "Spells & tokens":
        return /\b(?:Instant|Sorcery)\b/.test(front)||/magecraft|whenever you cast an? (?:instant|sorcery|noncreature)/i.test(rules);
      default:return test.test(facts(c));
    }
  };
}
const typesOf=(c:Piece)=>/\bCreature\b/.test(c.typeLine.split("//")[0])?c.typeLine.split("//")[0].split("—")[1]?.trim().split(/\s+/)??[]:[];
export function discoverTheme(cards:Piece[]){
  const leaders=cards.filter(c=>c.isCommander);
  const list=cards.filter(c=>!c.isCommander&&!c.unknown);
  const text=leaders.map(c=>c.oracleText.replace(/\([^()]*\)/g,"")).join("\n");
  const counts=new Map<string,number>();
  for(const c of list)for(const t of typesOf(c))counts.set(t,(counts.get(t)??0)+1);
  const types=[...counts.keys()].sort((a,b)=>counts.get(b)!-counts.get(a)!||a.localeCompare(b));
  const mentioned=types.filter(t=>variants(t.toLowerCase()).some(w=>new RegExp("\\b"+w+"\\b","i").test(text)));
  const volume=(k:string)=>list.filter(c=>typesOf(c).includes(k)).reduce((n,c)=>n+c.quantity,0);
  const named=mentioned.filter(k=>volume(k)>=2);
  const counted=countedKinds(text);
  const family=families.filter(f=>f.types.length&&counted.length>=2&&counted.every(k=>f.types.includes(k))).sort((a,b)=>a.types.length-b.types.length)[0];
  const pool=engines.filter(([,trigger])=>trigger.test(text)).map(([title,,test,art],index)=>{
    const fit=engineCriterion(title,test,text);
    const hits=list.filter(fit);
    return {title,fit,art,hits,index};
  }).filter(x=>x.hits.length>=2);
  const best=pool.sort((a,b)=>Math.min(9,b.hits.length)-Math.min(9,a.hits.length)||a.index-b.index)[0];
  const fallback=strategy(cards);
  const aesthetic=leaders.flatMap(typesOf).find(t=>!["Human","Warrior","Wizard","Noble","Cleric","Advisor","Soldier"].includes(t));
  const tag=(s:string)=>s.toLowerCase().replace(/\s+/g,"-");
  const makeType=(terms:string[],title?:string):Brief=>({mode:"type",terms:terms.join(", "),title:title||terms.join(" & "),art:terms.slice(0,3).map(tag).join(", ")});
  let initial:Brief,theme=fallback;
  if(family){
    initial={title:family.title+(/mill X cards/i.test(text)?" · Landfall mill":""),mode:"type",terms:family.title,art:family.art};
  }else if(fallback.themes.includes("Animated permanents")||fallback.themes.includes("Larger colorless spells")){
    initial={mode:"plan",terms:"",title:fallback.themes[0],...(aesthetic?{art:tag(aesthetic)}:{})};
  }else if(named.length&&named.reduce((n,t)=>n+volume(t),0)>=4&&
    (!best||named.some(k=>new RegExp("\\b"+k+" (?:spell|creature)|"+variants(k.toLowerCase())[1]+" you control","i").test(text)))){
    initial=makeType(named.slice(0,4));
  }else if(best){
    const title=best.title;
    const fit=(c:Piece)=>c.isCommander||best.fit(c)?title:"";
    theme={...fallback,themes:[title],fit};
    initial={mode:"plan",terms:"",title,art:best.art||(aesthetic?tag(aesthetic):undefined)};
  }else if(types[0]&&counts.get(types[0])!>=12&&(!fallback.themes.length||!["Human","Warrior","Wizard"].includes(types[0]))){
    initial=makeType([types[0]]);
  }else if(fallback.themes.length){
    initial={mode:"plan",terms:"",title:fallback.themes.slice(0,2).join(" & "),art:aesthetic?tag(aesthetic):undefined};
  }else if(aesthetic||types[0]){
    // A commander can supply a utility role without defining the 99.
    const axes:[string,RegExp][]=[
      ["Graveyard recursion",/from (?:your|a) graveyard|surveil|you mill/i],
      ["Enchantments",/\benchantment\b|\baura\b/i],["Artifacts",/\bartifact\b/i],
      ["Enter triggers",/\bwhen [^.\n]+ enters[, ]/i],["Tokens",/\bcreate [^.\n]*tokens?\b/i],
      ["Legendary spells",/\blegendary\b/i],["Counters",/\+1\/\+1 counter|proliferate/i],
      ["Spells",/\b(?:instant|sorcery)\b/i],["Big creatures",/\bcreature\b/i]
    ];
    const choices=axes.map(([name,re])=>{
      const test=(c:Piece)=>!c.land&&re.test(facts(c))&&(name!=="Big creatures"||(c.mv??0)>=6);
      const n=list.filter(test).length;
      return {test,name,n,weight:n/(name==="Spells"?26:name==="Enter triggers"?15:10)};
    }).sort((a,b)=>b.weight-a.weight);
    const x=choices[0];
    if(types[0]&&counts.get(types[0])!>=Math.max(5,x.n))initial=makeType([types[0]]);
    else if(x.n>=4){
      theme={...fallback,themes:[x.name],fit:c=>x.test(c)?x.name:""};
      initial={mode:"plan",terms:"",title:x.name,...(aesthetic?{art:tag(aesthetic)}:{})};
    }else initial=makeType([aesthetic||types[0]]);
  }else{
    const kind=leaders[0]?.typeLine.match(/\b(?:Vehicle|Spacecraft|Artifact|Enchantment|Planeswalker|Land)\b/)?.[0];
    initial=kind?{mode:"text",terms:kind,title:kind+" support"}:{mode:"plan",terms:""};
  }
  if(!initial.art||!initial.art.split(", ").every(t=>/^[a-z][a-z0-9-]*$/.test(t)))delete initial.art;
  if(initial.mode==="type"&&!family&&named.length&&initial.terms===named.join(", ")&&fallback.themes.includes("Landfall"))initial.title+=" · Landfall";
  const examples=list.filter(c=>initial.mode==="plan"?theme.fit(c):initial.mode==="type"?typesOf(c).some(t=>(familyFor(initial.terms)?.types??initial.terms.split(", ")).includes(t)):false);
  const why=examples.length?examples.length+" distinct cards support this reading, including "+examples.slice(0,3).map(c=>c.name).join(", ")+".":"Based on the commander’s type and rules. Check whether this is the story you want.";
  return {initial,theme,types,why};
}
