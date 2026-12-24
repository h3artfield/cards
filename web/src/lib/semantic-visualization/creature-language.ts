import {MAGIC_TYPE_LINE_GROUPS} from "../inventory/magic-type-line-options";

// This dictionary is about English Oracle text, not theme membership.
const plurals:Record<string,string>={mouse:"mice",goose:"geese",ox:"oxen",dwarf:"dwarves",elf:"elves",wolf:"wolves",werewolf:"werewolves",faerie:"faeries",starfish:"starfish",fish:"fish",jellyfish:"jellyfish",sheep:"sheep",sphinx:"sphinxes",human:"humans",fungus:"fungi",merfolk:"merfolk"};
export function variants(t:string){
  return [t,plurals[t]??(t.endsWith("y")&&!/[aeiou]y$/.test(t)?t.slice(0,-1)+"ies":t+(/(s|ch|sh|x|z)$/.test(t)?"es":"s"))];
}
const dictionary=new Map<string,string>();
for(const kind of MAGIC_TYPE_LINE_GROUPS.find(g=>g.id==="creature")!.options)
  for(const form of variants(kind.toLowerCase()))dictionary.set(form,kind);
export function creatureType(term:string){return dictionary.get(term.trim().toLowerCase())}
export function countedKinds(text:string){
  const result=new Set<string>();
  for(const match of text.toLowerCase().matchAll(/\bnumber of ([a-z ,/-]{1,180}?) you control\b/g)){
    const kinds=match[1].split("number of ").at(-1)!.split(/, (?:and\/or |or |and )?| and\/or | or | and /).filter(Boolean).map(t=>dictionary.get(t));
    if(kinds.length&&kinds.every(Boolean))for(const k of kinds)result.add(k!);
  }
  return [...result];
}
export function countingMatch(typeLine:string,oracleText:string,kinds:string[]){
  if(!kinds.length||!/\bCreature\b/i.test(typeLine.split("//")[0]))return "";
  if(/(?:^|\n)Changeling\b|(?:this creature|this card) is every creature type/i.test(oracleText))return "Changeling";
  const types=typeLine.split("//")[0].split("—")[1]?.trim().split(/\s+/)??[];
  return kinds.find(k=>types.includes(k))??"";
}

// Aesthetic families are intentionally separate from the rules dictionary.
// Ambiguous types (e.g. Snake, Turtle, Bird) need printing evidence.
export const families=[
  {title:"Sea creatures",aliases:["sea creatures","sea creature","marine life","ocean life","sea life","aquatic creatures","ocean creatures"],
    types:"Crab Lobster Nautilus Starfish Trilobite Shark Fish Jellyfish Octopus Squid Serpent Kraken Leviathan Whale Dolphin Walrus Oyster Clam Homarid Merfolk Cephalid Seal".split(" "),art:"sea-creature"},
  {title:"Sea monsters",aliases:["sea monsters","sea monster","deep sea monsters"],
    types:["Kraken","Leviathan","Octopus","Serpent"],art:"sea-monster"},
  {title:"Big cats",aliases:["big cats","big cat"],types:[],art:"lion, tiger, leopard, jaguar, panther, cheetah"},
  {title:"Undead",aliases:["undead","the undead"],types:["Zombie","Skeleton","Spirit","Vampire","Specter","Wraith","Shade"],art:"undead"},
  {title:"Insects and spiders",aliases:["bugs","insects and spiders","creepy crawlies"],types:["Insect","Spider","Scorpion"],art:"insect, spider, scorpion"},
];
export function familyFor(value:string){
  const key=value.trim().toLowerCase().replace(/-/g," ");
  return families.find(f=>f.aliases.includes(key));
}
