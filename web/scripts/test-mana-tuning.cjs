/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
require("./audit-saved-fit.cjs");
const {manaProfile, commanderAccess}=require("../src/lib/professor-deck-editor/mana-tuning");

const leader=(cost,mv)=>({name:"Commander",quantity:1,manaCost:cost,isCommander:true,mv});
const land=(colors,quantity=1)=>({name:"Land",quantity,land:true,produces:[...colors]});
const other=quantity=>({name:"Spell",quantity,manaCost:"{1}",mv:1});
function check(cost,mv,library,expected){
  const commander=leader(cost,mv);
  const p=manaProfile([commander,...library]);
  assert.equal(commanderAccess(p,commander),expected);
}
// Drawing all nine still cannot pay two separate symbols with just one dual.
check("{U}{G}",2,[land("UG"),other(8)],0);
check("{U}{G}",2,[land("UG"),land("U"),other(7)],100);
// Nine of ten cards. Both lands are needed, so eight possible omissions work.
check("{U}{G}",2,[land("UG"),land("U"),other(8)],80);
// Ten of eleven. Losing either dual still leaves one for green.
check("{U}{U}{G}",3,[land("UG"),land("UG"),land("U",2),other(7)],100);
check("{U}{U}{G}",3,[land("UG"),land("U",3),other(7)],90.9);
check("{W}{U}{B}{R}{G}",5,[land("WUBRG",5),other(8)],61.5);
check("{W}{U}{B}{R}{G}",5,[land("WU",3),land("BRG",2),other(7)],0);
check("{U/G}{U}",2,[land("UG",2),other(7)],null);
check("{U}{U}",2,[land("U",2),other(8)],80);
check("{C}",1,[land("C"),land("U",9)],80);
for(const cost of ["{3}", "{U/G}{U/G}"]){
  const p=manaProfile([leader(cost,3),other(10)]);
  assert.equal(p.leaders.length,1);
  assert.equal(commanderAccess(p,p.leaders[0]),null);
}
const row=manaProfile([leader("{U}{B}{G}",3),land("UBG",3),land("G"),
  {...other(2),manaCost:"{U}{U}{B/G}{G/P}{X}",mv:4},other(6),{...land("W"),bench:true}]);
assert.deepEqual(row.rows.map(r=>[r.color,r.pips,r.count]),[["U",5,3],["B",1,3],["G",1,4]]);
assert.equal(row.flexible,2);
assert.equal(row.n,12);
check("{U}",1,[land("U"),other(7),{name:"Unknown",quantity:1,unknown:true}],null);
console.log("PASS mana tuning: joint access, duals, copies, restrictions, optional costs, five colors and missing data");
