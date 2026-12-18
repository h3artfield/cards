import type { DeckMapCard } from "./deck-links";

// Independent of the projection. One card can have several jobs. The first
// match only determines where a dot sits in the deck overview.
const rules: [string,string,RegExp][] = [
  ["card_draw","Draw cards",/\b(?:you )?(?:may )?draw (?:a|an|two|three|four|five|that many|x|\d+) cards?\b/i],
  ["countermagic","Counter spells",/\bcounter target (?:\w+ )?(?:spell|ability)\b/i],
  ["protection","Protect",/\b(?:gain|gains|have|has) (?:[^.\n]*?)(?:indestructible|hexproof|protection from|shroud)|phase[sd]? out/i],
  ["board_wipe","Clear the board",/\b(?:destroy|exile) all (?:\w+ )?(?:creatures|artifacts|permanents)/i],
  ["removal","Removal",/\b(?:exile|destroy|return) (?:up to [\w ]+ )?target (?:\w+ ){0,3}(?:permanent|creature|artifact|enchantment|planeswalker)(?![^.\n]*(?:you control|graveyard))/i],
  ["recursion","Recover cards",/\b(?:return|cast|play)[^.\n]*from your graveyard/i],
  ["sacrifice_outlet","Sacrifice",/sacrifice (?:an?|another|one or more) (?:creature|permanent|artifact|land|token)[^.\n]*:/i],
  ["sacrifice_payoff","Death triggers",/whenever [^,\n]*?(?:dies|you sacrifice|creatures die)/i],
  ["token_generation","Make tokens",/\b(?:create|creates) [^.\n]*tokens?\b|\binvestigate\b/i],
  ["cost_reduction","Reduce costs",/\bspells? you cast cost[^.\n]*less/i],
  ["ramp","Accelerate mana",/search your library for [^.\n]*(?:land|forest|plains|mountain|island|swamp)[^.\n]*battlefield|play [^.\n]*additional land/i],
  ["mana_generation","Produce mana",/\badd (?:\{|one mana|an amount|two mana|three mana|[WUBRGX] mana)/i],
  ["tutor","Search library",/search your library for/i],
  ["blink_flicker","Blink",/exile [^.\n]*you control[^.\n]*return [^.\n]*battlefield/i],
  ["counter_synergy","Grow counters",/\+1\/\+1 counter|proliferate/i],
  ["life_gain","Gain life",/\b(?:you gain [^.\n]*life|lifelink)\b/i],
  ["mill","Mill",/\bmill (?:\d+|two|three|one|four|five|x|a|that many)/i],
  ["combat_payoff","Combat triggers",/whenever [^,\n]*(?:attacks?|deals? combat damage)/i],
  ["copy_effects","Copy",/copy (?:of |target |that )/i],
  ["life_loss","Damage & drain",/each opponent loses|damage to (?:any target|each opponent)/i],
  ["cast_from_exile","Play from exile",/exile the top [^.\n]*library[^.\n]*[,.] [^.\n]*(?:play|cast)/i],
];

export function inferredRoles(card: DeckMapCard) {
  const own = card.oracleText.split("\n//\n")[0].replace(/\([^()]*\)/g,"")
    .replace(/\b(?:an opponent|each opponent|target opponent|they|target player) (?:may )?(?:draws?|gains?|creates?) [^.,\n]+/gi,"");
  return rules.filter(([, ,re])=>re.test(own)).map(([role])=>role);
}

export function cloudLabel(card:DeckMapCard & {roles?:string[];land?:boolean}) {
  if (card.land || /\bLand\b/.test(card.typeLine.split("//")[0])) return "Lands";
  const roles = [...inferredRoles(card),...(card.roles??[])];
  const use=rules.find(([role])=>roles.includes(role));
  if(use)return use[1];
  return card.typeLine.match(/\b(?:Creature|Instant|Sorcery|Enchantment|Planeswalker|Artifact|Battle)\b/)?.[0] ?? "Utility";
}
export function cardClouds(cards:(DeckMapCard & {roles?:string[];land?:boolean})[]){
  const groups=new Map<string,string[]>();
  for(const c of cards){
    const label=cloudLabel(c);
    const members=groups.get(label)??[];
    members.push(c.name);
    groups.set(label,members);
  }
  const list=[...groups].sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0]));
  if(list.length>6)list.splice(5,list.length-5,["More roles",list.slice(5).flatMap(([,names])=>names)]);
  return list.map(([label,members])=>({label,members}));
}
