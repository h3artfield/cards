import type { DeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import { lookupGoldenByName } from "../../../scripts/lib/load-golden-catalog-index";
import { isFastMana, isGameChanger, isMassLandDenial } from "../bracket-policy/december-2026";
import { isPlayableInCommanderFormat } from "../deck-builder/commander-format-legality-snapshot-v1";
import { manaChange, manaHealth, manaScreen, manaTrial, type ManaCard } from "../professor-deck-editor/mana-health";
import { basicTargetPressure, landFunction } from "./professor-engine-evidence";
import type { priceBuild } from "./professor-budget-server";
import { ordinaryFixingLand } from "./professor-sol-directed-land-mana-quality-v1";
import type { LandPoolV11, SolDirectedConstructedDeckV11 as Deck } from "./professor-sol-directed-types-v1-1";

type List = Deck & {partner?:Deck["commander"]};
type Health = ReturnType<typeof manaHealth>;
type Swap = {cut:string;add:string;reason:string};

function readCard(catalog: DeckResolutionCatalog, name:string, oracleId?:string): ManaCard {
  const card = (oracleId && catalog.byOracleId.get(oracleId)) || lookupGoldenByName(catalog,name);
  const front = card?.cardFaces?.[0];
  const back = card?.layout==="modal_dfc" ? card.cardFaces?.[1] : undefined;
  const typeLine = front?.typeLine || card?.typeLine?.split("//")[0] || "";
  const flexLand = !!back && /\bLand\b/.test(back.typeLine ?? "");
  return {
    name, typeLine, land:/\bLand\b/.test(typeLine), flexLand,
    manaCost:front?.manaCost ?? card?.manaCost,
    oracleText:front?.oracleText ?? card?.oracleText ?? "",
    ...(flexLand ? {landType:back.typeLine,landText:back.oracleText} : {}),
    produces:card?.producedMana, colorIdentity:card?.colorIdentity,
    mv:card?.manaValue ?? null, isCommander:false, quantity:1, unknown:!card,
  };
}

export function buildManaCards(deck:List,catalog:DeckResolutionCatalog):ManaCard[] {
  const leaders = deck.partner ? [deck.commander,deck.partner] : [deck.commander];
  return [
    ...leaders.map(c=>({...readCard(catalog,c.name,c.oracleId),isCommander:true,colorIdentity:c.colorIdentity})),
    ...deck.nonlands.map(c=>readCard(catalog,c.name,c.oracleId)),
    ...deck.lands.map(c=>({...readCard(catalog,c.name),land:true,quantity:c.copies})),
  ];
}

function physicalSlots(cards:ManaCard[]){
  return cards.flatMap(c=>Array.from({length:c.quantity},()=>({...c,quantity:1})));
}

export function pairedManaTrial(deck:List,catalog:DeckResolutionCatalog,swaps:readonly Swap[],trials=640,seed=17413){
  const slots=physicalSlots(buildManaCards(deck,catalog));
  const before=manaTrial(slots,trials,seed);
  for(const swap of swaps){
    const i=slots.findIndex(c=>c.land&&!c.isCommander&&c.name===swap.cut);
    if(i===-1)throw Error("Missing land in mana rehearsal: "+swap.cut);
    slots[i]=readCard(catalog,swap.add);
  }
  return {before,after:manaTrial(slots,trials,seed)};
}

export function buildManaEvidence(deck:List,catalog:DeckResolutionCatalog){
  const {reliable,lands,tapped,fetches,deadFetches,ramp,rows,commander,turn,tested}=manaTrial(buildManaCards(deck,catalog),512);
  if (!reliable) return {reliable, note:"Incomplete mana data. Check Oracle costs and land text manually."};
  return {reliable,lands,tapped,fetches,deadFetches,ramp,rows,
    commanderRehearsal:tested?{turn,trials:tested,estimatedPercent:commander,assumption:"Sampled mana by printed cost with land sequencing, eligible fetch targets and modeled early ramp. No mulligan or disruption. Not a gameplay result."}:null,
    note:"Planning estimates. Pressure is a relative shortfall, not odds. Effective supply discounts delays and includes early ramp. Count fetches only with live targets and avoid spending a dual twice. Check color timing and the spell that powers each ramp line."};
}

// The critic evaluates edits sequentially. A later swap must stand on the mana
// left by earlier swaps. Explicit named exchanges are handled by the caller.
export function manaSwapRisk(before:List,after:List,catalog:DeckResolutionCatalog,swap:Swap){
  const current=buildManaCards(before,catalog);
  const proposed=buildManaCards(after,catalog);
  const prior=manaHealth(current);
  const next=manaHealth(proposed);
  const risk=manaChange(prior,next).risk;
  if(risk)return risk;
  if(!prior.reliable || !next.reliable)return;
  if(next.score<prior.score-1 || next.ramp<prior.ramp && next.score<prior.score-.35)return "WEAKENS_MANA_ACCESS";
  const slots=physicalSlots(current);
  const out=slots.find(c=>!c.isCommander&&key(c.name)===key(swap.cut));
  const add=proposed.find(c=>!c.isCommander&&key(c.name)===key(swap.add));
  if(out&&add&&!manaScreen(slots)(out,{...add,quantity:1}))return "DELAYS_COMMANDER_MANA";
}

const plainBasic=/^(Plains|Island|Swamp|Mountain|Forest|Wastes)$/;
const key=(s:string)=>s.toLowerCase().replaceAll("’","'").split(" //")[0].trim();
const numberOf=(deck:List,name:string)=>deck.lands.find(l=>l.name===name)?.copies??0;
function exchange(deck:List,cut:string,add:string):List {
  const lands=deck.lands.map(c=>({...c,copies:c.copies+Number(c.name===add)-Number(c.name===cut)})).filter(c=>c.copies>0);
  if(!lands.some(c=>c.name===add))lands.push({name:add,copies:1});
  return {...deck,lands};
}

// Only plain fixing lands are interchangeable. Never take a fetch, a combo
// piece, a utility effect, a snow land or a spell/land for a better number.
function simpleFixer(c:ManaCard){
  if(plainBasic.test(c.name))return true;
  return c.land && !c.flexLand && !c.name.includes("//") && ordinaryFixingLand(c.typeLine,c.oracleText);
}

export type BuildManaOptions = {
  deck:List; catalog:DeckResolutionCatalog; landPool:Pick<LandPoolV11,"entries">;
  accepts:(candidate:Deck)=>boolean;
  prohibitedOracleIds?:readonly string[]; previous?:readonly Swap[];
  preferences?:string; minBasics?:number; maxChanges?:number;
  // Remaining spend is in cents. Marginal pricing understands owned copies.
  budget?:{remaining:number;cents:(name:string,copy:number)=>number|undefined};
};

export function tuneBuildMana(args:BuildManaOptions) {
  const {catalog,landPool}=args;
  let deck=args.deck;
  const original=buildManaCards(deck,catalog);
  const before=manaHealth(original);
  let after=before;
  const swaps:Swap[]=[];
  const result=()=>({deck,before,after,swaps,changes:swaps.map(s=>s.cut+" → "+s.add)});
  const preferences=(args.preferences??"").toLowerCase().replaceAll("’","'");
  if(!before.reliable || !before.rows.length || !deck.lands.length ||
    /(?:keep|preserve|don.t change|do not change|no changes to|leave) (?:all |my |the )?(?:lands|land base|mana base)|\b(?:only basics|basics only|basic lands only|only basic lands)\b/.test(preferences))return result();
  const leaders=deck.partner?[deck.commander,deck.partner]:[deck.commander];
  const identity=[...new Set(leaders.flatMap(c=>c.colorIdentity))];
  const blocked=new Set(args.prohibitedOracleIds);
  const spent=new Set((args.previous??[]).map(s=>s.cut));
  const keep=new Set((args.previous??[]).map(s=>s.add));
  const fixed=original.slice(0,original.length-deck.lands.length);
  const originals=original.slice(fixed.length);
  const facts=new Map(originals.map(c=>[c.name,c]));
  const entries=landPool.entries.filter(e=>{
    if(!e.resolved || !e.maxCopies || blocked.has(e.oracleId) || preferences.includes(key(e.name)))return false;
    const card=catalog.byOracleId.get(e.oracleId);
    if(!card || !catalog.paperByOracleId.get(e.oracleId)?.paperEligible || !isPlayableInCommanderFormat(card) ||
      card.canonicalName!==e.name || card.colorIdentity.some(k=>!identity.includes(k)))return false;
    if(isGameChanger(e.name)||isMassLandDenial(e.name)||isFastMana(e.name)||e.bounce)return false;
    const candidate=readCard(catalog,e.name,e.oracleId);
    if(!simpleFixer(candidate))return false;
    facts.set(e.name,candidate);
    return true;
  });
  const pool=landPool.entries.map(e=>{
    const c=facts.get(e.name);
    return c&&landFunction(c.oracleText,identity).fetch ? {...e,category:"fetch"} : e;
  });
  const pressure=(d:List)=>basicTargetPressure(d.lands,pool,facts);
  const cards=(d:List)=>[...fixed,...d.lands.map(l=>{
    const c=facts.get(l.name)!;
    return c.quantity===l.copies?c:{...c,quantity:l.copies};
  })];
  const locked=(name:string)=>preferences.includes(key(name));
  let remaining=args.budget?.remaining??Infinity;
  // Hold the physical draw positions fixed as each candidate changes a slot.
  // Otherwise merging two basic-land rows would reshuffle unrelated cards.
  const slots=physicalSlots(original);
  let baseline:number|null|undefined;
  for(let i=0;i<(args.maxChanges??4);i++){
    const candidates:{trial:List;score:Health;swap:Swap;delta:number}[]=[];
    const basics=deck.lands.reduce((n,l)=>n+(plainBasic.test(l.name)?l.copies:0),0);
    const prior=pressure(deck);
    for(const {name:cut,copies} of deck.lands){
      const out=facts.get(cut)!;
      if(keep.has(cut)||locked(cut)||!simpleFixer(out))continue;
      if(plainBasic.test(cut) && copies===1)continue;
      for(const entry of entries){
        const add=entry.name;
        if(spent.has(add)||add===cut||numberOf(deck,add)>=entry.maxCopies)continue;
        if(plainBasic.test(cut)&&!entry.isBasic&&basics<=Math.max(args.minBasics??0,prior.basicOnly+2))continue;
        const oldPrice=args.budget?.cents(cut,copies),newPrice=args.budget?.cents(add,numberOf(deck,add)+1);
        if(args.budget && (oldPrice==null||newPrice==null))continue;
        const delta=(newPrice??0)-(oldPrice??0);
        if(delta>remaining)continue;
        const trial=exchange(deck,cut,add);
        const score=manaHealth(cards(trial));
        if(!score.reliable || score.score<after.score+.05 || score.deadFetches>after.deadFetches ||
          score.tapped>after.tapped || score.ramp<after.ramp ||
          manaChange(after,score).risk || manaChange(before,score).risk)continue;
        const gain=score.rows.map(r=>({color:r.color,extra:r.effective-(after.rows.find(t=>t.color===r.color)?.effective??0)}))
          .filter(r=>r.extra>0).map(r=>r.color);
        const reason=gain.length?"Improves access to "+gain.join("/")+" without adding a tapped land.":"Fewer delayed land drops.";
        candidates.push({trial,score,swap:{cut,add,reason},delta});
      }
    }
    // Avoid buying a premium dual to capture a negligible fraction of a point.
    const value=(c:typeof candidates[number])=>c.score.score-.25*Math.log1p(Math.max(0,c.delta)/100);
    candidates.sort((a,b)=>value(b)-value(a)||a.delta-b.delta||
      a.swap.add.localeCompare(b.swap.add)||a.swap.cut.localeCompare(b.swap.cut));
    let checked=0;
    const winner=candidates.find(c=>{
      if(checked>=6 || value(c)<=after.score || pressure(c.trial).deficit>prior.deficit || !args.accepts(c.trial))return false;
      checked++;
      if(baseline===undefined)baseline=manaTrial(slots,640,17413).commander;
      const slot=slots.findIndex(s=>s.land&&!s.isCommander&&s.name===c.swap.cut);
      if(slot===-1)return false;
      const old=slots[slot];
      slots[slot]={...facts.get(c.swap.add)!,quantity:1};
      if(baseline!=null){
        const rehearsal=manaTrial(slots,640,17413).commander;
        if(rehearsal==null || rehearsal<baseline){
          slots[slot]=old;
          return false;
        }
        baseline=rehearsal;
      }
      return true;
    });
    if(!winner)break;
    remaining-=winner.delta;
    spent.add(winner.swap.cut);
    keep.add(winner.swap.add);
    swaps.push(winner.swap);
    deck=winner.trial;
    after=winner.score;
  }
  return result();
}

export async function priceManaChanges(deck:List,assess:Awaited<ReturnType<typeof priceBuild>>){
  if(!assess.hard)return {remaining:Infinity,cents:assess.cents};
  const {limits,amounts,unknown}=await assess(deck);
  const caps=[limits.Lands?.max==null?Infinity:limits.Lands.max-amounts.Lands,
    limits.Total?.max==null?Infinity:limits.Total.max-amounts.Total];
  const remaining=Math.min(...caps);
  const unknownCost=unknown.some(n=>limits.Total?.max!=null ||
    limits.Lands?.max!=null&&deck.lands.some(l=>l.name===n));
  return {remaining:unknownCost?-Infinity:remaining,cents:assess.cents};
}
