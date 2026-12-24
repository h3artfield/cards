/* eslint-disable @typescript-eslint/no-require-imports */
const assert=require("node:assert/strict");
require("./audit-saved-fit.cjs");
const {manaTrial,manaHealth,manaChange,manaScreen}=require("../src/lib/professor-deck-editor/mana-health");
const {coachMana}=require("../src/lib/professor-deck-editor/coach-mana");
const spell=(name,manaCost,mv,oracleText="",typeLine="Sorcery",quantity=1)=>({
  name,manaCost,mv,typeLine,oracleText,land:false,quantity,isCommander:false,
});
const land=(name,colors,text="",line="Land",quantity=1)=>({
  ...spell(name,"",0,text,line,quantity),land:true,produces:[...colors],
});
const blue={...spell("Blue","{U}",1),isCommander:true,colorIdentity:["U"]};
const two={...blue,manaCost:"{U}{U}",mv:2};
const green={...blue,manaCost:"{G}",colorIdentity:["G"]};
const swamp=land("Swamp","B","","Basic Land — Swamp",30);
const island=land("Island","U","","Basic Land — Island",30);
const shock=land("Shock","UG","({T}: Add {U} or {G}.)\nAs this land enters, you may pay 2 life. If you don’t, it enters tapped.","Land — Island Forest");
const tap=land("Tap","U","This land enters tapped.\n{T}: Add {U}.");
const check=land("Check","U","This land enters tapped unless you control an Island or a Swamp.\n{T}: Add {U}.");
const fetch=land("Fetch","","{T}, Pay 1 life, Sacrifice this land: Search your library for a Forest or Island card, put it onto the battlefield, then shuffle.");
const wilds=land("Wilds","","{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.");
const ramp=spell("Fixer","{G}",1,"{T}: Add {U}.","Creature",30);
const forest=land("Forest","G","","Basic Land — Forest",30);
const basics=[blue,island];
const stack=(c,n=25)=>({...c,quantity:n});
const pct=cards=>manaTrial(cards,500,9).commander;
assert.equal(pct(basics),100);
assert.equal(pct([blue,stack(tap)]),0);
assert.equal(pct([two,stack(tap)]),0);
assert.equal(pct([two,stack(check,6),island]),100);
assert.equal(pct([two,stack(shock)]),100);
assert.equal(pct([blue,stack(check)]),0);
assert.equal(pct([two,stack(fetch),stack(shock)]),100);
assert.equal(pct([blue,stack(wilds,6),stack(shock)]),100); // shocks alone make mana, but not basic targets
assert.equal(manaHealth([blue,swamp,fetch]).deadFetches,1);
assert.equal(manaHealth([blue,forest,fetch]).rows[0].fetch,0);
assert.equal(manaHealth([blue,stack(shock),wilds]).deadFetches,1);
assert.equal(manaHealth([blue,stack(shock),fetch]).rows[0].fetch,1);
assert.equal(manaHealth([blue,island,fetch]).rows[0].untapped,31);
assert.equal(manaHealth([blue,island,wilds]).rows[0].untapped,30);
assert.equal(manaHealth([blue,island,{...wilds,oracleText:wilds.oracleText+" Then if you control four or more lands, untap that land."}]).fetches,1);
assert.equal(pct([blue,stack(fetch),swamp]),0);
assert.equal(pct([blue,stack(fetch),stack(island,1)]),100);
assert.equal(pct([two,stack(fetch),stack(island,1)]),0); // one target cannot be fetched twice
assert.equal(pct([blue,ramp,forest]),0);
assert.equal(pct([two,ramp,forest]),0);
const simic={...two,manaCost:"{U}{G}",colorIdentity:["U","G"]};
assert.ok(pct([simic,ramp,forest])>90);
assert.equal(pct([simic,ramp,swamp]),0);
assert.equal(pct([blue,stack({...tap,land:false,flexLand:true,landText:tap.oracleText,landType:"Land",manaCost:"{U}"} )]),0);
assert.equal(pct([green,stack({...tap,land:false,flexLand:true,landText:shock.oracleText,landType:"Land",manaCost:"{U}"})]),100);
const path={...land("Path","UG","{T}: Add {U}."),flexLand:true,landText:"{T}: Add {G}."};
assert.equal(pct([simic,stack(path)]),100);
const channel=land("Boseiju","G","{T}: Add {G}.\nChannel — {1}{G}, Discard this card: Destroy target artifact an opponent controls.");
assert.equal(pct([green,stack(channel)]),100);
const mind=spell("Mind Stone","{2}",2,"{T}: Add {C}.\n{1}, {T}, Sacrifice this artifact: Draw a card.","Artifact");
assert.equal(manaHealth([blue,mind,island]).ramp,1);
const blank=spell("Blank","{1}",1);
const claim=spell("Claim","{3}{G}",4,"Search your library for up to two Forest cards, put them onto the battlefield, then shuffle.");
const gated=spell("Gated","{1}{G}",2,"Remove three quest counters from this enchantment, Sacrifice it: Search your library for up to two basic land cards, put them onto the battlefield tapped, then shuffle.","Enchantment");
assert.match(manaChange(manaHealth([simic,forest,claim]),manaHealth([simic,forest,gated])).risk,/acceleration/);
assert.equal(manaScreen([simic,forest,ramp])(ramp,stack(blank,30)),false);
const any=land("Tower","WUBRG","{T}: Add one mana of any color in your commander's color identity.");
assert.equal(pct([green,stack(any)]),100);
assert.equal(pct([blue,stack(land("Paid filter","WUBRG","{1}, {T}: Add one mana of any color."))]),0);
assert.equal(manaTrial([blue,island,stack(blank)],512,17).commander,manaTrial([blue,island,stack(blank)],512,17).commander);
const deck={commander:blue,cards:[{name:"Island",board:"mainboard",copies:10}]};
const pool=[blue,island,swamp].map(c=>({name:c.name,text:c.oracleText,cost:c.manaCost,types:c.typeLine,ci:c.colorIdentity,mv:c.mv,produces:c.produces}));
const evidence=coachMana(deck,pool,[{type:"swap",cards:["Island","Swamp"]},{type:"swap",cards:["Island","Swamp"]}]);
assert.deepEqual(evidence.changes.map(x=>x.after.colors[0].direct),[9,8]);
console.log("PASS mana timing, typed and depleted fetches, tapped lands, payment, ramp, modal lands, paired swaps and sequential coach evidence");
