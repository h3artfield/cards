import {test} from "node:test";
import {strict as assert} from "node:assert";
import {draw,moveCard,record,reorderHand,shuffle,startTable,undo} from "../src/lib/professor-deck-editor/practice-table";
import type {Piece} from "../src/lib/professor-deck-editor/workshop";

const piece=(key:string,land=false):Piece=>({key,name:key,oracleId:key,isCommander:false,roles:[],land,
  typeLine:land?"Basic Land":"Creature",oracleText:"",quantity:1,mv:1});
const fresh=()=>startTable([piece("Island",true),piece("Crab")],[piece("First"),piece("Last"),piece("Bottom")],[piece("Leader")]);
test("one turn is one undo, including all untaps, land usage, life and draw",()=>{
  const played=moveCard(fresh(),"hand0","battlefield",{x:12,y:78});
  assert.equal(played.lands,1);
  const before={...played,life:33,cards:played.cards.map(c=>c.zone==="battlefield"?
    {...c,tapped:true,counters:2,faceDown:true,note:"shield"}:c)};
  const after=draw(before,true);
  assert.deepEqual(after.cards.find(c=>c.id==="hand0"),{...before.cards.at(-1),tapped:false});
  assert.deepEqual([after.turn,after.life,after.lands,after.cards.at(-1)?.piece.name],[2,33,0,"First"]);
  assert.deepEqual(undo(record({now:before,past:[]},after)),{now:before,past:[]});
});
test("bottomed cards come last, including after hand rearrangement",()=>{
  let table=reorderHand(fresh(),"hand1","hand0");
  table=moveCard(table,"hand1","library",undefined,true);
  table=moveCard(table,"hand0","library");
  for(const name of ["Island","First","Last","Bottom","Crab"]){
    table=draw(table);assert.equal(table.cards.at(-1)?.piece.name,name);
  }
  assert.equal(draw(table),table);
  assert.equal(draw(table,true).turn,2);
  assert.equal(table.cards.filter(c=>c.zone==="hand").length,5);
});
test("a card changing zones sheds its old counters and notes, a reposition does not",()=>{
  const board=moveCard(fresh(),"hand1","battlefield",{x:10,y:20});
  const row=board.cards.at(-1)!;
  const modified={...board,cards:[...board.cards.slice(0,-1),{...row,tapped:true,faceDown:true,counters:4,note:"test"}]};
  const moved=moveCard(modified,row.id,"battlefield",{x:36,y:42});
  assert.equal(moved.cards.at(-1)?.counters,4);
  assert.deepEqual(moveCard(moved,row.id,"hand").cards.at(-1),fresh().cards[2]);
  const token={...modified,cards:[...modified.cards.slice(0,-1),{...row,token:true}]};
  assert.ok(!moveCard(token,row.id,"library").cards.some(c=>c.token));
});
test("shuffle preserves copies, hand order and command zone",()=>{
  const original=fresh(),next=shuffle(original,()=>0);
  assert.deepEqual(next.cards.filter(c=>c.zone!=="library"),original.cards.filter(c=>c.zone!=="library"));
  assert.deepEqual(next.cards.map(c=>c.id).sort(),original.cards.map(c=>c.id).sort());
  assert.equal(draw(next).cards.at(-1)?.piece.name,"Last");
});
