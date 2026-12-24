// From web: node scripts/test-professor-coach.mjs. No environment file, database or vendor calls.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const src = new URL("../src/", import.meta.url);
process.env.ADMIN_SESSION_SECRET = randomUUID();
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith("@/") || (ctx.parentURL?.startsWith(src.href) && spec.startsWith("."))) {
      const url = spec.startsWith("@/") ? new URL(spec.slice(2), src) : new URL(spec, ctx.parentURL);
      return { url: url.href + ".ts", format: "commonjs", shortCircuit: true };
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.startsWith(src.href) && url.endsWith(".ts")) {
      const source = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText;
      return { source, format: "commonjs", shortCircuit: true };
    }
    return next(url, ctx);
  },
});
const firebase = fileURLToPath(new URL("lib/firebase/admin.ts", src));
require.cache[firebase] = {
  id: firebase,
  filename: firebase,
  loaded: true,
  exports: { getAdminFirestore: () => null },
};
const { NextRequest } = require("next/server");
function inject(path, exports) {
  const id = fileURLToPath(new URL("lib/" + path + ".ts", src));
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
process.env.CUSTOMER_SESSION_SECRET = randomUUID();
delete process.env.PROFESSOR_COACH_MODEL;
delete process.env.PROFESSOR_COACH_CALLS_PER_HOUR;
delete process.env.OPENAI_API_KEY;
globalThis.fetch = async () => {
  throw new Error("No network in fixtures");
};
const user = "alice",
  shop = "demo";
inject("storage/data-store", {
  dataStore: {
    getCustomer: async (id) => ({ id, email: id + "@example.test", storeId: shop }),
    getStore: async (id) => ({ id, storeName: "Demo" }),
  },
});
inject("deck-builder/deck-builder-service", { resolveStoreBySlug: async (slug) => ({ id: slug }) });
// Isolate the no-catalog fallback. Printing cases install their own fixture below.
inject("deck-synthesis/professor-brew-catalog-runtime-v1", { getDeckResolutionCatalogRuntime: async () => null });
inject("professor-deck-editor/semantic-facts-v1", {
  withSemanticFactsV1: (cards) => cards.map((c) => ({ ...c, semantic: { derivedRoles: [] } })),
});
let calls = 0;
const requests = [];
let failNextReply;
const scriptedReplies=[];
let answer = { reply: "Try another source of draw.", proposalIndex: 2 };
inject("card-flow-v2/openai-json", {
  callOpenAiJsonWithUsage: async (system, content, options) => {
    requests.push({system,content,options});
    calls++;
    if (failNextReply) {
      const error=failNextReply;
      failNextReply=undefined;
      throw error;
    }
    return { parsed: scriptedReplies.shift()??answer };
  },
});
const { createCustomerSessionToken, COOKIE_NAME } = require("@/lib/auth/customer-session");
const { createEditableDeckIfAbsentV1, getEditableDeckV1 } = require("@/lib/professor-deck-editor/store-v1");
const { POST } = require("@/app/api/store/[slug]/professor/coach/route");
const card = (name, copies = 1, board = "mainboard") => ({ name, copies, board, isLand: name === "Forest" });
const deck = {
  deckId: "alice_hand-tree",
  storeId: shop,
  storeSlug: shop,
  customerId: user,
  commander: { name: "Alpha" },
  partner: { name: "Beta" },
  revision: 4,
  cards: [
    card("Forest", 35),
    card("Bench", 1, "considering"),
    card("Old Rock"),
    card("Old Tome"),
    card("Retired", 1, "cut"),
  ],
  measuredBracket: { atRevision: 3, bracket: 4 },
};
await createEditableDeckIfAbsentV1(deck);
await createEditableDeckIfAbsentV1({ ...deck, deckId: "elsewhere", storeId: "other" });
const original = await getEditableDeckV1(deck.deckId);
const proposals = [
  { out: "Retired", in: "Ghost", reason: "Stale cut" },
  { out: "Old Rock", in: "Energy Stone", reason: "Early ramp" },
  { out: "Old Tome", in: "New Tome", reason: "Repeatable card draw" },
  { out: "Old Tome", in: "Old Rock", reason: "Already present" },
];
async function ask(content, changes = {}, id = user, slug = shop) {
  const cookie = id
    ? COOKIE_NAME +
      "=" +
      createCustomerSessionToken({ customerId: id, email: id + "@example.test", role: "customer" })
    : "";
  const req = new NextRequest("https://example.test/api/store/" + slug + "/professor/coach", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify({
      deckId: deck.deckId,
      messages: [{ role: "user", content }],
      summary: "",
      proposals,
      ...changes,
    }),
  });
  const res = await POST(req, { params: Promise.resolve({ slug }) });
  return { status: res.status, ...(await res.json()) };
}
assert.equal((await ask("Why?", {}, "")).status, 401);
assert.equal((await ask("Why?", {}, "bob")).status, 404);
assert.equal((await ask("Why?", {}, user, "other")).status, 403);
assert.equal((await ask("Why?", { deckId: "elsewhere" })).status, 404);
assert.equal((await ask("Why?", { revision: 1 })).status, 409);
assert.equal((await ask("Why?", { messages: [] })).status, 400);
assert.equal((await ask("Why?", { messages: [{ role: "assistant", content: "x" }] })).status, 400);
const lands = await ask("How many lands are there?");
assert.equal(lands.mode, "local");
assert.match(lands.reply, /35 lands among 37/);
assert.match(lands.reply, /98 library cards/);
assert.match((await ask("What bracket?")).reply, /stale/i);
assert.equal((await ask("Which swap improves draw?")).proposalIndex, 2);
assert.equal((await ask("Swap #2")).proposalIndex, 1);
assert.equal((await ask("Option 1")).proposalIndex, undefined);
assert.equal((await ask("Option 4")).proposalIndex, undefined);
const earlier = await ask("Can I ramp faster?");
assert.equal(earlier.proposalIndex, 1);
const follow = await ask("", {
  messages: [
    { role: "assistant", content: earlier.reply },
    { role: "user", content: "Another one?" },
  ],
});
assert.equal(follow.proposalIndex, 2);
assert.equal((await ask("I want to keep Old Rock")).proposalIndex, 2);
const partial = {
  ...deck,
  customerId: "p",
  deckId: "p_hand-second",
  commander: { name: "Grand Arbiter Augustin IV" },
  partner: { name: "Braids, Cabal Minion" },
  cards: [card("Ancient Tomb"), card("Island", 33), card("Chrome Mox", 1, "cut")],
};
await createEditableDeckIfAbsentV1(partial);
const open = {
  deckId: partial.deckId,
  summary: "Target B3. 99 Game Changers",
  proposals: [
    { out: "Open slot", in: "Small Rock", reason: "Ramp 0/8" },
    { out: "Open slot", in: "New Tome", reason: "Draw 3/10" },
    { out: "Ancient Tomb", in: "New Tower", reason: "Remove a flagged card." },
  ],
};
const add = await ask("How do I improve my draws?", open, "p");
assert.equal(add.proposalIndex, 1);
assert.match(add.reply, /Add New Tome/);
assert.doesNotMatch(add.reply, /replac|Open slot/i);
const scan = await ask("Am I within my bracket?", open, "p");
assert.match(scan.reply, /Game Changers 3\/3/);
assert.match(scan.reply, /Permanent Fast Mana 1\/0/);
assert.match(scan.reply, /Ancient Tomb/);
assert.equal(scan.proposalIndex, 2);
assert.match((await ask("What about B4?", open, "p")).reply, /Permanent Fast Mana 1\/3/);
await createEditableDeckIfAbsentV1({ ...partial, deckId: "p_full", cards: [card("Island", 98)] });
assert.equal((await ask("Option 1", { ...open, deckId: "p_full" }, "p")).proposalIndex, undefined);
assert.equal(calls, 0);
// History is sent by the same client as the ordinary proposals. An
// incidental price question or the assistant's own wording must never lock a card.
const historyDeck={...deck,deckId:"memory_turns",customerId:"memory"};
await createEditableDeckIfAbsentV1(historyDeck);
const turns=(...conversation)=>ask("",{
 deckId:historyDeck.deckId,
 messages:conversation.map((content,index)=>({role:index%2?"assistant":"user",content})),
},"memory");
assert.equal((await turns("Keep Old Rock","Understood","Swap #2")).action,undefined);
assert.match((await turns("Keep Old Rock","Understood","What did I ask you to keep?")).reply,/Old Rock/);
assert.equal((await turns("Keep Old Rock","Understood","Unlock Old Rock","Released","Swap #2")).proposalIndex,1);
assert.equal((await turns("Which cards are worth under $5?","Keep Old Rock","Swap #2")).proposalIndex,1);
assert.equal((await turns("Under $5 please","Understood","Swap #2")).action,undefined);
assert.equal((await turns("Use only cards I own","Understood","Swap #2")).action,undefined);
const comparison=await turns("Suggest a swap","Energy Stone","Another one","New Tome","Compare that with the first one.");
assert.equal(comparison.action,undefined);
assert.match(comparison.reply,/Energy Stone/);
assert.match(comparison.reply,/New Tome/);
const endgameDeck = {
  ...deck,
  deckId: "test_finish",
  customerId: "test",
  commander: { name: "Juri, Master of the Revue" },
  partner: undefined,
  cards: [card("Goblin Bombardment"), card("Old Rock"), card("Swamp", 97)],
};
await createEditableDeckIfAbsentV1(endgameDeck);
const finishReview = {
  deckId: endgameDeck.deckId,
  proposals: [{ out: "Goblin Bombardment", in: "New Tome", reason: "Draw" }, proposals[1]],
};
const line = await ask("How do I win?", finishReview, "test");
assert.equal(line.mode, "local");
assert.match(line.reply, /Goblin Bombardment/);
assert.match(line.reply, /ten damage/i);
assert.match(line.reply, /same opponent/i);
assert.equal((await ask("Suggest a swap", finishReview, "test")).proposalIndex, 1);
assert.equal((await ask("Option 1", finishReview, "test")).proposalIndex, undefined);
await createEditableDeckIfAbsentV1({
  ...endgameDeck,
  deckId: "test_bench",
  cards: [card("Goblin Bombardment", 1, "considering")],
});
const partialLine = await ask("What's my win condition?", { deckId: "test_bench" }, "test");
assert.doesNotMatch(partialLine.reply, /Goblin Bombardment/);
assert.match(partialLine.reply, /complete finish/i);
process.env.PROFESSOR_COACH_MODEL = "fixture";
process.env.OPENAI_API_KEY = "fixture";
assert.equal((await ask("What to change?")).mode, "local");
process.env.PROFESSOR_COACH_CALLS_PER_HOUR = "3";
assert.equal((await ask("What to change?")).mode, "model");
const longReview = await ask("", {
  messages: [
    ...Array.from({ length: 5 }, () => ({ role: "assistant", content: "x".repeat(2000) })),
    { role: "user", content: "Which swap improves draw?" },
  ],
  proposals: [
    ...proposals,
    ...Array.from({ length: 35 }, (_, i) => ({
      out: "Old Rock",
      in: "Alternative " + i,
      reason: "y".repeat(400),
    })),
  ],
});
assert.equal(longReview.mode, "model");
answer = { reply: "Stale option", proposalIndex: 0 };
assert.equal((await ask("What to change?")).mode, "local");
assert.equal((await ask("What to change?")).mode, "local");
assert.equal(calls, 3);
assert.deepEqual(await getEditableDeckV1(deck.deckId), original);
console.log(
  "PASS Professor coach scope, saved counts, stale swaps, follow-up, model guard, read-only response.",
);

// Exercise the production router with a single card followed by the entire list.
const { lookupCoach } = require("@/lib/professor-deck-editor/coach-lookup");
const cardInfo = { canonicalName: "Sol Ring", oracleId: "ring" };
inject("deck-synthesis/professor-brew-catalog-runtime-v1", {
  getDeckResolutionCatalogRuntime: async () => ({
    byNormalizedName: new Map([["sol ring", [cardInfo]]]),
    byOracleId: new Map([["ring", cardInfo]]),
  }),
});
const ownedRow = {
  storeId: shop,
  customerId: user,
  oracleId: "ring",
  scryfallId: "p1",
  displayName: "Sol Ring",
  status: "owned",
  quantity: 2,
};
inject("storage/data-store", {
  dataStore: {
    getCollectionCards: async () => [ownedRow, { ...ownedRow, customerId: "bob", scryfallId: "p2" }],
  },
});
const stockRows = ["a", "b", "c", "wrong-store"].map((id, i) => ({
  id,
  storeId: i === 3 ? "other" : shop,
  displayName: "Sol Ring",
  catalogOracleId: "ring",
}));
inject("deck-builder/store-inventory-cache", { getCachedStoreInventory: async () => stockRows });
let checked = 0;
inject("deck-synthesis/professor-brew-inventory-match-v4-3-v1", {
  matchProfessorDeckCardsInStoreInventory: async ({ cardNames }) => {
    checked++;
    assert.ok(cardNames.includes("Sol Ring"));
    assert.ok(!cardNames.includes("Retired"));
    return {
      inventoryByName: {
        "Sol Ring": {
          shelfCopies: stockRows.map(({ id }, i) => ({
            inventoryItemId: id,
            quantity: 2,
            scryfallId: i === 3 ? "p3" : i === 2 ? "p2" : "p1",
            setCode: i === 3 ? "OTHER" : i === 2 ? "LAB" : "CMD",
            collectorNumber: "19",
          })),
        },
      },
    };
  },
});
const withRing = { ...deck, cards: [...deck.cards, { ...card("Sol Ring"), oracleId: "ring" }] };
const single = {
  role: "user",
  content: "Does the store have any different printings of Sol Ring that I don't have?",
};
const first = await lookupCoach(withRing, { messages: [single], proposals: [] });
assert.match(first.reply, /without a matching binder ID: LAB #19/);
assert.doesNotMatch(first.reply, /OTHER/);
for (const question of [
  "Does the store have multiple versions of any printings in this deck?",
  "Which cards in my deck have multiple printings in this store?",
]) {
  const result = await lookupCoach(withRing, {
    messages: [single, { role: "assistant", content: first.reply }, { role: "user", content: question }],
    proposals: [],
  });
  assert.match(result.reply, /Sol Ring · 2 printings in stock/);
  assert.doesNotMatch(result.reply, /OTHER/);
}
assert.equal(checked, 3);
assert.equal(calls, 3);
console.log(
  "PASS printing questions, distinct editions, store isolation, binder scope and deck-wide follow-up",
);

// Exercise the OpenAI path separately from the deterministic command tests.
const api = require("@/app/api/store/[slug]/professor/coach/advice");
const fixturePool = ["Alpha","Beta","Old Rock","Old Tome","Forest"].map((name,i)=>({
 id:String(i), name, text:"Ability of "+name, types:"Artifact", ci:[], mv:i,
}));
const question = "WHATS THE BEST THING ABOUT THIS DECK?";
const request = api.parseQuestion({assistant:true,deckId:deck.deckId,messages:[{role:"user",content:question}]});
const isolated={...deck,storeId:"model-unit"};
process.env.PROFESSOR_COACH_MODEL="fixture";
process.env.OPENAI_API_KEY="fixture";
process.env.PROFESSOR_COACH_CALLS_PER_HOUR="8";
answer={reply:"The two strongest cards are Old Rock and Old Tome.",tools:[]};
const start=requests.length;
const firstAnswer=await api.coach(isolated,request,fixturePool);
assert.equal(firstAnswer.mode,"model");
assert.equal(requests.length,start+2);
const sent=requests[start];
assert(sent.options.schema);
assert(sent.content.at(-1).text.includes(question));
const evidence=JSON.parse(sent.content[0].text);
assert.equal(evidence.verified.rules["Old Tome"],"Ability of Old Tome");
assert(!evidence.verified.library.some(([name])=>name==="Bench"));
assert.equal(requests[start+1].options.schema,undefined);
answer={reply:"Review the cart.",tools:[{type:"credit"},{type:"cart",scope:"named",cards:["Old Tome"],maxSubtotal:8}]};
const prepared=await api.coach(isolated,{...request,messages:[{role:"user",content:"Check my credit and prepare Old Tome up to $8."}]},fixturePool);
assert.deepEqual(prepared.tools.map(t=>t.type),["credit","cart"]);
assert.equal(prepared.tools[1].maxSubtotal,8);
answer={reply:"Unauthorized action",tools:[{type:"checkout"}]};
assert.equal((await api.coach(isolated,request,fixturePool)).tools,undefined);
const {editProblem,reviewOptions}=require("@/lib/professor-deck-editor/assistant-review");
const {spendingCeiling}=require("@/lib/professor-deck-editor/assistant-tools");
const {emptyRules}=require("@/lib/professor-deck-editor/coach-goals");
assert.equal(spendingCeiling("buy 2 under $10.25."),1024);
assert.equal(spendingCeiling("3 copies at most $1,000"),100000);
assert.equal(spendingCeiling("turn 3, I paid $5 last week"),null);
assert.equal(spendingCeiling("up to $10",500),500);
const expanded=[...fixturePool,...["Sol Ring","New Tome","New Rock"].map(name=>({...fixturePool[0],name,id:name==="Sol Ring"?"ring":name}))];
const pairA={out:"Old Rock",in:"New Rock"},pairB={out:"Old Tome",in:"New Tome"};
const context={locked:[],rules:emptyRules()};
const changed={...context,locked:["Old Rock"]};
assert.deepEqual(reviewOptions(deck,changed,expanded,[pairA,pairB]),[{option:1,unavailable:true},{option:2,...pairB}]);
const swaps=[pairA,pairB].map(p=>({type:"swap",cards:[p.out,p.in]}));
assert.match(await editProblem(deck,changed,expanded,swaps),/protected/);
assert.match(await editProblem(deck,context,expanded,[swaps[0],swaps[0]]),/different/);
assert.match(await editProblem(deck,context,expanded,[{type:"swap",cards:["Old Tome","Old Rock"]}]),/already/);
const own={...context,rules:{...context.rules,owned:true}};
assert.match(await editProblem(deck,own,expanded,swaps),/binder-only/);
assert.equal(await editProblem(deck,own,expanded,[{type:"swap",cards:["Old Tome","Sol Ring"]}]),undefined);
inject("deck-synthesis/professor-brew-inventory-match-v4-3-v1",{
  matchProfessorDeckCardsInStoreInventory:async({cardNames,storeSlug})=>{
    assert.equal(storeSlug,shop);
    return {inventoryByName:Object.fromEntries(cardNames.map(name=>[name,{inventoryItemId:name,cartEligible:true,quantity:1,onlineQty:1,listPrice:3.50}]))};
  }
});
const limit=cap=>({...context,rules:{...context.rules,cap}});
assert.equal(await editProblem(deck,limit(700),expanded,swaps),undefined);
assert.match(await editProblem(deck,limit(699),expanded,swaps),/above/);
answer={reply:"Compare these two changes.",tools:swaps};
const blocked=await api.coach(deck,{...request,activePlan:emptyRules(),messages:[{role:"user",content:"Preview both swaps for under $7."}]},expanded);
assert.match(blocked.reply,/above/);
assert.equal(blocked.tools,undefined);
const beforeRetry=requests.length;
answer={reply:"Review the proposed exchange.",tools:[swaps[0]],offerPreview:true,pairs:[{remove:pairA.out,add:pairA.in}]};
failNextReply=new Error("OpenAI completion reached its token limit");
const retry=await api.coach(isolated,{...request,shoppingDraft:{scope:"all decks",copies:"shared",ceilingCents:1999}},expanded);
assert.equal(retry.mode,"model");
assert.deepEqual(requests.slice(beforeRetry).map(r=>r.options.reasoningEffort),["low","medium","medium"]);
// A recovered exchange still requires a separate whole-revision review.
const exchangeProof=JSON.parse(requests[beforeRetry+2].content[0].text);
const delta=exchangeProof.tradeoffs;
assert.equal(exchangeProof.exactDraftLimit,"$19.99");
assert.equal(exchangeProof.shoppingDraft.ceilingCents,1999);
assert.deepEqual(exchangeProof.deckCounts,{library:37,commandZone:2,total:39,multipleCopies:{Forest:35}});
assert.equal(exchangeProof.activeTitles.includes("Retired"),false);
assert.equal(exchangeProof.activeTitles.includes("Bench"),false);
assert.equal(exchangeProof.columns.at(-1),"manaValue");
assert.ok(exchangeProof.rules.some(([n])=>n===swaps[0].cards[1]));
assert.equal(delta.out[0].name,swaps[0].cards[0]);
assert.equal(delta.incoming[0].name,swaps[0].cards[1]);
failNextReply=new Error("OpenAI request failed");
assert.equal((await api.coach(isolated,request,expanded)).mode,"local");
assert.equal(requests.length,beforeRetry+4);
assert.deepEqual(retry.tools[0].cards,swaps[0].cards);
for(const verdict of [false,undefined]){
  answer={reply:"This proposal loses the only enabler.",tools:[swaps[0]],offerPreview:verdict};
  const declined=await api.coach(isolated,request,expanded);
  assert.deepEqual(declined.tools,[]);
  assert.match(declined.reply,/held back/);
}
// Retaining an earlier suggestion must not silently cross two pairs.
const pairs=swaps.map(({cards})=>({remove:cards[0],add:cards[1]}));
const crossed={reply:"Keep New Rock and pair it with New Tome.",tools:[{type:"swap",cards:[pairA.out,pairB.in]}]};
const reviewed={reply:"One change helps ramp, the other helps draw.",offerPreview:true,pairs};
const revisit={...request,suggestedChanges:[pairs[0],{remove:pairB.out,add:"Earlier Card"}],messages:[{role:"user",content:"Keep the first swap and replace the other one."}]};
const repeat=()=>api.coach({...isolated,storeId:"paired-review"},revisit,expanded);
scriptedReplies.push(crossed,{...reviewed,offerPreview:false},reviewed);
const repaired=await repeat();
assert.deepEqual(repaired.tools.map(t=>t.cards),swaps.map(t=>t.cards));
assert.equal(repaired.reply,"1. Old Rock → New Rock\n2. Old Tome → New Tome\n\n"+reviewed.reply);
assert.equal(scriptedReplies.length,0);
scriptedReplies.push(crossed,reviewed,{...reviewed,pairs:pairs.slice(1)});
const conflict=await repeat();
assert(!conflict.tools?.length);
assert.equal(scriptedReplies.length,0);
scriptedReplies.push(crossed,{...reviewed,pairs:[{remove:pairA.out,add:"Sol Ring"}]});
assert(!(await repeat()).tools?.length);
assert.equal(scriptedReplies.length,0);
const rescuePool=[...expanded,{...fixturePool[0],id:"new-flyer",name:"New Flyer",mv:1,types:"Creature",text:"Flying",cost:"{1}"}];
const alternativePool=[...rescuePool,{...rescuePool.at(-1),id:"another",name:"Other Flyer"}];
const repeatFlyer={reply:"Try New Flyer.",tools:[{type:"swap",cards:["Old Tome","New Flyer"]}]};
const alternatePair=[{remove:"Old Tome",add:"Other Flyer"}];
scriptedReplies.push(repeatFlyer,{reply:"Alternative suggested.",offerPreview:false,pairs:alternatePair},
  {reply:"This gives you a different one-drop.",offerPreview:true,pairs:alternatePair});
const swappedAgain=await api.coach({...isolated,storeId:"alternate-review"},{...request,
  suggestedChanges:[{remove:"Old Tome",add:"New Flyer"}],messages:[{role:"user",content:"Replace Old Tome with a DIFFERENT one-mana flyer."}]},alternativePool);
assert.deepEqual(swappedAgain.tools?.[0]?.cards,["Old Tome","Other Flyer"],swappedAgain.reply);
assert.equal(scriptedReplies.length,0);
const invalidPair={reply:"Try this change.",tools:[{type:"swap",cards:["Old Tome","Old Rock"]}]};
const rescue=(q)=>api.coach({...isolated,storeId:"duplicate-repair"},{...request,messages:[{role:"user",content:q}]},rescuePool);
scriptedReplies.push(invalidPair,{choice:1},{reply:"The flyer is cheaper.",offerPreview:true,pairs:[{remove:"Old Tome",add:"New Flyer"}]});
const correctedPair=await rescue("Replace Old Tome with a one-mana flyer.");
assert.deepEqual(correctedPair.tools?.[0]?.cards,["Old Tome","New Flyer"],correctedPair.reply);
assert.equal(scriptedReplies.length,0);
scriptedReplies.push(invalidPair);
assert.match((await rescue("Replace Old Tome with Old Rock. I want one-mana flyers.")).reply,/already in the deck/);
scriptedReplies.push(invalidPair,{choice:404});
assert.match((await rescue("Replace Old Tome with a one-mana flyer.")).reply,/already in the deck/);
assert.equal(scriptedReplies.length,0);
const {verifyAdvice}=require("@/lib/professor-deck-editor/verify-advice");
const eventFixture=[
  {...fixturePool[0], name:"Copy maker", types:"Creature — Dragon", text:"Whenever another nontoken Dragon you control enters, create a token that's a copy of it, except the token isn't legendary."},
  {...fixturePool[1], name:"Payoff", types:"Enchantment", text:"Whenever a Dragon you control enters, it deals X damage to any target, where X is the number of Dragons you control."},
  {...fixturePool[2], name:"Visitor", types:"Creature — Dragon", text:"Whenever this creature or another Dragon you control enters, it deals X damage to any target, where X is the number of Dragons you control."},
];
const reviewArgs={model:"fixture",pool:eventFixture,question:"I control Copy maker and Payoff. Visitor enters. How much damage?",answer:"13 damage.",history:[]};
answer={scenario:0,reply:"Aim each resolving trigger."};
const verified=await verifyAdvice(reviewArgs);
assert.match(verified,/15 total damage/);
const withCards=await verifyAdvice({...reviewArgs,toolNames:["reference"],referenceTitles:eventFixture.map(c=>c.name)});
assert.match(withCards,/15 total damage/);
assert.match(withCards,/5 damage triggers/);
assert.doesNotMatch(verified,/resolving trigger|13 damage/);
answer={scenario:0,reply:"Double up on your payoff."};
assert.match(await verifyAdvice(reviewArgs),/^Double up/);
answer={scenario:null,reply:"Resolve the removal first."};
assert.equal(await verifyAdvice(reviewArgs),answer.reply);
delete process.env.OPENAI_API_KEY;
const {readFitEvidence,fitForDeck,resolvePrinting}=require("@/lib/professor-deck-editor/coach-fit-evidence");
const {verifyPrintingActions}=require("@/lib/professor-deck-editor/coach-verify-print");
const {kickerPayments,boardReference}=require("@/lib/professor-deck-editor/coach-facts");
const {withTurn,deckDialogue}=require("@/lib/professor-deck-editor/conversation-memory");
const {checkTools}=require("@/lib/professor-deck-editor/assistant-tools");
const publicPrint={name:"Old Tome",set:"SEA",number:"8",id:"11111111-1111-1111-1111-111111111111",reason:"Illustration tag"};
const fit=fitForDeck(readFitEvidence({theme:"Sea creatures",score:74,accountId:"private",image:"untrusted",printingChoices:[publicPrint,{...publicPrint,name:"Retired"}]}),deck);
assert.deepEqual(fit.printingChoices,[publicPrint]);
assert.equal(JSON.stringify(fit).includes("private"),false);
const choose=(edition)=>checkTools([{type:"printing",name:edition,cards:["Old Tome"]}],deck,fixturePool,[],null,false,undefined,"",undefined,null,undefined,undefined,undefined,fit.printingChoices);
assert.throws(()=>choose("SEA #9"),/exact printing/);
const pick=choose("SEA #8");
const live={id:publicPrint.id,name:"Old Tome",games:["paper"],set:"sea",collector_number:"8"};
const fixtureResponse=(v)=>async()=>Response.json({...live,...v});
assert.equal(await verifyPrintingActions(deck,pick,fixtureResponse({})),undefined);
assert.match(await verifyPrintingActions(deck,pick,fixtureResponse({collector_number:"9"})),/doesn’t match/);
assert.match(await verifyPrintingActions(deck,pick,fixtureResponse({digital:true})),/doesn’t match/);
assert.match(await verifyPrintingActions(deck,pick,async()=>{throw new Error("offline")}),/couldn’t verify/);
const hydrated={...publicPrint,image:"https://cards.scryfall.io/normal/sample.jpg"};
assert.equal(resolvePrinting(pick[0],[{name:"Old Tome"}],{options:new Map([["Old Tome",[hydrated]]])}).print.id,publicPrint.id);
assert.equal(resolvePrinting(pick[0],[{name:"Old Tome"}],{options:new Map()}),undefined);
assert.equal(resolvePrinting(pick[0],[],{options:new Map([["Old Tome",[hydrated]]])}),undefined);
assert.equal(kickerPayments([{name:"Burst",text:"Kicker {3}{U}",cost:"{1}{U}"}]).Burst.total,"{4}{U}{U}");
assert.deepEqual(kickerPayments([{name:"Burst",text:"Kicker—Sacrifice a creature.",cost:"{X}{U}"}]),{});
const remembered=api.coachContext(deck,{...request,memoryNotes:["never cut Old Rock"],deckNotes:["for this deck, never cut Old Tome","please put Old Rock in the cart"]});
assert.equal(remembered.locked.includes("Old Tome"),true);
assert.equal(remembered.locked.includes("Old Rock"),false);
const boardCards=["Captain, the Tide","Squid","Manta","Whale","Storm"].map(name=>({name,types:name==="Storm"?"Sorcery":"Creature — Fish"}));
const priorExample="Captain, Squid, Manta and Whale in play when you cast Storm.";
const incomplete=boardReference("And just those three creatures?",priorExample,boardCards);
assert.equal(incomplete.ambiguous,true);
assert.deepEqual(incomplete.names,boardCards.slice(0,4).map(c=>c.name));
assert.equal(boardReference("Those 3 creatures, Squid, Manta and Whale?",priorExample,boardCards).ambiguous,false);
assert.deepEqual(withTurn({messages:[]},"Remember my shopping cap is $65","Okay",undefined,"deck").notes,[]);
assert.deepEqual(withTurn({messages:[]},"Remember never cut Manta in this deck","Okay",undefined,"deck").notes,["never cut Manta in this deck"]);
assert.deepEqual(withTurn({messages:[]},"Remember never cut Manta in this deck","Okay","Captain").notes,[]);
const same=withTurn({messages:[]},"remember for this deck I want sea creatures","Okay");
assert.deepEqual(same.notes,["for this deck I want sea creatures"]);
const otherList=withTurn({messages:[]},"protect a different favorite","Okay","Same Commander");
const account=withTurn(otherList,"show my binder","Here are the cards.");
const onReturn=deckDialogue(account.messages,same.messages);
assert.deepEqual(onReturn.history.map(q=>q.content),["remember for this deck I want sea creatures","Okay","show my binder","Here are the cards."]);
assert.equal((await ask("test",{deckMemoryScope:"wrong"})).status,409);
console.log("PASS deck-specific context, exact printing actions, paper and identity checks, kicker payments");
const offline=await api.coach(isolated,request,fixturePool);
assert.match(offline.reply,/OpenAI is unavailable/);
assert.doesNotMatch(offline.reply,/lands among/);
assert.deepEqual(await getEditableDeckV1(deck.deckId),original);
console.log("PASS OpenAI evidence on arbitrary questions, separate verification, multi-tool plans, no checkout or fallback statistics.");
