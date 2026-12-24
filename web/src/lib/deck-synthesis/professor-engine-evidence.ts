import { profile, type Signal } from "../semantic-visualization/compositions";
import type { CanonicalCardFactsV11, RetrievalContractV11, RetrievalContractRequirementV11 } from "./professor-sol-directed-types-v1-1";

type Card = { name: string; oracleText: string; typeLine?: string; printedPower?: number|string; manaValue?: number | null };
const landEntry = /\bwhenever (?:a|another|one or more) lands? (?:you control )?enters?\b|\blandfall\b/i;
const searchOnto = /search your library for [^.\n]*\b(?:land|forest|island|mountain|plains|swamp) cards?\b[^.\n]*onto the battlefield/i;
const multiple = /(?:\b(?:two|three|four|five|six|seven|eight|ten|x|that many|any number of|all|those|\d+)\b)[^.\n]*\b(?:land|forest|island|mountain|plains|swamp) cards\b[^.\n]*\b(?:them|those cards) onto the battlefield/i;
const extraPlay = /\bplay (?:(?:an|one|two|three|x|\d+) additional lands?|any number of lands?)\b/i;
const graveLand = /\bplay lands? from your graveyard|return [^.\n]*\bland cards?\b[^.\n]*graveyard (?:to your hand|to the battlefield)/i;
const typeNames = ["plains", "island", "swamp", "mountain", "forest"];
const typeColors = "WUBRG";

// Only credit a fetch for the ability that actually puts lands onto the battlefield.
// Landcycling, reveal-to-hand and generic mana-fixing do not generate another entry.
export function landFunction(text: string, identity: readonly string[]) {
  const search = text.match(searchOnto)?.[0].toLowerCase();
  const targets = search ? typeNames.filter(name => new RegExp("\\b" + name + "\\b").test(search)) : [];
  const colors = targets.filter(name => identity.includes(typeColors[typeNames.indexOf(name)]));
  const usable = !!search && (targets.length === 0 || colors.length > 0) &&
    /sacrifice (?:this land|it)\b[^:\n]*[:.][^\n]*search your library/i.test(text) &&
    !/destroy target [^.\n]*land[^:\n]*search your library/i.test(text);
  const bounce = /when (?:this land|[^,\n]+) enters[^,\n]*, return a land you control to its owner.s hand/i.test(text);
  const free = !/\{(?:[1-9]\d*|x|[WUBRG])\}[^:\n]*: [^\n]*search your library/i.test(text);
  const broad = !targets.length && /\bbasic land card\b/.test(search ?? "");
  return { fetch: usable, bounce, offColor: targets.length>0 && !colors.length, free, broad, targets, colors };
}

export function requestedFetchCount(landPlan:Record<string,unknown>, slots:number) {
  const rows = landPlan.architecture;
  const wanted = Array.isArray(rows) ? rows.reduce((n,row) => {
    const role=String(row?.role??"").replaceAll("_"," ");
    // "Fetchable duals" are targets, not searches. A mixed role ("fetches
    // and shocklands") gives no lower bound on searches by themselves.
    if(!/\bfetch(?:es|lands?)?\b/i.test(role) || /\b(?:fetchable|duals?|shocks?|shocklands?|fixers?|triomes?|targets?)\b/i.test(role))return n;
    return Number.isInteger(Number(row?.count)) ? n+Math.max(0,Number(row.count)) : n;
  },0) : 0;
  return Math.min(slots,wanted);
}

/** Maximum bipartite matching for the first target of each search land.
 * A typed dual is one card even if two different searches both find it.
 * This is an optimistic ceiling, before draws, ramp spells and repeat uses. */
export function basicTargetPressure(
  lands: {name:string;copies:number}[],
  entries: {name:string;isBasic:boolean;category:string}[],
  lookup: Map<string,Card>,
) {
  const byName=new Map(entries.map(e=>[e.name,e]));
  const choices=lands.flatMap(land=>{
    const basic=!!byName.get(land.name)?.isBasic;
    const type=basic?land.name:(lookup.get(land.name)?.typeLine??"").split("//")[0];
    const words=type.toLowerCase().split(/\s+/);
    return Array.from({length:Math.min(land.copies,99)},()=>({basic,words}));
  });
  const requests=lands.flatMap(l=>{
    if(!l.copies||byName.get(l.name)?.category!=="fetch")return [];
    const text=lookup.get(l.name)?.oracleText??"";
    const search=text.match(searchOnto)?.[0];
    if(!search)return [];
    const basic=/\bbasic\b/i.test(search);
    const {targets}=landFunction(text,[]);
    if(!basic&&!targets.length)return [];
    const legal=choices.flatMap((c,i)=> (!basic||c.basic) &&
      (!targets.length||targets.some(t=>c.words.includes(t)))?[i]:[]);
    return [{name:l.name,basic,legal}];
  });
  const used=new Map<number,number>();
  function allocate(index:number,seen:Set<number>):boolean {
    for(const slot of requests[index].legal){
      if(seen.has(slot))continue;
      seen.add(slot);
      const owner=used.get(slot);
      if(owner==null||allocate(owner,seen)){
        used.set(slot,index);
        return true;
      }
    }
    return false;
  }
  for(let i=0;i<requests.length;i++)allocate(i,new Set());
  return {
    capacity:choices.filter(c=>c.basic).length,
    basicOnly:requests.filter(r=>r.basic).length,
    searches:requests.length,
    maxDistinctFirstTargets:used.size,
    deficit:requests.length-used.size,
    noPrintedTarget:requests.filter(r=>!r.legal.length).map(r=>r.name),
    limits:"One target per search before draws. Shared typed lands count once. Check multi-card searches, other restrictions, ramp spells and replay separately."
  };
}

export function landGoal(contract: RetrievalContractV11, commander: Card) {
  return {
    requestedFetches: requestedFetchCount(contract.landPlan,contract.landSlotsRequired),
    landfall: landEntry.test(commander.oracleText) || /\blandfall\b|land entr(?:y|ies)|lands? entering/i.test(contract.strategicThesis),
  };
}

export function multipleEntries(text: string) {
  return (searchOnto.test(text) && multiple.test(text)) ||
    /return all land cards from your graveyard to the battlefield/i.test(text);
}

type Features = ReturnType<typeof profile>;
export function signalCard(card: Card): Features {
  const p = profile({...card,typeLine:card.typeLine ?? ""});
  if (multipleEntries(card.oracleText) || searchOnto.test(card.oracleText)) p.makes.add("landfall");
  if (landEntry.test(card.oracleText) && !/lands? an opponent controls? enters?/i.test(card.oracleText))
    p.uses.add("landfall");
  return p;
}

// Compile the commander's actual trigger or replacement condition. Each
// predicate works on a candidate by itself. These are possible inputs, never
// evidence that the spell has resolved or the board state is achievable.
type Demand = {
  event:string;
  role:RegExp;
  accepts:(card:Card)=>boolean;
};
const frontType = (c:Card)=>(c.typeLine??"").split("//")[0].trim();
const typeWords = (c:Card)=>frontType(c).toLowerCase().split(/\s+/);
const creature = (c:Card)=>/\bCreature\b/.test(frontType(c));
const changeling = (c:Card)=>/^\s*changeling\b/im.test(c.oracleText);
const matchesType = (kind:string,c:Card) => {
  const words=typeWords(c);
  if(kind==="historic") return ["artifact","legendary","saga"].some(t=>words.includes(t));
  if(kind==="noncreature")return !creature(c);
  if(kind==="permanent")return !words.includes("instant")&&!words.includes("sorcery");
  return words.includes(kind);
};
const creatureTypes = (s:string) => s.split(/\s*(?:,|\band\/or\b|\band\b|\bor\b)\s*/i)
  .map(x=>x.trim().toLowerCase()).filter(Boolean);
const countsType = (plurals:string[],card:Card)=>{
  if(!creature(card))return false;
  if(changeling(card))return true;
  return typeWords(card).some(t=>plurals.some(plural=>plural===t || plural===t+"s" ||
    plural===t+"es" || (t.endsWith("y") && plural===t.slice(0,-1)+"ies") ||
    (t.endsWith("f")&&plural===t.slice(0,-1)+"ves")));
};

export function commanderDemands(commander: Card) {
  const text = commander.oracleText ?? "";
  const demands:Demand[]=[];
  // A cast trigger excludes a token made by an unrelated spell, even when
  // that token has the requested type. A printed type still needs paying for.
  for(const m of text.matchAll(/whenever you cast (?:or copy )?(?:an?|another|your (?:first|second|third)) ([A-Za-z, -]{1,60}?) spell\b/gi)){
    const kinds=creatureTypes(m[1]);
    demands.push({
      event:m[0],role:/spell|cast|engine|cheap|tribal|kindred/i,
      accepts:c=>!/\bLand\b/.test(frontType(c)) && kinds.some(k=>k.split(" ").every(t=>matchesType(t,c)))
    });
  }
  for(const m of text.matchAll(/whenever (?:another|an?) (nontoken )?([A-Z][a-z-]+) you control (enters|deals combat damage|dies|becomes tapped)/gi)){
    const kind=m[2].toLowerCase();
    if(["creature","land","artifact","enchantment","permanent","token"].includes(kind))continue;
    demands.push({
      event:m[0],role:/creature|tribal|kindred|bodies|density|attack|enabl/i,
      accepts:c=>creature(c)&&(typeWords(c).includes(kind)||changeling(c))
    });
  }
  for(const m of text.matchAll(/(?:the )?number of ([A-Z][a-z-]+(?:,? (?:and\/or |or |and )?[A-Z][a-z-]+)*) you control/g)){
    const types=creatureTypes(m[1]);
    if(types.some(t=>/^(?:lands|plains|forests|islands|swamps|mountains|treasures|clues|foods|sagas|auras|equipment|gates|vehicles|artifacts)$/.test(t))) continue;
    demands.push({
      event:m[0],role:/creature|tribal|kindred|bodies|density|count/i,
      accepts:c=>countsType(types,c)
    });
  }
  if(/creature attacking causes/i.test(text))
    demands.push({event:"attack triggers",role:/attack|combat/i,accepts:c=>/\bwhenever (?:you attack|[^,\n]*?\battacks?\b)/i.test(c.oracleText) && !/whenever an opponent attacks/i.test(c.oracleText)});
  if(/creature dying causes/i.test(text))
    demands.push({event:"death triggers",role:/death|aristocrat|payoff/i,accepts:c=>/\bwhen(?:ever)? [^,\n]*?\bdies?\b/i.test(c.oracleText)});
  if(/whenever (?:another |a |one or more )creatures?(?: you control)? (?:dies|die)\b/i.test(text))
    demands.push({event:"activated creature sacrifice",role:/sacrifice|outlet/i,accepts:c=>/\bsacrifice (?:a|another|one or more) creatures?:/i.test(c.oracleText)});
  if(/you play a card from exile/i.test(text))
    demands.push({event:"permission to play from exile",role:/exile|impulse/i,accepts:c=>/exile [^.\n]*top [^.\n]*your library[^:\n]*you may (?:play|cast)/i.test(c.oracleText)});
  if(/tokens? would be created under your control|whenever you create (?:a|one or more) tokens?/i.test(text))
    demands.push({event:"token creation",role:/token|produc/i,accepts:c=>/\b(?:create [^.\n]*\btokens?\b|investigate)\b/i.test(c.oracleText)&&!/\b(?:opponent|they|its controller|that player) creates? /i.test(c.oracleText)});
  if(/whenever you sacrifice a permanent/i.test(text))
    demands.push({event:"sacrifice costs",role:/sacrifice|outlet/i,accepts:c=>/\bsacrifice [^.\n]+:/i.test(c.oracleText)});
  return demands;
}

// A search widening pass for scarce event sources. Discover by rules across the
// entire legal corpus. Keep unrelated slots (e.g. countermagic) untouched.
export function fuelSlots(requirements: RetrievalContractRequirementV11[], landfall: boolean) {
  if (!landfall) return [];
  return requirements.filter(r =>
    /\bramp\b|land (?:entry|entries|acceleration|ramp|search|recursion)|mana acceleration|landfall (?:enabler|engine)/i.test(
      (r.requirementId+" "+r.primaryRole).replaceAll("_"," ")));
}

/** Generic creature recovery, not self-recursion or a creature of an unrelated tribe. */
export function returnsCreatures(c:Card) {
  return /(?:return|put) [^.\n]*\b(?:target|all|each|a|two|three|x|of) creature cards? (?:with [^.\n]*? )?(?:from|in) (?:your|a|all|each|any) graveyards? [^.\n]*(?:hand|battlefield)|copy of (?:target|a) creature card in your graveyard/i.test(c.oracleText);
}

export function findLandFuel(corpus: CanonicalCardFactsV11[]) {
  return corpus.filter(c=>multipleEntries(c.oracleText) && !/each player searches|opponent searches/i.test(c.oracleText))
    .sort((a,b)=>{
      const rank=(c:CanonicalCardFactsV11) =>
        (c.manaValue ?? 10) + (/\b(?:unless|kicker|whenever|if [^,]*, you may|equal to)\b/i.test(c.oracleText)?2:0)
          - (/that many land cards|return all land cards/i.test(c.oracleText)?3:0)
          - (/\b(?:instant|sorcery)\b/i.test(c.typeLine)?3:0)
          + (/\b(?:opponent|entwine|suspend)\b/i.test(c.oracleText)?4:0);
      return rank(a)-rank(b)||a.name.localeCompare(b.name);
    }).slice(0,10);
}

export function eventSupport(cards: Card[], signals = cards.map(signalCard)) {
  const commander = signals[0];
  if (!commander) return [];
  const evidence = (signal:Signal,direction:"supplies"|"uses")=>{
    const hits = signals.slice(1).filter(s => (direction==="supplies"?s.uses:s.makes).has(signal));
    return {
      commander: direction, event:signal, candidateCount:hits.length,
      examples:hits.slice(0,5).map(c=>c.name),
    };
  };
  return [
    ...Array.from(commander.uses,s=>evidence(s,"uses")),
    ...Array.from(commander.makes,s=>evidence(s,"supplies")),
  ];
}

/** Multivariate hypergeometric count. Search lands are a subset of lands,
 * so subtract land choices with no search rather than multiplying marginal odds. */
export function jointEngineAccess(lands:number,lowCostInputs:number,requiredSearchPool?:number) {
  if(![lands,lowCostInputs,requiredSearchPool??0].every(n=>Number.isInteger(n)&&n>=0) ||
      lands+lowCostInputs>99 || (requiredSearchPool??0)>lands)return undefined;
  const ways=(n:number,k:number)=>{
    if(k<0||k>n)return 0;
    let w=1;
    for(let i=1;i<=k;i++)w=w*(n+1-i)/i;
    return w;
  };
  let one=0,two=0;
  for(let l=4;l<11;l++){
    const landChoices=ways(lands,l)-(requiredSearchPool!=null?ways(lands-requiredSearchPool,l):0);
    for(let q=1;q<=11-l;q++){
      const count=landChoices*ways(lowCostInputs,q)*ways(99-lands-lowCostInputs,11-l-q);
      one+=count;
      if(q>=2)two+=count;
    }
  }
  const percent=(count:number)=>Math.round(count*10000/ways(99,11))/100;
  return {
    firstElevenNaturalCards:true,minimumLands:4,requireOneSearchFrom:requiredSearchPool,
    oneOrMoreInputsPct:percent(one),twoOrMoreInputsPct:percent(two),
    limits:"Printed nonland inputs of mana value 2 or less. Draw access only, before mulligans, tutors or extra draws. Does not verify payment, order, timing, board survival or search success."
  };
}

export function engineEvidence(cards: Card[], colors:string[], landfall: boolean, selected?:{landCount:number;nonlands:{name:string}[]}) {
  const find=(test:(c:Card)=>boolean)=>cards.slice(1).filter(test).map(c=>c.name);
  const outlets=find(c=>/sacrifice [^:\n]*creature[^:\n]*:[^\n]*\bpower\b/i.test(c.oracleText));
  const zeroTokens=find(c=>/create[s]? [^.\n]*\b0\/\d+[^.\n]*creature tokens?\b/i.test(c.oracleText));
  const landCards=cards.filter(c=>/\bLand\b/.test((c.typeLine??"").split("//")[0])).map(c=>({name:c.name,...landFunction(c.oracleText,colors)}));
  const active = landfall || landEntry.test(cards[0]?.oracleText??"");
  // Distinguish the controller filling their own graveyard from a threat to a
  // particular library. An instruction can match multiple categories by mode.
  const mill=(re:RegExp)=>cards.filter(c=>re.test(c.oracleText)).map(c=>c.name);
  const targets={
    own:mill(/(?:^|[:,.]\s*|\byou (?:may )?)mill (?:a|one|two|three|four|five|six|seven|eight|nine|ten|\d+|X|that many|cards?)/im),
    oneTarget:mill(/target (?:player|opponent) mills\b/i),
    eachOpponent:mill(/each opponent mills\b/i),
    eachPlayer:mill(/each player mills\b/i),
    chosenPlayers:mill(/(?:any number of|one or more|up to \w+) target (?:players|opponents) (?:each )?mill\b/i),
  };
  const animation=find(c=>/noncreature artifacts? [^.\n]*becomes? (?:an? )?\d+\/\d+/i.test(c.oracleText));
  const conditions=cards.flatMap(c=>c.oracleText.split("\n").filter(s=>/\b(?:wins?|loses?) the game\b/i.test(s))
    .map(rule=>({name:c.name,rule:rule.slice(0,390)}))).slice(0,5);
  const events = eventSupport(cards);
  const spells=selected?new Set(selected.nonlands.map(c=>c.name)):null;
  const selectedSpells=spells?cards.slice(1).filter(c=>spells.has(c.name)):null;
  const printedInputs=commanderDemands(cards[0]??{name:"",oracleText:""}).map(d=>{
    const eligible=(selectedSpells??cards.slice(1)).filter(d.accepts);
    const atMostTwoMana=eligible.filter(c=>c.manaValue!=null && c.manaValue<=2).length;
    const openingAccess=selected && selectedSpells && selectedSpells.length===selected.nonlands.length &&
      selected.landCount+selectedSpells.length===99
      ?jointEngineAccess(selected.landCount,atMostTwoMana,active?landCards.filter(c=>c.fetch).length:undefined)
      :undefined;
    return {event:d.event,printedCandidates:eligible.length,atMostTwoMana,openingAccess,examples:eligible.slice(0,6).map(c=>c.name)};
  });
  return {
    events,
    printedInputs,
    millDirection:Object.values(targets).some(names=>names.length)?{
      ...targets,
      instruction:"Mill with no other subject puts your own cards in your graveyard. Do not count it as pressure against opponents. Single-target effects affect just one library per trigger. A player with an empty library normally loses when they next fail to draw."
    }:undefined,
    animateArtifacts:animation.length?{
      cards:animation,
      instruction:"Only noncreature artifacts change, not existing artifact creatures. Becoming a creature does not grant haste. Attack only with untapped permanents controlled since your turn began unless a separate ability permits it. Subtract tapped mana sources."
    }:undefined,
    printedGameEndRules:conditions.length?conditions:undefined,
    landEngine:active?{
      fetches:landCards.filter(c=>c.fetch).map(c=>c.name),
      bounce:landCards.filter(c=>c.bounce).map(c=>c.name),
      multipleEntries:find(c=>multipleEntries(c.oracleText)),
      extraPlays:find(c=>extraPlay.test(c.oracleText)),
      landRecovery:find(c=>graveLand.test(c.oracleText)),
      instruction:"Sequence a burst and count actual entries with payoffs active. Check untapped colors, life, targets left and land plays. A fetch supplies a second entry only on successful search. Replaying a self-bouncing land consumes one play per entry without growing mana. Replacing lands can supply triggers without net ramp. Keep enough repeatable fuel and multiple-entry spells alongside cheap acceleration."
    }:undefined,
    powerCosts:outlets.length?{
      outlets,zeroTokens,zeroPower:find(c=>c.printedPower===0||c.printedPower==="0").slice(0,18),
      instruction:"For power-based sacrifice output, an unmodified 0-power creature or token gives zero. Check current power, not toughness. Subtract consumed engine pieces and calculate remaining output per opponent before calling this a fallback."
    }:undefined,
    limits:"These are candidate relationships from rules text. Check costs, restrictions, target, zone, timing and prerequisites. Omitted roles are unknown."
  };
}

// Keep scarce engine inputs in ordinary optimizations. Repairs and explicit
// player instructions take precedence. Membership alone cannot establish a win.
export function lostEngineInput(commander:Card, cards: Card[], cut:Card, add:Card, landfall:boolean) {
  const active = landfall || landEntry.test(commander.oracleText);
  if (active && multipleEntries(cut.oracleText) && !multipleEntries(add.oracleText) &&
      cards.filter(c=>multipleEntries(c.oracleText)).length<=3) return "LOSES_SCARCE_MULTI_LAND_ENTRY";
  for(const demand of commanderDemands(commander)){
    if(demand.accepts(cut)&&!demand.accepts(add)&&!cards.some(c=>c.name!==cut.name && demand.accepts(c)))
      return "LOSES_LAST_EVENT_SOURCE:"+demand.event;
  }
  const needs = signalCard(commander).uses;
  if (!needs.size) return;
  const old = signalCard(cut), next = signalCard(add);
  for (const event of needs) {
    if (event==="landfall" || !old.makes.has(event) || next.makes.has(event)) continue;
    if (!cards.some(c=>c.name!==cut.name && signalCard(c).makes.has(event))) return "LOSES_LAST_EVENT_SOURCE:"+event;
  }
}
