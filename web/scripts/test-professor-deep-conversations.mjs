// From web, after the private live sessions. Read-only. No network, secrets,
// deployment or writes. This tests observed transcripts and tool plans.
// Use the separate open-decks and browser runners to execute the plans.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const load=(label)=>JSON.parse(readFileSync(".cache/coach-eval/open-"+label+".json","utf8"));
const samples=[];
function pair(group,source,index,replay){
  const old=load(group+"/"+source)[index];
  const [now]=load(replay.includes("/")?replay:group+"/"+replay);
  assert.equal(old.q,now.q);
  assert.equal(old.surface,now.surface);
  assert.equal(now.out.mode,"model");
  for(const t of [old,now])assert(t.report.ms>0&&t.report.calls>0);
  samples.push([old.report.ms,now.report.ms]);
  return now;
}
function checked(description,check){check();console.log("PASS",description)}
const parties=load("checkout/deep-6");
checked("Eight recipients and a corrected split",()=>{
  for(const [index,sample] of [[1,"fixdeep1b-6"],[2,"fixdeep2b-6"]]){
    const {out,report}=pair("checkout","deep-6",index,sample);
    assert.deepEqual(out.tools.map(t=>t.type),["resultEstimate"]);
    assert.deepEqual(report.quote.items.map(i=>i.slice(0,2)),[["Chief Warg's Company",1],["Collected Company",1],["Flow State",6]]);
    assert.equal(report.quote.total,10.91);
    assert.equal(report.quote.delta,-0.09);
  }
});
checked("Cheaper single dropped, old selection and cap respected",()=>{
  const {report,out}=pair("checkout","deep-6",7,"fixdeep7a-6");
  assert.deepEqual(out.tools.map(t=>t.type),["resultEstimate"]);
  assert.deepEqual(report.quote.items.map(i=>i.slice(0,2)),[["Flow State",4],["Collected Company",1]]);
  assert.equal(report.quote.total,7.44);
  assert.equal(report.quote.delta,-0.56);
});
checked("Delayed cross-page recall without another action",()=>{
  const {out}=parties[9];
  assert.equal(out.mode,"model");
  assert.deepEqual(out.tools,[]);
  for(const re of [/birthday/i,/draft/i,/8 people/i,/dog/i,/4 × Flow State/,/1 × Collected Company/])assert.match(out.reply,re);
});
checked("Seven means power, never an illegal opening hand",()=>{
  const {out}=pair("binder","deep-25",1,"fixdeep1a-25");
  assert.match(out.reply,/Rograkh.*7 power/);
  assert.doesNotMatch(out.reply,/opening hand/);
  assert.deepEqual(out.tools,[]);
});
checked("Equipment math and remembering the prize across a restart",()=>{
  const {out}=pair("binder","deep-25",2,"fixdeep2a-25");
  assert.match(out.reply,/Blackblade Reforged/);
  assert.match(out.reply,/seven lands/i);
  assert.match(out.reply,/\+7\/\+7/);
  const correction=load("binder/deep-25")[7].out;
  assert.match(correction.reply,/6 other artifacts/);
  assert.match(correction.reply,/Germ does not count/i);
});
checked("Gift pair combined cap and one-card revision",()=>{
  const {out,report}=pair("binder","deep-25",5,"fixdeep5a-25");
  assert(out.tools.every(t=>t.type==="hold"&&!t.missing&&t.maxSubtotal===5.99));
  assert.equal(report.hold.price,5.18);
  const next=load("binder/deep-25")[6];
  assert.deepEqual(next.out.tools.map(t=>[t.type,t.cards,t.maxSubtotal]),[["hold",["Sol Ring"],2]]);
  assert.equal(next.report.hold.price,1.58);
});
const isshin=(index,version)=>pair("deck","deep-19",index,"recall/fixdeep"+index+version+"-19").out;
checked("Attack triggers and unblocked damage included",()=>{
  const {reply}=isshin(0,"a");
  assert.deepEqual(reply.match(/[+-]\d+(?= life)/g)?.slice(0,4),["+2","-13","-2","-2"]);
});
checked("Trigger placement, resolution order, final totals",()=>{
  const {reply}=isshin(1,"c");
  assert.deepEqual(reply.match(/(?<=40 → )\d+/g),["42","27","38","38","42","15","38","38"]);
  assert.match(reply,/bottom to top .*Shared Animosity.*Adeline/);
  assert.match(reply,/first to last .*Adeline.*Shared Animosity/);
});
checked("Two full entry-payoff previews preserve pin, ramp and existing payoff",()=>{
  for(const [i,v] of [[2,"d"],[3,"c"]]){
    const {reply,tools}=isshin(i,v);
    const steps=tools.filter(t=>t.type==="swap");
    assert.deepEqual(steps.map(t=>t.cards[1]).sort(),["Impact Tremors","Purphoros, God of the Forge"]);
    for(const {cards} of steps){
      assert(reply.includes(cards.join(" → ")));
      assert(["The Ozolith","Hexing Squelcher","Basri Ket"].includes(cards[0]));
    }
    if(i===2)assert(tools.some(t=>t.type==="protect"&&t.cards[0].startsWith("Adeline,")));
  }
});
checked("All four seats with and without the additions",()=>{
  const {reply}=isshin(5,"d");
  assert.deepEqual(reply.match(/(?<=40 → )\d+/g),["42","27","38","38","42","9","20","20"]);
});
for(const [source,index] of [["last",0],["last",1],["last",3],["last",5],["review",3]]){
  const base="fix"+source+index;
  pair("recall",base+"pre-0",0,base+"post-0");
}
for(const [i,label] of ["before","after"].entries()){
  const values=samples.map(r=>r[i]).sort((a,b)=>a-b);
  const mid=values.length/2;
  console.log(label,{pairs:values.length,meanMs:values.reduce((a,b)=>a+b)/values.length,medianMs:(values[mid-1]+values[mid])/2,slowestMs:values.at(-1)});
}
