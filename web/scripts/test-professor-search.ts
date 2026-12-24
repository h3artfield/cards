import assert from "node:assert/strict";
import {searchSpec,searchParams} from "../src/lib/professor-deck-editor/scryfall-syntax";
import {searchCards,directSearch} from "../src/lib/professor-deck-editor/scryfall-research";
import {resultContext,readResultContext} from "../src/lib/professor-deck-editor/result-memory";

const spec=searchSpec('@deck (t:vehicle or t:spacecraft) is:commander -t:creature order:released direction:desc',"catalog","cards",["U","R"]);
assert.ok(spec);
assert.equal(searchParams(spec).get("q"),"((f:commander id<=UR) (t:vehicle or t:spacecraft) is:commander -t:creature) game:paper order:released direction:desc");
assert.equal(searchSpec("@deck t:dragon","deck","cards"),undefined);
assert.equal(searchSpec("t:crab someone@gmail.com","shop","prints"),undefined);
assert.equal(searchSpec("Please send the order to me t:creature","shop","prints"),undefined);
assert.equal(searchSpec("game:arena t:dragon","shop","cards")?.scope,"catalog");
assert.equal(searchSpec("t:permanent -t:creature","catalog","cards")?.query,"is:permanent -t:creature");
assert.ok(searchSpec("@sea mv<=3 usd<5","catalog","cards")?.query.includes("t:Trilobite"));
assert.equal(searchSpec("art:wolf art:moon","binder","art")?.unique,"prints");
assert.equal(directSearch('/scryfall !"Scapeshift" art:sea-creature'),'!"Scapeshift" art:sea-creature');
const re=String.raw`o:/^\{T\}:/ o:"order:power" a:"A & B" unique:art`;
const regex=searchSpec(re,"catalog","cards")!;
assert.equal(searchParams(regex).get("q"),"("+re.replace(" unique:art","")+") game:paper");
assert.equal(regex.unique,"art");
assert.equal(readResultContext(resultContext({source:"catalog",tag:"scryfall",rows:[{name:"Test",id:"test"}],shown:1,searchQuery:regex.query}))?.searchQuery,re);
async function run(){
  const c={name:"Sample",set:"abc",id:"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",collector_number:"1",games:["paper"]};
  const local={...spec,scope:"binder" as const,unique:"prints" as const};
  const arena=searchSpec("game:arena t:dragon","catalog","cards")!;
  const restricted=await searchCards(arena,async url=>{
    assert.match(new URL(url).searchParams.get("q")!,/game:paper/);
    return Response.json({data:[{...c,digital:true},{...c,games:["arena"]}],total_cards:2});
  });
  assert.equal(restricted.prints.length,0);
  let calls=0;
  const partial=await searchCards(local,async(url)=>{
    assert.equal(new URL(url).host,"api.scryfall.com");
    if(calls++)throw Error();
    return Response.json({data:[c,c,{...c,id:"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",digital:true}],has_more:true,total_cards:4,next_page:"https://example.invalid"});
  });
  assert.equal(partial.prints.length,1);
  assert.equal(partial.partial,true);
  assert.equal(calls,2);
  const none=await searchCards(spec,async()=>Response.json({code:"not_found"},{status:404}));
  assert.equal(none.partial,false);
  const ignored=await searchCards(spec,async()=>Response.json({data:[c],total_cards:1,warnings:["Unknown filter"]}));
  assert.equal(ignored.warnings.length,1);
  const limited=await searchCards(spec,async()=>new Response(null,{status:429}));
  assert.equal(limited.error,"limited");
  console.log("Scryfall query grammar, public-only requests, result memory and failure handling passed");
}
void run();
