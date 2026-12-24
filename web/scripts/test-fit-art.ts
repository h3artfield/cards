import assert from "node:assert/strict";
import { visualReview } from "../src/lib/professor-deck-editor/visual-library";
import { parseBrief, type Brief } from "../src/lib/professor-deck-editor/fit-brief";
import { workshopPiece } from "../src/lib/professor-deck-editor/workshop-piece";

const art:Brief={mode:"art",terms:"",art:"crab"};
const witness={name:"Timeless Witness",oracleId:"a52a06aa-56fc-4845-bbcd-a54f16369b34",id:"f22c07e2-91d2-4edb-bd2b-cca6d4cefcc9",set:"MH2",number:"179"};
const known=visualReview([witness],art);
assert.equal(known.read[0]?.id,witness.id);
assert.ok(known.illustrations>=2);
const wrong=[{...witness,number:"358"},{...witness,unresolved:true},{...witness,oracleId:"e292b492-1918-4c92-af43-3bfbe39dcea4"}];
for(const row of wrong){
  const r=visualReview([row],art);
  assert.equal(r.read.length,0);
  assert.equal(r.hits.length+r.echoes.length,0);
  assert.deepEqual(r.missing,[row.name]);
}
for(const layout of ["token","art_series","double_faced_token","emblem","front_card"]){
  const card=workshopPiece({layout} as NonNullable<Parameters<typeof workshopPiece>[0]>,witness.name,"test",1,false,false,[]);
  assert.equal(card.unknown,true);
  assert.equal(card.mv,null);
}
const color=known.read[0].palette.split(" & ")[0];
const palette=parseBrief(JSON.stringify({mode:"palette",terms:color}))!;
assert.ok(visualReview([witness],palette).hits.some(h=>h.id===witness.id));
assert.equal(visualReview([{name:"Bala Ged Recovery"}],art).read[0].back?.face,"back");
console.log("PASS exact printing, shared names, unmatched artwork, selected palette and reverse face.");
