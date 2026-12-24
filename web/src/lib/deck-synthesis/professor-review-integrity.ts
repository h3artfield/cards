import type { CanonicalCardFactsV11, SolDirectedConstructedDeckV11 as Deck, SolDirectedSelectedNonlandV11 as Slot } from "./professor-sol-directed-types-v1-1";

// The slot is a request made by the plan. Its occupant has its own abilities.
export function bracketReplacement(slot: Slot, facts: CanonicalCardFactsV11): Slot {
  const text = facts.oracleText.trim();
  return {
    oracleId:facts.oracleId, name:facts.name, typeLine:facts.typeLine,
    primaryArchitectRequirement:slot.primaryArchitectRequirement,
    primaryRole:facts.typeLine, secondaryRoles:[], packageMembership:[],
    structuralNecessity:"FLEX",
    whyInThisDeck:"Bracket adjustment. "+(text || facts.typeLine)
  };
}

export function removedNames(before: string[], deck: Deck) {
  const present = new Set([deck.commander.name,...deck.nonlands.map(c=>c.name),...deck.lands.map(c=>c.name)]);
  return Array.from(new Set(before.filter(n=>!present.has(n))));
}

export function mentionsRemoved(text:string, names:readonly string[]) {
  const clean = (s:string)=>s.toLowerCase().replace(/[’‘]/g,"'").replace(/[^\p{L}\p{N}']+/gu," ").trim();
  const hay = " "+clean(text)+" ";
  return names.some(n=>n.split(" // ").some(face=>{
    const alias=face.split(/,| the /i)[0]!.trim();
    return [face,...(alias !== face && alias.length>=4 ? [alias]:[])].some(x=>{
      const needle=" "+clean(x);
      return hay.includes(needle+" ")||hay.includes(needle+"'s ");
    });
  }));
}

// A constructor's prose is a draft. Drop unsupported dependencies before grading,
// including short names that an exact Oracle-name lookup would miss.
export function pruneDraft(deck: Deck, removed: string[]): Deck {
  if(!removed.length)return deck;
  const keep=(s:string)=>!mentionsRemoved(s,removed);
  return {...deck,
    nonlands:deck.nonlands.map(c=>({...c,
      primaryRole:keep(c.primaryRole)?c.primaryRole:(c.typeLine||"Flex"),
      whyInThisDeck:keep(c.whyInThisDeck)?c.whyInThisDeck:"",
      secondaryRoles:c.secondaryRoles.filter(keep),packageMembership:c.packageMembership.filter(keep)})),
    expectedPlayPattern:deck.expectedPlayPattern.split(/(?<=[.!?])\s+/).filter(keep).join(" "),
    primaryWinPaths:deck.primaryWinPaths.filter(keep),secondaryWinPaths:deck.secondaryWinPaths.filter(keep),
    structuralNecessities:deck.structuralNecessities.filter(keep),replaceableFlex:deck.replaceableFlex.filter(keep)};
}

export function selfMillOnly(text:string){
  return /\byou (?:may )?mill\b|(?:^|[.:,] )mill (?:a|one|two|three|four|five|six|\d+|x|half)\b/im.test(text)
    &&!/(?:target (?:player|opponent)|each (?:player|opponent)|target players each|an opponent) (?:may )?mills?\b/i.test(text);
}
export function reconcileRoles(deck:Deck,dict:Record<string,CanonicalCardFactsV11>){
  const nonlands=deck.nonlands.map(c=>{
    const facts=dict[c.oracleId];
    if(!facts||!selfMillOnly(facts.oracleText))return c;
    return {...c,primaryRole:"Self-mill",secondaryRoles:[],packageMembership:[],
      whyInThisDeck:"Fills your graveyard. This mill effect cannot empty an opponent’s library. "+facts.oracleText};
  });
  return {...deck,nonlands};
}
