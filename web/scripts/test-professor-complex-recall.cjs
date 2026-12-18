// Local route replay of the two bookmark and order-budget conversations.
// Run node scripts/test-professor-complex-recall.cjs v2 with isolated local snapshots.
require("../scripts/refresh-professor-preview-pools.cjs");
const fs = require("fs"),
  assert = require("node:assert/strict");
const root = ".cache/coach-eval/",
  dir = root + "dialogs/";
const read = (p) => JSON.parse(fs.readFileSync(p));
const { resultPicks, uniqueSeeds, exactCart } = require("@/lib/professor-deck-editor/result-memory");
const art = require("@/lib/professor-deck-editor/artwork");
const shelf = Object.values(read(root + "checked-shop.json").inventory).flatMap((i) => i.shelfCopies ?? [i]);
const tags = ["dog", "rabbit", "cat"];
const index = Object.fromEntries(tags.map((k) => [k, read(root + "art-test-" + k + ".json")]));
const memory = (tag) => {
  const rows = art.artworkMatches(tag, index[tag], shelf, null).shop;
  return { tag, source: "shop", shown: Math.min(8, rows.length), rows };
};
function inject(spec, exports) {
  const id = require.resolve(spec);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}
const editor = "@/app/api/store/[slug]/professor/deck-editor/";
let testUser = "test";
inject(editor + "authorize", {
  authorizeDeckEditorV1: async () => ({ storeId: "shop", customerId: testUser }),
});
inject("@/lib/professor-deck-editor/bulletins-server", { professorBulletins: async () => ({ rows: [] }) });
art.artworkIndex = async (tag) => index[tag];
const { getEditableDeckV1 } = require("@/lib/professor-deck-editor/store-v1");
(async () => {
  const catalog = await require("../scripts/lib/load-deck-resolution-catalog").loadDeckResolutionCatalog();
  const {
    goldenOracleCardIsSoleCommanderPoolCandidate,
  } = require("@/lib/deck-builder/commander-pool-eligibility");
  const paperEligibleSoleCommanderNames = new Set(
    [...catalog.byOracleId.values()]
      .filter(goldenOracleCardIsSoleCommanderPoolCandidate)
      .map((c) => c.canonicalName),
  );
  inject("@/lib/deck-synthesis/professor-brew-catalog-runtime-v1", {
    getDeckResolutionCatalogRuntime: async () => catalog,
  });
  inject("@/lib/deck-synthesis/professor-commander-search-catalog-v1", {
    getCommanderSearchCatalogRuntime: async () => ({ paperEligibleSoleCommanderNames }),
    isPaperEligibleCommanderNameFast: (cc, name) => cc.paperEligibleSoleCommanderNames.has(name),
  });
  const { POST } = require(editor + "around/route");
  async function call(b, status = 200) {
    const r = await POST(new Request("http://offline.invalid", { method: "POST", body: JSON.stringify(b) }), {
      params: Promise.resolve({ slug: "test" }),
    });
    const payload = await r.json();
    if (r.status !== status)
      throw Error("Expected " + status + ", got " + r.status + " " + payload.error?.slice(0, 200));
    return payload;
  }

  const { randomUUID } = require("node:crypto");
  const version=process.argv[2]??"v2";
  assert.match(version,/^v\d+$/);
  const load=id=>read(root+"complex-recall/"+version+"-"+id+".json");
  const [a,b]=[load(1),load(2)];
  assert.equal(a.length,6);
  assert.equal(b.length,7);
  for(const record of [...a,...b])assert.equal(record.out.mode,"model");
  const dog=memory("dog"),rabbit=memory("rabbit");
  const selected=dog.rows[1];
  assert.equal(a[1].saved.rows[0].id,selected.id);
  assert(a[3].out.reply.includes(selected.name));
  assert(a[3].out.reply.includes(rabbit.rows[1].name));
  const action=a[4].out.tools[0];
  assert.equal(action.from,"saved");
  assert.equal(action.type,"resultCart");
  const chosen=resultPicks(a[4].saved,action);
  const quote=exactCart(chosen,[...dog.rows].reverse(),[],action);
  assert.equal(quote.items[0].inventoryItemId,selected.inventoryItemId);
  assert.throws(()=>exactCart(chosen,rabbit.rows,[],action));
  assert.throws(()=>exactCart(chosen,dog.rows.filter(r=>r!==selected),[],action));
  assert.equal(a[4].memory.tag,"rabbit");
  const draft=a[5].out.tools[0];
  assert.equal(draft.type,"resultBuild");
  const cards=resultPicks(a[5].memory,draft);
  assert.deepEqual(cards.map(c=>c.id),[rabbit.rows[0].id,rabbit.rows[3].id]);
  const body={tag:"rabbit",picks:cards.map(({name,id})=>({name,id})),target:3};
  const name=(await call(body)).choices[0].name;
  const preview=await call({...body,name});
  const approval={...body,name,save:preview.hash,requestId:randomUUID()};
  const {deckId}=await call(approval);
  const deck=await getEditableDeckV1(deckId);
  assert.equal(deck.cards.reduce((sum,c)=>sum+c.copies,1),100);
  for(const pick of cards)assert([deck.commander,...deck.cards].some(c=>c.name===pick.name&&c.printing?.scryfallId===pick.id));
  assert.deepEqual(deck.baselineCards,deck.cards);
  assert.equal((await call(approval)).deckId,deckId);
  console.log("PASS saved dog listing, new rabbit list, 100-card save & duplicate retry");
  assert(b[2].out.tools.some(t=>t.type==="credit"));
  const offers=[...dog.rows].reverse();
  for(const [turn,limit,positions] of [[3,6,["2"]],[4,9,["2"]],[6,6,["1","2"]]]){
    const t=b[turn].out.tools[0];
    assert.equal(t.type,turn===4?"resultHold":"resultCart");
    assert.equal(t.maxSubtotal,limit);
    assert.deepEqual(t.cards,positions);
    const basket=()=>exactCart(resultPicks(b[turn].memory,t),offers,[],t);
    if(turn===4)assert.equal(basket().total,8.33);
    else assert.throws(basket,/limit/);
  }
  assert.equal(b[5].out.tools.length,0);
  assert.match(b[5].out.reply,/\$6\b/);
  console.log("PASS $6 blocked / $9 one-time pickup allowed / $6 restored and blocked");
})().catch(e=>{console.error(e);process.exitCode=1});
