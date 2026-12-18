// Run without a network or database via test-store-readiness.cjs
import assert from "node:assert/strict";
import { checkTools, savedOrderCeiling } from "../src/lib/professor-deck-editor/assistant-tools";
import { rememberShoppingDraft, readShoppingDraft, earlierDialogue, readEarlierDialogue, portableConversation, readConversationMemory, withTurn, type ConversationMemory }
  from "../src/lib/professor-deck-editor/conversation-memory";
import { readResultContext, resultContext, resultPicks, exactCart } from "../src/lib/professor-deck-editor/result-memory";

const list = [
  { id:"a",name:"Enduring Courage",inventoryItemId:"a1",price:3.49,condition:"NM",finish:"foil" },
  { id:"b",name:"Yoshimaru, Ever Faithful",inventoryItemId:"b2",price:8.33,condition:"NM",finish:"nonfoil" }
];
const raw = {
  messages:[], credit:500, tools:[{type:"cart"}],
  results:{source:"shop",shown:2,rows:list,remembered:[2],last:{type:"resultCart",positions:["2"],quantity:2,limit:17}},
};
const clean=readConversationMemory(raw)!;
assert(clean && !("credit" in clean) && !("tools" in clean));
for(const invalid of [0,-1,3,1.5])assert.equal(readConversationMemory({...raw,results:{...raw.results,shown:invalid}}),undefined);
assert.equal(readConversationMemory({...raw,messages:[{role:"assistant",content:"test"}]}),undefined);
const cross=(m:ConversationMemory)=>readConversationMemory(JSON.parse(JSON.stringify(portableConversation(m))))!;
let next=cross(withTurn(clean,"Remember the second one","Yoshimaru, Ever Faithful"));
next=cross(withTurn(next,"Remember that I prefer tokens and dislike infinite combos.","Understood."));
for(let i=0;i<14;i++)next=cross(withTurn(next,"Question "+i,"Answer "+i,"Commander "+i));
assert.equal(next.messages.length,20);
assert.match(next.messages.at(-2)!.content,/Commander 13/);
assert.deepEqual(next.notes,["Favorite card · Yoshimaru, Ever Faithful","I prefer tokens and dislike infinite combos."]);
assert.deepEqual(next.results?.remembered,[2]);
assert.equal(next.results?.last?.limit,17);
const context=JSON.stringify(resultContext(next.results));
for(const field of ["inventoryItemId","condition","price","finish"])assert(!context.includes(field));
const tool={type:"resultHold",cards:["2"],quantity:2,maxSubtotal:17} as const;
const request={...tool,cards:[...tool.cards]};
const picks=resultPicks(next.results,request);
const offers=list.map(row=>({...row,onlineQty:3,available:3})).reverse();
assert.equal(exactCart(picks,offers,[],request).total,16.66);
assert.throws(()=>exactCart(picks,[{...offers[0],price:8.34}],[],request));
assert.throws(()=>exactCart(picks,[{...offers[0],inventoryItemId:"other"}],[],request));
const replaced=cross({...next,results:undefined});
assert.equal(replaced.results,undefined);
assert(replaced.notes?.some(n=>n.includes("Yoshimaru")));
assert.equal(replaced.saved?.rows[0].inventoryItemId,list[1].inventoryItemId);
assert.equal(replaced.saved?.rows.length,1);
const snapshot=resultContext(replaced.saved);
assert(!JSON.stringify(snapshot).includes("inventoryItemId"));
const fromSaved=checkTools([{type:"resultCart",cards:["1"],from:"saved"}],null,[],[],null,false,
  resultContext(next.results),"Preview my saved copy",snapshot)[0];
assert.equal(fromSaved.from,"saved");
assert.equal(resultPicks(replaced.saved,fromSaved)[0].id,list[1].id);
assert.throws(()=>checkTools([fromSaved],null,[],[],null,false,resultContext(next.results)));
const cancelled=withTurn(clean,"Discard my pickup proposal.","No action taken.");
assert(!cancelled.results?.last);
assert.equal(cancelled.results?.rows[1].id,"b");
const orderLimit=savedOrderCeiling(["I like tokens.","My total budget for any card order is $6."]);
assert.equal(orderLimit,600);
assert.equal(savedOrderCeiling(["Try to keep my deck under $50."]),null);
const plan=(q:string)=>checkTools([{type:"resultCart",cards:["2"],maxSubtotal:9}],null,[],[],null,false,
  resultContext(clean.results),q,undefined,orderLimit)[0].maxSubtotal;
assert.equal(plan("Buy this one"),6);
assert.equal(plan("For this order only allow $9"),9);
assert.equal(plan("My regular budget applies."),6);
assert.equal(plan("Keep this under $4"),3.99);
let convention=cross(rememberShoppingDraft(clean,[{type:"shelfCart",cards:[],from:"separate",maxSubtotal:59.99}]));
for(let i=0;i<14;i++)convention=cross(withTurn(convention,"Question "+i,"Answer "+i));
assert.deepEqual(convention.shoppingDraft,{scope:"all decks",copies:"separate",ceilingCents:5999});
const revised=checkTools([{type:"shelfCart",cards:[],maxSubtotal:50}],null,[],[],null,false,undefined,
  "Drop ten bucks off that ceiling. I can share now.",undefined,null,undefined,undefined,convention.shoppingDraft);
assert.equal(revised[0].maxSubtotal,49.99);
assert.equal(revised[0].from,undefined);
assert.equal(checkTools([{type:"shelfCart",cards:[]}],null,[],[],null,false,undefined,
  "Cut that limit by $5.",undefined,null,undefined,undefined,convention.shoppingDraft)[0].maxSubtotal,54.99);
convention=cross(rememberShoppingDraft(convention,revised));
assert.equal(convention.shoppingDraft?.copies,"shared");
assert.equal(convention.shoppingDraft?.ceilingCents,4999);
const correction=(prompt:string,usd:number)=>checkTools([{type:"shelfCart",cards:[],maxSubtotal:usd}],null,[],[],null,false,
  undefined,prompt,undefined,null,undefined,undefined,convention.shoppingDraft)[0].maxSubtotal;
assert.equal(correction("Loosen it by five dollars, show me the updated preview",54.99),54.99);
assert.equal(correction("Don't loosen it by five dollars",54.99),49.99);
assert.equal(correction("Make it $7.25 less",100),42.74);
assert.equal(withTurn(convention,"Drop the shopping plan. Find my event.","Okay").shoppingDraft,undefined);
const scheduled=cross({...convention,eventOrder:{filter:"upcoming",ids:["friday1","friday2"]}});
assert.deepEqual(scheduled.eventOrder?.ids,["friday1","friday2"]);
assert.equal(withTurn(scheduled,"Forget the event.","Okay").eventOrder,undefined);
assert.equal(withTurn(convention,"Forget my shopping preview.","Okay").shoppingDraft,undefined);
assert.equal(readShoppingDraft({scope:"all decks",copies:"shared",ceilingCents:-1}),undefined);
assert.deepEqual(readShoppingDraft({...convention.shoppingDraft,tools:[{type:"hold"}],accountId:"private"}),convention.shoppingDraft);
const namedBrief=cross(rememberShoppingDraft(convention,[
  {type:"hold",scope:"named",cards:["Stone"],quantity:2,samePrinting:true,maxSubtotal:7.01},
  {type:"hold",scope:"named",cards:["Signet"],quantity:1,missing:true,maxSubtotal:7.01}
]));
assert.equal(namedBrief.shoppingDraft?.purpose,"pickup");
assert.deepEqual(namedBrief.shoppingDraft?.wants,[
  {title:"Stone",count:2,matching:true,missing:false},
  {title:"Signet",count:1,matching:false,missing:true}
]);
const amend=checkTools([{type:"cart",scope:"named",cards:["Signet"]}],null,[{name:"Signet"} as import("../src/lib/professor-deck-editor/retheme").ThemeCard],[],null,false,undefined,
  "Just the signet, same budget.",undefined,null,undefined,undefined,namedBrief.shoppingDraft);
assert.equal(amend[0].maxSubtotal,7.01);
const titles=["Sol Ring","Command Tower","Arcane Signet"];
const common=titles.map(name=>({name} as import("../src/lib/professor-deck-editor/retheme").ThemeCard));
const gift=checkTools(titles.map((name,i)=>({type:"cart",cards:[name],quantity:[2,3,1][i],samePrinting:true,maxSubtotal:23.99})),
  null,common,[],null,false,undefined,"Two identical copies of Sol Ring, three Command Tower and one Arcane Signet. Pickup cart under $24. Don't deduct my own copies.");
assert.deepEqual(gift.map(t=>t.type),["hold","hold","hold"]);
assert.deepEqual(gift.map(t=>!!t.samePrinting),[true,false,false]);
const resumed=cross(rememberShoppingDraft({messages:[]},gift));
const corrected=checkTools([{type:"cart",cards:titles.slice(0,2),quantity:null,samePrinting:true}],
  null,common,[],null,false,undefined,"Drop the Signet, turn that into a regular cart, keep everything else.",
  undefined,null,undefined,undefined,resumed.shoppingDraft);
assert.deepEqual(corrected.map(t=>[t.type,t.cards[0],t.quantity,t.maxSubtotal,!!t.samePrinting]),
  [["cart","Sol Ring",2,23.99,true],["cart","Command Tower",3,23.99,false]]);
// The player comes back from a binder lookup and changes quantities only.
// The model chose a regular cart, which must not reset pickup or matching terms.
const giftOrder=cross(rememberShoppingDraft(resumed,[{type:"inspect",cards:["Command Tower"]}]));
const afterDetour=checkTools([{type:"cart",cards:["Sol Ring","Command Tower"],quantity:2}],
  null,common,[],null,false,undefined,"Remove a single Tower. Lower the cap by $2.50. Keep everything else.",
  undefined,null,undefined,undefined,giftOrder.shoppingDraft);
assert.deepEqual(afterDetour.map(t=>[t.type,t.cards[0],t.quantity,t.maxSubtotal,!!t.samePrinting]),
  [["hold","Sol Ring",2,21.49,true],["hold","Command Tower",2,21.49,false]]);
const nextOrder=cross(rememberShoppingDraft(giftOrder,afterDetour));
const release=checkTools([{type:"hold",cards:["Sol Ring","Command Tower"],quantity:2,samePrinting:false}],
  null,common,[],null,false,undefined,"Keep the rest. I changed my mind about matching copies of Sol Ring. Any printings are fine.",
  undefined,null,undefined,undefined,nextOrder.shoppingDraft);
assert.deepEqual(release.map(t=>[t.type,t.quantity,!!t.samePrinting]),[["hold",2,false],["hold",2,false]]);
const cutBudget=checkTools([{type:"hold",cards:["Sol Ring"],quantity:2,maxSubtotal:10.75}],
  null,common,[],null,false,undefined,"Drop the Towers and halve the spending cap. I ditched pickup, just a normal shopping cart.",
  undefined,null,undefined,undefined,nextOrder.shoppingDraft);
assert.equal(cutBudget[0].maxSubtotal,10.74);
assert.equal(cutBudget[0].type,"cart");
const mixed=checkTools([{type:"cart",cards:["Sol Ring"],quantity:2,samePrinting:true},
  {type:"cart",cards:["Command Tower"],quantity:2,samePrinting:false}],
  null,common,[],null,false,undefined,"Keep two matching copies of Sol Ring, but for Command Tower any printings are fine.",
  undefined,null,undefined,undefined,nextOrder.shoppingDraft);
assert.deepEqual(mixed.map(t=>!!t.samePrinting),[true,false]);
const uneven=checkTools([{type:"hold",cards:["Sol Ring"],quantity:2,samePrinting:true},
  {type:"hold",cards:["Arcane Signet","Command Tower"],quantities:[3,1]}],null,common,[],null,false,undefined,
  "Keep everything else, cut the Towers to one.",undefined,null,undefined,undefined,giftOrder.shoppingDraft);
assert.deepEqual(uneven.map(t=>[t.cards[0],t.quantity]),[["Sol Ring",2],["Arcane Signet",3],["Command Tower",1]]);
for(const quantities of [[1],[1,0],[1,100],[1,"2"]])
  assert.throws(()=>checkTools([{type:"cart",cards:["Arcane Signet","Command Tower"],quantities}],null,common,[],null,false));
const overlap=[{type:"hold",cards:["Sol Ring","Command Tower"],quantity:2,samePrinting:true},
  {type:"hold",cards:["Command Tower"],quantity:3},
  {type:"hold",cards:["Arcane Signet"],quantity:2}];
const reconciled=checkTools(overlap,null,common,[],null,false,undefined,
  "Make the Signets two. Keep the rest the same.",undefined,null,undefined,undefined,giftOrder.shoppingDraft);
assert.deepEqual(reconciled.map(t=>[t.cards[0],t.quantity]),[["Sol Ring",2],["Command Tower",3],["Arcane Signet",2]]);
assert.throws(()=>checkTools(overlap,null,common,[],null,false,undefined,
  "Change the Command Tower count. Keep the rest the same.",undefined,null,undefined,undefined,giftOrder.shoppingDraft));
const older=earlierDialogue(next.messages);
assert.equal(older.length,10);
assert.deepEqual(readEarlierDialogue(older),older);
assert.deepEqual(readEarlierDialogue([...older,...older]),[]);
assert.deepEqual(readEarlierDialogue(older.slice(1)),[]);
assert.deepEqual(readEarlierDialogue([{role:"user",content:"hello",credit:100},{role:"assistant",content:"Hi",tools:["hold"]}]),
  [{role:"user",content:"hello"},{role:"assistant",content:"Hi"}]);
const updated=withTurn({...next,notes:["I prefer tokens","My shopping budget is $4"]},"Remember that my shopping budget is $6.","Okay.");
assert.deepEqual(updated.notes,["I prefer tokens","my shopping budget is $6."]);
assert.equal(savedOrderCeiling(updated.notes),600);
const cleared=withTurn(updated,"Forget my shopping budget.","Cleared.");
assert.deepEqual(cleared.notes,["I prefer tokens"]);
assert.equal(savedOrderCeiling(cleared.notes),null);
const cheap=readResultContext(resultContext({...clean.results!,last:{type:"resultHold",positions:["1","2"],quantity:1}}));
assert.deepEqual(cheap?.costRanks,[1,2]);
const drop=(position:string)=>checkTools([{type:"resultEstimate",cards:[position]}],null,[],[],null,false,cheap,
  "Drop the cheaper of the two singles");
assert.throws(()=>drop("1"));
assert.equal(drop("2")[0].cards[0],"2");
const large=cross({...next,results:{source:"shop",rows:Array(501).fill(list[0]),shown:8}});
assert(!large.results);
assert.equal(large.messages.length,20);
console.log("PASS durable preferences, remembered titles, 14 intervening turns, result order, checkout revalidation, private context and size limits");
