/* eslint-disable @typescript-eslint/no-require-imports */
const assert=require("node:assert/strict");
require("./audit-saved-fit.cjs");
const {deckSmoke,smokeSeams,smokePercentages}=require("../src/lib/professor-deck-editor/deck-smoke");
const {livePieces}=require("../src/components/professor/deck-editor/visual-library");
const blue={quantity:1,name:"Blue spell",manaCost:"{U}{U}",printedColors:["U"]};
const island={quantity:37,name:"Island",land:true};
const leader={...blue,isCommander:true,printedColors:["G","U"]};
const allowed=["U","G"];
const colorless={quantity:1,name:"Artifact",manaCost:"{2}",printedColors:[],produces:["C"]};
assert.deepEqual(deckSmoke([leader,island,blue,colorless],allowed),[{color:"U",share:1}]);
assert.deepEqual(deckSmoke([leader,colorless],allowed),[{color:"C",share:1}]);
assert.deepEqual(deckSmoke([leader,{...blue,printedColors:[],manaCost:"{2}{G}"}],allowed),[{color:"C",share:1}]);
const split=deckSmoke([leader,{...island,quantity:2},{...blue,printedColors:["U","G"]},
  {name:"Dual",land:true,quantity:1,produces:["U","G","C"]}],allowed);
assert.deepEqual(split,[{color:"U",share:.75},{color:"G",share:.25}]);
const deck={commander:{name:"Leader",oracleId:"lead",colorIdentity:allowed},cards:[
  {cardKey:"land",board:"mainboard",copies:4,name:"Island",isLand:true},
  {cardKey:"cut",board:"cut",copies:6,name:"Forest",isLand:true},
  {cardKey:"bench",board:"considering",copies:1,name:"Forest",isLand:true},
  {cardKey:"rock",board:"mainboard",copies:1,name:"Rock",display:{printedColors:[],producedMana:["U","G"]}},
]};
assert.deepEqual(deckSmoke(livePieces(deck),allowed),[{color:"U",share:.9},{color:"G",share:.1}]);
const all=[..."WUBRG"];
const five=deckSmoke(all.map((color,i)=>({...blue,printedColors:[color],quantity:[1,6,1,90,1][i]})),all);
assert.equal(five.length,5);
assert.equal(smokePercentages(five).reduce((s,x)=>s+Math.round(x*10),0),1000);
const edges=smokeSeams(five);
assert.equal(edges.at(-1)[1],0);
assert.ok(Math.abs(edges.at(-1)[0]-1)<1e-9);
edges.forEach(([edge,width],i)=>{
  const [prev,prevWidth]=edges[i-1]??[0,0];
  // Bound the shared current and independent motion at both seams.
  assert.ok((edge-prev)*(1-.8*.71)>(prevWidth+width)*.191);
});
console.log("PASS deck smoke: blue-only Simic, copies, colorless, multicolor, mana, bench, cuts and five unequal plumes");
