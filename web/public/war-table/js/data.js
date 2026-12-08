/* War Table data for the chosen commander, built from window.WAR_TABLE_DATA (see /api/store/[slug]/war-table/pool). */
const POOL=window.WAR_TABLE_DATA;
/* Each deck area is a station: a ring gauge with one model at the head of its row, then its cards lying in slots.
   Areas stand in two columns, from the camp at the back to the Commander at the front; a big area wraps to more rows.
   The plan sets each area's size (t); tpl is the template size the pool was built with. */
const LAYOUT_ORDER=["ramp","draw","removal","wipe","counter","protection","tutor","recursion","engine","payoff","finisher"];
/* The order areas are laid out in. A deck opened from My decks gets its own, chosen by the Professor from what the deck holds. */
let layoutOrder=LAYOUT_ORDER;
/* On screen every area goes by what it does. */
const PLAIN={engine:"Engine",payoff:"Payoffs",wipe:"Board wipes",counter:"Counterspells",removal:"Removal",tutor:"Tutors",
  protection:"Protection",recursion:"Recursion",ramp:"Ramp",draw:"Card draw",finisher:"Finishers"};
const R=POOL.ranks.map(g=>({...g,piece:g.n,n:PLAIN[g.key]||g.d,tpl:g.t,slots:g.t,on:true,per:1,rows:1,x0:0,z:0}));
const TABLE={half:7.5,x:5.8,zBack:-6.8,zFront:6.4};
const SLOT={dx:.58,row:.98,first:1.3,ringX:.5};
const COLS=[-5.75,.3],Z_START=-4.9,Z_END=3.7;
/* slotsOf(i): how many places area i needs (its target, or more if the player went over). An area with none is off the map. */
function layoutRanks(slotsOf){
  R.forEach((g,i)=>{g.slots=slotsOf(i);g.on=g.slots>0;});
  const shown=R.filter(g=>g.on).sort((a,b)=>layoutOrder.indexOf(a.key)-layoutOrder.indexOf(b.key));
  // Rows take six cards, so the cards can be large; seven or eight only if the columns would otherwise run into the Commander.
  for(let per=6;per<=8;per++){
    shown.forEach(g=>{g.per=Math.min(g.slots,per);g.rows=Math.ceil(g.slots/g.per);});
    const cols=COLS.map(x0=>({x0,z:Z_START}));
    shown.forEach(g=>{const col=cols[0].z<=cols[1].z?cols[0]:cols[1];g.x0=col.x0;g.z=col.z+.37+(g.rows-1)*SLOT.row;col.z=g.z+1.05;});
    if(Math.max(cols[0].z,cols[1].z)-1.05+.8<=Z_END)break;
  }
}
/* Where card k of area r lies, and the area's ring and bounds on the table. */
const slotXZ=(r,k)=>{const g=R[r],per=Math.max(1,g.per);return {x:g.x0+SLOT.first+(k%per)*SLOT.dx,z:g.z-Math.floor(k/per)*SLOT.row};};
const ringXZ=r=>({x:R[r].x0+SLOT.ringX,z:R[r].z-.05});
const rankBox=r=>{const g=R[r];return {x0:g.x0,x1:g.x0+SLOT.first+(Math.max(1,g.per)-1)*SLOT.dx+.25,z0:g.z-(g.rows-1)*SLOT.row-.42,z1:g.z+.8};};
layoutRanks(i=>R[i].t);
let TOTAL=R.reduce((a,g)=>a+g.t,0);
const C=POOL.cards.map((c,i)=>({...c,i}));
/* Cards EDHREC does not list for this commander show "no data" for play rate. Listed here for anyone checking the lookup. */
{const miss={};C.forEach(c=>{if(!(c.incl>0))(miss[R[c.r].n]=miss[R[c.r].n]||[]).push(c.name);});
  if(Object.keys(miss).length)console.info("War Table: no EDHREC play rate for these cards",miss);
  if(POOL.unmatched&&POOL.unmatched.length)console.warn("War Table: EDHREC names that matched no card",POOL.unmatched);}
const CMD={i:-1,r:0,...POOL.commander,rel:"m"};
const CMDN=CMD.name.split(",")[0];
const IDENTITY=CMD.identity||"";
let LANDS=POOL.landCount||36;
const HOOKLABEL=POOL.hookLabels||{};
const HOOKRE=Object.fromEntries(Object.entries(POOL.hookPatterns||{}).map(([k,v])=>{try{return [k,new RegExp(v,"i")];}catch(e){return [k,/$^/];}}));
const BASIC={W:"Plains",U:"Island",B:"Swamp",R:"Mountain",G:"Forest"};
const BASICS=IDENTITY?IDENTITY.split("").map(c=>BASIC[c]):["Wastes"];
const COLOURWORD={W:"white",U:"blue",B:"black",R:"red",G:"green"};
const IDENTITY_WORDS=IDENTITY?IDENTITY.split("").map(c=>COLOURWORD[c]).join(IDENTITY.length===2?" and ":", ").replace(/, ([a-z]+)$/,", and $1"):"colourless";
const rankKey=k=>R.findIndex(g=>g.key===k);
const byName=n=>C.find(c=>c.name===n);
const FRAME={W:"#d8cda6",U:"#2f5f9e",B:"#3b3340",R:"#a63c2c",G:"#2f6b47",M:"#c39a3c",A:"#8793a1"};
const RING={W:0xf3ecd2,U:0x4a8fe0,B:0x8a7aa0,R:0xe0553a,G:0x3aa35c,M:0xd9b061,A:0x9aa7b5};
const COLHEX={W:"#f3ecd2",U:"#4a8fe0",B:"#4b3f57",R:"#e0553a",G:"#2f8f4e"};
const TAGS={s:"The staple",y:"The synergy pick",w:"The wild card"}, STAMPS={s:"Staple",y:"On theme",w:"Spicy"};
const ZONES=[["Mellow",30],["Focused",55],["Tuned",78],["Fierce",100]];
/* Setup themes, matched against a card's rules text and type line, so the offers lean toward what the player asked for. */
const THEME_RE={
  "tokens-go-wide":/\btokens?\b/,"aristocrats-sacrifice":/sacrific|whenever [^.]*dies/,"reanimator":/from (?:a|your) graveyard (?:to|onto) the battlefield/,
  "graveyard-value":/graveyard/,"spellslinger":/instant or sorcery|noncreature spell/,"storm":/\bstorm\b|copy (?:that|target) spell/,
  "voltron":/\bequip|enchant creature|double strike|hexproof/,"equipment":/\bequip/,"auras":/\baura\b|enchant creature/,"artifacts":/\bartifacts?\b/,
  "enchantress":/\benchantments?\b/,"lands-matter":/\blands? you control|play an additional land/,"landfall":/landfall|whenever a land/,
  "plus-one-counters":/\+1\/\+1 counter|proliferate/,"blink-flicker-etb":/exile [^.]* return [^.]* battlefield|enters the battlefield/,
  "lifegain":/gains? [^.]{0,20}life|lifelink/,"lifedrain":/loses? [^.]{0,20}life/,"treasure":/treasure/,"graveyard-toolbox":/graveyard/,
  "big-mana":/\{x\}|add \{[^}]*\}\{/,"stompy":/power [^.]*\b[5-9]\b|trample/,"theft":/gain control|you don't own/,"clones-copy":/\bcop(?:y|ies)\b|clone/,
  "exile-matters":/\bexile/,"wheels-discard":/discard|each player draws/,"forced-combat-goad":/\bgoad|attacks each combat/,
  "superfriends":/planeswalker|loyalty/,"vehicles":/vehicle|\bcrew\b/,"alternate-win":/win the game/,"minus-one-counters":/-1\/-1/,
  "burn-direct-damage":/damage to (?:any target|each opponent|target player)/,"group-slug":/each opponent loses|damage to each opponent/,
  "mill":/\bmills?\b/,"self-mill":/\bmills?\b|surveil/,"cascade-discover":/cascade|discover/,"topdeck-library":/top of your library/,
  "food-clues":/\bfood\b|\bclues?\b/,"creature-toolbox":/search your library for a creature/,"birthing-pod":/search your library for a creature card with mana value/,
  "extra-combats":/additional combat/,"extra-turns":/extra turn/,"pillow-fort":/can't attack you|attacks you/,"hatebears":/can't|costs? \{1\} more/,
  "stax":/don't untap|costs? [^.]* more|can't cast/,"infect-poison-toxic":/infect|poison|toxic/,"x-spells":/\{x\}/,
  "cheat-into-play":/put [^.]* onto the battlefield/,"legends-matter":/legendary/,"historic":/historic|legendary|saga/,
  "commander-matters":/your commander/,"cantrips":/draw a card/,"spell-copy":/copy target (?:instant|sorcery)/,"card-draw":/draws? (?:a|two|three|x) cards?/,
  "toughness-matters":/toughness/,"politics":/each player|\bvote|monarch/,"group-hug":/each player (?:draws|may)/,"chaos":/random|flip a coin|roll a/
};
/* Discoveries and council decisions were hand-written for one commander; none yet for others. */
const DISC=[];
const FORKS=[];
const still=matchMedia("(prefers-reduced-motion: reduce)").matches;
