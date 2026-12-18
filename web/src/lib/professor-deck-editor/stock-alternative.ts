import type { ThemeCard } from "./retheme";
import type { Tool } from "./assistant-tools";
import { mechanicFeatures } from "../semantic-visualization/mechanic-features";
import { matchProfessorDeckCardsInStoreInventory } from "../deck-synthesis/professor-brew-inventory-match-v4-3-v1";

function effects(c:ThemeCard){
  const features=mechanicFeatures(c.text);
  const tags=new Set(features.outcome);
  // "Add one mana of any color" and "Add {C}" are different Oracle
  // spellings of the same core job. Keep one-shot sources distinct.
  if(/\{T\}:\s*Add\b/i.test(c.text))tags.add("tap for mana");
  if(/\bexile target\b|\bdestroy target\b/i.test(c.text))tags.add("remove a permanent");
  if(/\bdraw (?:a|two|three|X) cards?/i.test(c.text))tags.add("draw cards");
  return tags;
}
export function closeMatches(base:ThemeCard,pool:ThemeCard[],colors:string,excluded:ReadonlySet<string>){
  const kind=base.types.match(/\b(?:Artifact|Creature|Instant|Sorcery|Enchantment|Land|Planeswalker|Battle)\b/)?.[0];
  if(!kind)return [];
  const wanted=effects(base);
  if(!wanted.size)return [];
  return pool.flatMap(c=>{
    if(c.id===base.id||excluded.has(c.name)||!c.types.includes(kind)||c.ci.some(k=>!colors.includes(k)))return [];
    const tags=effects(c);
    const common=[...tags].filter(t=>wanted.has(t));
    if(!common.length||wanted.has("tap for mana")&&!tags.has("tap for mana"))return [];
    const score=5*common.length/(wanted.size+tags.size-common.length)-Math.abs(c.mv-base.mv)-(c.mv>base.mv?1:0);
    return score>0?[{c,score}]:[];
  }).sort((a,b)=>b.score-a.score||(b.c.pop??0)-(a.c.pop??0)||a.c.name.localeCompare(b.c.name));
}

// The model identifies the reference card and intent. Compare real, eligible
// shelf offers privately before naming a candidate. The UI requotes it.
export async function alternativeInStock(slug:string,pool:ThemeCard[],tool:Tool,excluded:ReadonlySet<string>){
  const base=pool.find(c=>c.name===tool.name);
  if(!base||tool.to==null)return;
  const nearby=closeMatches(base,pool,tool.to,excluded).slice(0,300);
  if(!nearby.length)return;
  const oracleIds=Object.fromEntries(nearby.map(({c})=>[c.name,c.id]));
  const available=await matchProfessorDeckCardsInStoreInventory({storeSlug:slug,cardNames:Object.keys(oracleIds),oracleIds,checkOnly:true});
  const names=new Set(available.inStockNames);
  const candidates=nearby.filter(({c})=>names.has(c.name)).slice(0,30);
  if(!candidates.length)return;
  const stock=await matchProfessorDeckCardsInStoreInventory({storeSlug:slug,cardNames:candidates.map(({c})=>c.name),oracleIds});
  for(const {c} of candidates){
    const entry=stock.inventoryByName[c.name];
    if(!entry)continue;
    const offer=(entry.shelfCopies??[entry]).some(o=>o.cartEligible&&o.quantity>0&&o.inventoryItemId&&!o.inventoryItemId.startsWith("catalog:")&&
      o.onlineQty!=null&&o.listPrice!=null&&o.listPrice>0&&o.listPrice<=(tool.maxSubtotal??Infinity));
    if(offer)return c;
  }
}
