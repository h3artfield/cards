import type { Piece } from "./workshop";
import type { Brief } from "./fit-brief";
import {families} from "../semantic-visualization/creature-language";

// Criteria shared by discovery and scoring. Match effects, not card names.
// A saved choice stays fixed when the player changes cards or commanders.
const engines:Record<string,RegExp>={
  "Landfall":/\blandfall\b|whenever (?:a|one or more) lands? enters? (?:the battlefield )?under your control/i,
  "Mill":/\b(?:mills? (?:a |an |that |twice |half |cards|x\b|\d+|three|two|four|one|five|ten|seven|eight|six|nine)|mill(?:ed|s)? this way|would mill|cards? (?:are|is) put into .{0,35}graveyards? from .{0,22}librar)/i,
  "Token creation":/\bcreate(?:s)?\b[^.\n]*\btokens?\b/i,
  "Sacrifice outlets":/\bsacrifice (?:another |an? |one or more |two |x )[^.:\n]{0,55}(?:creature|permanent|artifact|token)s?[^.:\n]{0,24}:/i,
  "Death triggers":/\bwhenever [^.\n]{1,95}\bdies?\b/i,
  "Graveyard returns":/\breturn [^.\n]{0,100}from (?:your|a|the) graveyard/i,
  "Combat damage triggers":/\bwhenever [^.\n]{1,105}deals? combat damage/i,
  "Spell triggers":/\bwhenever you cast (?:an? |your |one or more )?(?:instant|sorcery|noncreature)/i,
  "Poison":/\b(?:infect|toxic \d+|poison counters?)\b/i,
  "+1/+1 counters":/\+1\/\+1 counters?\b/i,
  "Treasure":/\btreasure(?:s)?\b/i,
  "Equip":/\bequip(?:ped creature| \{|—)/i,
  "Blink":/exile [^.\n]*?(?:creature|permanent)[^.\n]*?return [^.\n]*?(?:battlefield|control)/i,
  "Lifegain payoffs":/whenever you gain life|if you gained [^.\n]*life/i,
  "Discard":/\bdiscards? (?:a |an |two |three |their |that |cards?)/i,
  "Extra combat":/\badditional combat (?:phase|step)/i,
  "Deathtouch":/\bdeathtouch\b/i
};
export const engineNames=Object.keys(engines);
export function engineMatch(title:string,card:Pick<Piece,"oracleText">){
  return Object.hasOwn(engines,title)&&engines[title].test(card.oracleText??"");
}
export const artistName=(name:string)=>name.trim().normalize("NFKC").replaceAll("’","'").toLowerCase();
export type Pattern={kind:"Creature type"|"Strategy"|"Artist"|"Family"; name:string; cards:string[]; brief:Brief};
export function findPatterns(cards:Piece[],artists:ReadonlyMap<string,string>=new Map()){
  const groups=new Map<string,Pattern>();
  function add(kind:Pattern["kind"],name:string,card:Piece,brief:Brief){
    const key=kind+" "+artistName(name);
    if(!groups.has(key))groups.set(key,{kind,name,cards:[],brief});
    groups.get(key)!.cards.push(card.name);
  }
  const creatures=new Set<string>();
  for(const c of new Map(cards.map(c=>[c.name,c])).values()){
    if(c.unknown)continue;
    const type=(c.typeLine??"").split(" // ")[0];
    if(/\bCreature\b/i.test(type)){
      const types=type.split("—")[1]?.trim().split(/\s+/)??[];
      for(const t of types){
        if(!t||creatures.has(c.name+"|"+t))continue;
        creatures.add(c.name+"|"+t);
        add("Creature type",t,c,{mode:"type",terms:t,title:t,art:t.toLowerCase()});
      }
      for(const f of families)if(types.some(t=>f.types.includes(t)))add("Family",f.title,c,{mode:"type",terms:f.title,title:f.title,art:f.art});
    }
    for(const title of engineNames)if(engineMatch(title,c))add("Strategy",title,c,{mode:"engine",terms:title,title});
    const artist=artists.get(c.name)?.trim();
    if(artist&&!/^(unknown|unavailable|various|n\/a)/i.test(artist))add("Artist",artist,c,{mode:"artist",terms:artist,title:artist});
  }
  const ranked=[...groups.values()].filter(g=>g.cards.length>=2).sort((a,b)=>b.cards.length-a.cards.length||a.name.localeCompare(b.name));
  return ranked.filter(g=>g.kind!=="Family"||!ranked.some(h=>h.kind==="Creature type"&&h.cards.length===g.cards.length&&h.cards.every(n=>g.cards.includes(n))));
}
