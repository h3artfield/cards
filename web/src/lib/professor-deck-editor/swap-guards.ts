import type {Piece,Target} from "./workshop";

// Filtering and net card advantage are different. In particular, drawing a
// card and putting the source back on top does not make a repeatable +1.
export function cheapSelection(c:Piece) {
  return (c.mv ?? 9)<=2 && !c.land &&
    /\b(?:look at the top|draw (?:a|an|two|three|cards)|scry|surveil)\b/i.test(c.oracleText);
}

export function repeatableSelection(c:Piece) {
  return cheapSelection(c) && /Artifact|Enchantment|Creature|Planeswalker/.test(c.typeLine) &&
    c.oracleText.split("\n").some(line=>
      !/discard (?:a|two) cards?\b|sacrifice [^:\n]*:|\{[3-9]\}[^:\n]*:/i.test(line) &&
      /(?:whenever |at the beginning of |: |^\+\d+: )[^\n]*(?:draw (?:a|an|two|three|cards)|look at the top|scry |surveil )/i.test(line));
}

// Recheck even when the request is for a particular role. A late payoff
// cannot replace a turn-one enabler just because a group is below target.
export function losesOpeningPlay(out:Piece,add:Piece,target:Target) {
  if(!add.land&&out.mv!=null&&add.mv!=null){
    const jump=add.mv-out.mv;
    if((out.mv<=2 && jump>(target>=4?0:2)) || (target>=4 && jump>1))return true;
  }
  if(!cheapSelection(out))return false;
  if(!cheapSelection(add) || (repeatableSelection(out)&&!repeatableSelection(add)))return true;
  const restricted=/activate only if|whenever [^.\n]*attacks?\b|deals? combat damage/i;
  if(repeatableSelection(out) && restricted.test(add.oracleText) && !restricted.test(out.oracleText))return true;
  // Scrying once or drawing only in combat cannot set up the library on demand.
  const manipulatesTop=/(?:^|\n)[^:\n]+: [^.\n]*(?:look at the top [^.\n]*any order|scry \d|surveil \d)/i;
  return repeatableSelection(out)&&manipulatesTop.test(out.oracleText)&&!manipulatesTop.test(add.oracleText);
}

// Combat-triggered reuse needs an attacker and a legal graveyard card.
// Identify the whole paragraph, including subsequent "you may cast" sentences.
const combatReuse=/\b(?:when|whenever) [^\n]*?(?:attacks?\b|deals? combat damage\b)[^\n]*?\b(?:cast|return|play) [^.\n]*from (?:your|a) graveyard/i;
export function recoveryText(text:string) {
  if(!/graveyard/i.test(text))return "";
  // A watcher rewards casting a spell from the graveyard but does not
  // itself give permission to cast it.
  return text.split("\n").filter(line=>!combatReuse.test(line))
    .map(line=>line.replace(/\b(?:when|whenever) you cast [^.,]*from your graveyard[^,]*,/gi,"")).join("\n");
}

// Narrow recovery abilities need a matching card left AFTER the exchange.
// Test a printed card type/subtype, not a reference in the rules text.
export function hasRecoveryTarget(card:Piece,cards:Piece[],cut?:Piece) {
  const match=card.oracleText.match(/\b(?:return|cast) (?:up to [a-z]+ )?(?:another )?(?:target |an? )([a-z]+(?: (?:or|and\/or) [a-z]+)?) (?:card|spell)(?: with [^.\n]*)? from your graveyard/i);
  if(!match)return true;
  const types=match[1].split(/ (?:or|and\/or) /i);
  if(types.some(t=>!/^[A-Z]/.test(t)&&!/^(?:creature|instant|sorcery|land|artifact|enchantment|planeswalker|battle)$/i.test(t)))return true;
  const check=new RegExp("\\b(?:"+types.join("|")+")\\b","i");
  const cap=card.oracleText.slice(match.index).match(/^[^.\n]*mana value (\d+) or less/i)?.[1];
  return cards.some(c=>!c.isCommander && c!==card && c!==cut && check.test(c.typeLine.split("//")[0]) &&
    (!cap || (c.mv!=null&&c.mv<=Number(cap))));
}

// Self-return and level-up costs change what a player can actually recover.
export function recoveryCostNote(c:Piece) {
  const level=c.oracleText.match(/([^\n]+): Level (\d+)\nWhen this Class becomes level \2, return [^\n]*graveyard/i);
  if(level)return "Recovery needs level "+level[2]+". Budget another "+level[1]+" at sorcery speed.";
  if(/\b(?:return|cast) this card from your graveyard/i.test(c.oracleText))
    return "This can bring itself back. It cannot recover a different card with that ability.";
  return "";
}

export function combatReuseNote(card:Piece,cards:Piece[]){
  const line=card.oracleText.split("\n").find(text=>combatReuse.test(text));
  if(!line)return "";
  const gate=/deals? combat damage/i.test(line)?"combat damage":"an attack";
  const timing="Reusing a graveyard card requires "+gate+".";
  if(!/cast an instant or sorcery spell from your graveyard/i.test(line))return timing;
  const cap=line.match(/mana value (\d+) or less/i)?.[1];
  const options=cards.filter(c=>!c.isCommander&&!c.land&&/\b(?:Instant|Sorcery)\b/.test(c.typeLine.split("//")[0])&&
    (!cap||(c.mv!=null&&c.mv<=Number(cap))));
  const count=options.reduce((n,c)=>n+c.quantity,0);
  return timing+" "+count+" library "+(count===1?"card matches":"cards match")+" the spell type"+
    (cap?" and mana value limit":"")+(options.length?" including "+options.slice(0,2).map(c=>c.name).join(" and "):"")+
    ". You still need a legal cast when the trigger resolves.";
}

// A superficially similar score must not license losing an engine or replacing
// a cheap play with a payoff the deck cannot cast at the same stage of a game.
// Applies only to unsolicited swaps. An explicit cut remains under player control.
const functions=[
  /\buntap (?:up to (?:one|two|three) )?target (?:forest|island|mountain|plains|swamp|land)/i,
  /search (?:your|their) library for [^.\n]*land card[^\n]*battlefield/i,
  /\b(?:all|each) (?:players?|opponents?)[^.\n]*sacrifice(?:s)? (?:all|each)|each player discards? their hand/i,
  /cards? from (?:their|a|target player's) graveyard (?:on the bottom of|into) [^.\n]*library/i,
  /enchanted creature has (?:hexproof|shroud|indestructible)|protection from all colors/i,
  /\b(?:put|place) [^.\n]*\+1\/\+1 counters? on each creature you control/i,
  /(?:enchanted|equipped) creature [^.\n]*trample/i,
  /\bif an opponent would search|\bopponents can.t search/i,
  /all creatures get -[X0-9]+\/-[X0-9]+|deals damage equal to (?:its|their) power to target creature|\bfights? target/i,
  /nonbasic lands are|lands? (?:your )?opponents control enter tapped/i,
  /instead.*tokens?|tokens? would be created.*instead/i,
  /return (?:the |those )?chosen cards? to the battlefield/i,
  /(?:^|\n)\{T\}: Add (?:\{[CWUBRG]\}){2}/i,
  /(?:equipped|enchanted) creature (?:has|can't be blocked)[^.\n]*(?:landwalk|menace|flying|blocked)/i,
  /remove [^.\n]*from combat|prevent all combat damage/i,
  /:\s*[^.\n]*deals [^.\n]*damage to (?:any target|each opponent)/i,
  /target creature gets -[0-9X]+\/-[0-9X]+/i,
  /(?:whenever|at the beginning of)[^.\n]*create [^.\n]*creature tokens?/i,
  /\boverload\b/i,
  /(?:^|\n)(?:when|whenever|at the beginning)[^.\n]*?\bmills?\b/i,
  /\b(?:infect|toxic \d+|poison counters?)\b/i,
  /\b(?:unblockable|can.t be blocked|landwalk|forestwalk|islandwalk|swampwalk|mountainwalk|plainswalk|nonbasic landwalk)\b/i,
  /\b(?:players?|opponents?) can.t (?:search|cast|activate)|can.t cast more than|can.t be cast/i,
  /\b(?:flash|as though (?:it|they) had flash)\b[^.]*\bspells?\b|cast spells [^.]*had flash/i,
  /\b(?:all|each) [^.\n]{0,80}(?:creatures?|permanents?) [^.\n]{0,45}(?:sacrifice|exile)|sacrifices? the rest/i,
  /(?:exile|put|shuffle) [^.\n]*graveyard[^.\n]*into [^.\n]*library|exile (?:all cards|target player's graveyard)/i,
  /\b(?:whenever|at the beginning)[^.\n]*?,[^.\n]*?\bdraw(?:s)? (?:a|two|three|four|x|\d+) cards?\b/i,
  /\b(?:return|put|cast) [^.\n]*(?:from|in) (?:your|a|target player's) graveyard|enchant creature card in a graveyard/i,
  /\b(?:look at|reveal) the top [^.\n]*(?:put|hand|choose)|choose land or nonland/i,
  /\btarget (?:opponent|player) reveals? [^.]*hand/i,
  /\bexile [^.\n]*you control[^.\n]*[.\n]?[^\n]*(?:return|put) [^.\n]*battlefield/i,
  /\b(?:add x mana|for each [^.\n]*add one mana|add [^.\n]*for each|one mana of each color)\b/i,
];
export function protectCuts(cards:Piece[],target:Target){
  const leaderText=cards.filter(c=>c.isCommander).map(c=>c.oracleText).join("\n");
  const guards=[...functions];
  if(/\bmill(?:s|ed)?\b/i.test(leaderText))guards.push(/\bmill(?:s|ed)?\b/i);
  if(/creatures you control gain [^.]+if a creature you control has/i.test(leaderText)){
    for(const k of ["flying","first strike","double strike","deathtouch","haste","hexproof","indestructible","lifelink","menace","reach","skulk","trample","vigilance"]){
      const re=new RegExp("\\b"+k+"\\b","i");
      if(cards.filter(c=>!c.isCommander&&re.test(c.oracleText)).length<4)guards.push(re);
    }
  }
  if(/deathtouch/i.test(leaderText)){
    guards.push(/\bdeathtouch\b/i);
    // Early attackers and a late activated team buff do different jobs.
    guards.push(/(?:^|\n|, )deathtouch\b|^(?:\{[1WUBRGC]\}){1,2}: [^.\n]*deathtouch/im);
  }
  if(/untap|tap(?:ped)? (?:an? |target |two )/i.test(leaderText))guards.push(/\buntap target/i);
  if(/sacrifice|dies\b/i.test(leaderText))guards.push(/sacrifice [^.:\n]*:/i,/cast [^.\n]*from [^.\n]*(?:graveyard|exile)/i);
  const signals=new Map<Piece,RegExp[]>();
  for(const c of cards)signals.set(c,guards.filter(re=>re.test(c.oracleText)));
  const spellCount=cards.filter(c=>/Instant|Sorcery/.test(c.typeLine)).reduce((s,c)=>s+c.quantity,0);
  const deathSupport=cards.filter(c=>/sacrifice (another|a|one or more) [^:]*creature[^:]*:|create [^.]*creature tokens?/i.test(c.oracleText)).length;
  return (out:Piece,add:Piece)=>{
    if(spellCount<12&&/whenever you cast an instant or sorcery spell/i.test(add.oracleText))return true;
    if(deathSupport<5&&/whenever a creature you control dies/i.test(add.oracleText)&&
      /(?:seven|eight|nine|ten) or more [^.]*counters/i.test(add.oracleText))return true;
    if(losesOpeningPlay(out,add,target))return true;
    return !!signals.get(out)?.some(re=>!re.test(add.oracleText));
  };
}
