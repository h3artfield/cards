import {profile, type Story} from "./compositions";
import type {DeckLink, DeckMapCard} from "./deck-links";

export const hellkite = "Utvara Hellkite", scourge = "Scourge of Valkas";
export function dragonOutcomes(attacks: number, initial: number) {
  const total = attacks * initial + attacks * (attacks+1)/2;
  return [
    {name:scourge, effect:total+" damage", reason:"Each Dragon deals damage equal to the current Dragon count. Resolve each hit before making the next token."},
    {name:"Dragon Tempest", effect:total+" damage",reason:"Every new Dragon deals damage equal to the Dragon count. The flying tokens also gain haste, but attackers were already declared."},
    {name:"Terror of the Peaks", effect:6*attacks+" damage",reason:"Terror checks the entering creature’s power. Each unmodified 6/6 means six damage, regardless of how many Dragons you control."},
    {name:"Ganax, Astral Hunter",effect:"+"+attacks+" Treasure",reason:"Each Dragon entering gives you a Treasure. Spend that mana on protection before you move to blockers."},
    {name:"Temur Ascendancy",effect:"Draw up to "+attacks,reason:"Each 6/6 clears the four-power threshold for an optional draw. These cards are available before blockers."},
  ];
}

export type Branch = {name:string; effect:string; reason:string; incoming?:boolean};
export function branches(cards:DeckMapCard[],links:DeckLink[],origin:string):Branch[]{
  const nodes = new Map(cards.map(c=>[c.name,c]));
  const from = nodes.get(origin);
  if(!from)return [];
  const facts = profile(from);
  const result = new Map<string,Branch>();
  for(const card of cards){
    if(card.name===origin)continue;
    const next = profile(card);
    const hit = Array.from(facts.makes).find(signal=>next.uses.has(signal) && (signal!=="counter placement"||facts.canTargetOther));
    if(!hit)continue;
    const clause = card.oracleText.split("\n").find(s=>/^whenever /i.test(s)&&profile({...card,oracleText:s}).uses.has(hit))??"";
    result.set(card.name,{name:card.name,effect:hit,reason:origin+" can supply "+hit+" for "+card.name+". "+clause});
  }
  for(const edge of links){
    if(edge.from!==origin && edge.to!==origin)continue;
    const incoming=edge.to===origin;
    const name=incoming?edge.from:edge.to;
    if(!nodes.has(name)||result.has(name))continue;
    result.set(name,{name,incoming,effect:incoming?"Feeds in":"Payoff",reason:edge.from+" → "+edge.to+". "+edge.reason+"."});
  }
  return [...result.values()].sort((a,b)=>Number(!!a.incoming)-Number(!!b.incoming));
}
export function fallbackPlays(routes: Story[], unavailable: string){
  return routes.filter(s=>!s.names.includes(unavailable) && ["Win line","Table line","Forge replay","Inferred"].includes(s.source));
}

const briefName = (name: string) => name.split(" // ")[0];
function firstLine(text: string) {
  return text.split("\n")[0].replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
}
function relevantLine(text: string, title: string) {
  const lines = text.split("\n").map((line) => line.replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const keys = title.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 4);
  return lines.find((line) => keys.some((key) => line.toLowerCase().includes(key))) ?? lines[0] ?? "";
}
function madeToken(text: string) {
  const lower = text.toLowerCase();
  for (const name of ["treasure", "food", "clue", "blood", "map", "powerstone"]) {
    if (/\bcreate/.test(lower) && lower.includes(name + " token")) return name[0].toUpperCase() + name.slice(1);
  }
  if (/\bcreate[s]? [^.\n]*artifact tokens?\b/.test(lower) || /\binvestigate\b/.test(lower)) return "artifact";
  return "";
}
export function playLineCopy(story: Story, cards: DeckMapCard[]) {
  const names = story.names;
  if (names.length < 2) return story.title;
  const from = cards.find((card) => card.name === names[0]);
  const to = cards.find((card) => card.name === names[names.length - 1]);
  const a = briefName(names[0]);
  const b = briefName(names[names.length - 1]);
  const token = from ? madeToken(from.oracleText) : "";
  if (token && to && /\bsacrifice (?:another |an |a )?artifact\b/i.test(to.oracleText)) {
    const mill = to.oracleText.match(/\bmills? (three|two|four|five|\d+|X) cards?/i);
    const untap = /\bwhenever an artifact enters[\s\S]*untap/i.test(to.oracleText);
    return (
      a +
      " makes " +
      token +
      " tokens. Sacrifice one to " +
      b +
      (mill ? " to mill " + mill[1].toLowerCase() + " cards." : ".") +
      (untap ? " An artifact entering also untaps " + b + "." : "")
    );
  }
  if (token && to && /whenever (?:another |an |one or more )?artifacts?(?: you control)? enters?/i.test(to.oracleText)) {
    return a + " makes " + token + " tokens. " + b + " triggers when an artifact enters.";
  }
  if (from?.oracleText && to?.oracleText) {
    return a + ": " + relevantLine(from.oracleText, story.title) + " " + b + ": " + relevantLine(to.oracleText, story.title) + " " + story.title + ".";
  }
  return a + " and " + b + ". " + story.title + ".";
}
