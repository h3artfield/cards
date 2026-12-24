// Offline · node scripts/test-store-readiness.cjs --run professor-artwork.ts
import assert from "node:assert/strict";
import { artworkIndex, artworkMatches, artTag } from "../src/lib/professor-deck-editor/artwork";
import { checkTools, singleAccountSearch } from "../src/lib/professor-deck-editor/assistant-tools";
import {confirmResultLimit,readFocus,exactCart,rememberProposal,resultOffers,resultContext,readResultContext,resultPicks,uniqueSeeds,type ResultMemory} from "../src/lib/professor-deck-editor/result-memory";
import type { CollectionCard } from "../src/lib/types";

async function test(){
  const tools=singleAccountSearch(checkTools([
    {type:"artwork",name:"Sea Serpent",from:"binder",cards:[]},
    {type:"search",name:"Serpent"}
  ],null,[],[],null,false));
  assert.equal(tools.length,1);
  assert.equal(tools[0].name,"sea-serpent");
  assert.equal(tools[0].from,"binder");
  const source=(q:string)=>checkTools([{type:"artwork",name:"fox"}],null,[],[],null,false,undefined,q)[0].from;
  assert.equal(source("Show the shop cards with foxes in the art"),"shop");
  assert.equal(source("What about my binder?"),"binder");
  assert.equal(source("Find foxes in this deck"),"deck");
  assert.equal(source("Find foxes"),undefined);
  for(const term of ["dog&unique=cards","x OR type:Dragon","https://example.com","../","a".repeat(49)]){
    assert.equal(artTag(term),undefined);
    assert.throws(()=>checkTools([{type:"artwork",name:term}],null,[],[],null,false));
  }
  const id="00000000-0000-0000-0000-000000000001";
  const different=id.slice(0,-1)+"2";
  const card={id,games:["paper"],name:"Evening at the Market",flavor_name:"Another Evening",set:"tst",set_name:"Test Set",collector_number:"27",type_line:"Sorcery",illustration_id:"picture"};
  let calls=0;
  const original=global.fetch;
  try{
    global.fetch=async url=>{
      const u=new URL(String(url));
      assert.equal(u.origin,"https://api.scryfall.com");
      assert.equal(u.searchParams.get("unique"),"prints");
      calls++;
      if(u.searchParams.get("q")==="art:empty game:paper")return Response.json({code:"not_found"},{status:404});
      if(u.searchParams.get("q")==="art:pause game:paper"&&u.searchParams.get("page")==="2")return Response.json({}, {status:429});
      const first=u.searchParams.get("page")==="1";
      return Response.json({data:[first?card:{...card,id:different,collector_number:"28"}],has_more:first,total_cards:2});
    };
    const [index,cached]=await Promise.all([artworkIndex("dog"),artworkIndex("DOG")]);
    assert.equal(index,cached);
    assert.equal(calls,2);
    assert.equal(index.prints.length,2);
    assert.equal(index.partial,false);
    assert.equal((await artworkIndex("pause")).partial,true);
    assert.equal((await artworkIndex("empty")).prints.length,0);
    const owned={displayName:card.name,quantity:2,status:"owned",scryfallId:id} as CollectionCard;
    const offer={onlineQty:0,inventoryItemId:"a",cartEligible:true,scryfallId:id,quantity:1,listPrice:2};
    const result=artworkMatches("dog",index,[
      offer,{...offer,scryfallId:"different"},{...offer,quantity:0},{...offer,cartEligible:false},{...offer,listPrice:3},
      {...offer,inventoryItemId:"b",scryfallId:undefined,setName:"Test Set",collectorNumber:"28"}
    ],[owned,{...owned,scryfallId:"different"},{...owned,needsReview:true},{...owned,status:"sold_to_store"}],
      [{name:card.name},{name:card.name,printing:{scryfallId:id}}],2);
    assert.equal(result.shop?.length,2);
    assert.equal(result.shop?.[0].printedTitle,"Another Evening");
    const memory:ResultMemory={source:"shop",shown:2,tag:"dog",rows:result.shop!};
    const context=readResultContext(resultContext(memory));
    assert.equal(context?.shown,2);
    assert(!JSON.stringify(context).includes("inventoryItemId"));
    assert(!JSON.stringify(context).includes("price"));
    const select=(cards:string[])=>checkTools([{type:"resultCart",cards}],null,[],[],null,false,context)[0];
    for(const invalid of [["3"],["-1"],["2","2"],["all"],[],["0"]])assert.throws(()=>select(invalid));
    assert.throws(()=>checkTools([{type:"resultCart",cards:["1"]}],null,[],[],null,false));
    const second=select(["2"]);
    // Planner memory must preserve the requested budget and copy count, even when
    // a later tool changes fulfillment and omits both. Keep listing data private.
    const request=rememberProposal(memory,{...second,quantity:3,maxSubtotal:7.99});
    const recent=readResultContext(resultContext(request));
    assert.equal(recent?.last?.quantity,3);
    assert.equal(recent?.last?.limit,7.99);
    assert.equal(JSON.stringify(recent).includes("inventoryItemId"),false);
    const change=(prompt:string,cap?:number)=>checkTools([{type:"resultHold",cards:["2"]}],null,[],[],cap??null,false,recent,prompt)[0];
    assert.equal(change("Switch to pickup").quantity,3);
    assert.equal(change("Same limit, please").maxSubtotal,7.99);
    assert.equal(change("Raise that to $9").maxSubtotal,9);
    assert.equal(change("Make the total limit $12").maxSubtotal,12);
    assert.equal(change("Keep the total under $12").maxSubtotal,11.99);
    assert.equal(change("Use a budget of $12",900).maxSubtotal,9);
    const bookmark=readResultContext(resultContext({...request,remembered:[2]}));
    assert.deepEqual(bookmark?.remembered,[2]);
    assert.deepEqual(readFocus(["2",2,1],2),[2,1]);
    for(const invalid of [[0],[3],[-1],[1.5],["1a"],["all"],[true],[1,99]])assert.equal(readFocus(invalid,2),undefined);
    for(const positions of [["0"],["3"],["2","2"],["all"]]){
      assert.equal(readResultContext({...bookmark,last:{type:"resultCart",positions}})?.last,undefined);
    }
    const numbered=checkTools([{type:"resultCart",positions:[2,"#1"]}],null,[],[],null,false,bookmark)[0];
    assert.deepEqual(numbered.cards,["2","1"]);
    assert.throws(()=>checkTools([{type:"resultCart",positions:[2,"#2"]}],null,[],[],null,false,bookmark));
    const strict=change("Keep the total under $12");
    assert.match(confirmResultLimit("Maximum $12.",[strict],bookmark),/Maximum subtotal \$11\.99/);
    assert.match(confirmResultLimit("Under $9.",[change("Raise that to $9")],bookmark),/Maximum subtotal \$9\.00/);
    assert.equal(confirmResultLimit("Explain $9.",[],bookmark),"Explain $9.");
    // Mixed quantities stay bound to their positions through a re-order,
    // a reduced proposal and a switch to pickup. The budget covers the group.
    const mixed=checkTools([
      {type:"credit",cards:[]},
      {type:"resultCart",cards:["2"],quantity:3,maxSubtotal:10},
      {type:"resultCart",cards:["1"],quantity:1,maxSubtotal:8},
    ],null,[],[],null,false,context);
    assert.deepEqual(mixed.map(m=>m.type),["credit","resultCart"]);
    assert.deepEqual(mixed[1].resultQuantities,[3,1]);
    assert.equal(mixed[1].maxSubtotal,8);
    const prepared=rememberProposal(memory,mixed[1]);
    const mixedContext=readResultContext(resultContext(prepared));
    assert.deepEqual(mixedContext?.last?.quantities,[3,1]);
    const reverse=checkTools([{type:"resultHold",cards:["1","2"]}],null,[],[],null,false,mixedContext)[0];
    assert.deepEqual(reverse.resultQuantities,[1,3]);
    assert.equal(reverse.maxSubtotal,8);
    const only=checkTools([{type:"resultHold",cards:["2"]}],null,[],[],null,false,mixedContext)[0];
    assert.equal(only.quantity,3);
    assert.equal(only.maxSubtotal,8);
    assert.match(confirmResultLimit("$8",[reverse],mixedContext),/1 × #1, 3 × #2/);
    const chosen=resultPicks(memory,mixed[1]);
    const supplied=memory.rows.map(c=>({...c,available:4}));
    const accepted=exactCart(chosen,supplied,[],mixed[1]);
    assert.equal(accepted.total,8);
    assert.deepEqual(accepted.items.map(i=>[i.inventoryItemId,i.quantity]),[["b",3],["a",1]]);
    assert.throws(()=>exactCart(chosen,supplied,[],{...mixed[1],maxSubtotal:7.99}),/limit/);
    for(const bad of [[0,1],[-1,1],[1.5,1],[1,100],[1],[1,2,3]]){
      assert.throws(()=>exactCart(chosen,supplied,[],{...mixed[1],resultQuantities:bad}));
      assert.equal(readResultContext({...mixedContext,last:{...mixedContext?.last,quantities:bad}})?.last,undefined);
    }
    const carts=[{type:"resultCart",cards:["1"]}];
    assert.throws(()=>checkTools([...carts,...carts],null,[],[],null,false,context));
    assert.throws(()=>checkTools([...carts,{type:"resultHold",cards:["2"]}],null,[],[],null,false,context));
    const across=[...carts,{type:"resultCart",cards:["2"],from:"saved"}];
    // Joining saved and visible rows is safe only if the printing still appears
    // exactly once. The client checks the private offer ID before re-pricing.
    assert.deepEqual(checkTools(across,null,[],[],null,false,context,"",context)[0].savedSlots,[null,2]);
    assert.throws(()=>checkTools(across,null,[],[],null,false,context,"",{...context!,editions:["","not the same printing"]}));
    const saved=checkTools([{type:"resultCart",cards:["1","2"],from:"saved",quantities:[3,1]}],null,[],[],null,false,undefined,"",context)[0];
    assert.deepEqual(saved.resultQuantities,[3,1]);
    assert.equal(saved.from,"saved");
    const picks=resultPicks(memory,second);
    assert.equal(picks[0].id,different);
    const quote=exactCart(picks,[...memory.rows].reverse(),[],second);
    assert.equal(quote.items[0].inventoryItemId,"b");
    assert.equal(quote.items[0].collectorNumber,"28");
    assert.throws(()=>exactCart(picks,memory.rows.slice(0,1),[],second));
    assert.throws(()=>exactCart(picks,[{...picks[0],price:3}],[],second));
    assert.throws(()=>exactCart(picks,memory.rows,quote.items,second));
    assert.throws(()=>exactCart(picks,memory.rows,[],{...second,maxSubtotal:1.99}));
    assert.throws(()=>exactCart(picks,memory.rows,[],{...second,quantity:2}));
    assert.throws(()=>exactCart(picks,[{...picks[0],id}],[],second));
    // Legacy collection rows often have an edition and collector number but
    // no Scryfall ID. Match only when the full printing can be identified.
    const legacy={name:card.name,id:"",setName:" TEST SET ",number:"28",finish:"nonfoil"};
    const edition={...offer,scryfallId:undefined,setName:"Test Set",collectorNumber:"28",quantity:3,inventoryItemId:"base"};
    const quotes=resultOffers({[card.name]:{...edition,shelfCopies:[
      edition,{...edition,inventoryItemId:"gloss",finish:"FOIL",condition:"Near Mint Foil"},
      {...edition,inventoryItemId:"metal",finish:"Foil Etched"},{...edition,inventoryItemId:"second",collectorNumber:"27"},
      {...edition,inventoryItemId:"unavailable",cartEligible:false}
    ]}});
    assert.equal(quotes.length,4);
    const byFinish=(finish:string)=>exactCart([{...legacy,finish}],quotes,[],second).items[0].inventoryItemId;
    assert.equal(byFinish("nonfoil"),"base");
    assert.equal(byFinish("foil"),"gloss");
    assert.equal(byFinish("etched"),"metal");
    assert.throws(()=>exactCart([{...legacy,finish:undefined}],quotes,[],second),/multiple listings/);
    assert.throws(()=>exactCart([{...legacy,setName:"Another Set"}],quotes,[],second));
    assert.throws(()=>exactCart([{...legacy,number:undefined}],quotes,[],second));
    assert.throws(()=>exactCart([{...legacy,name:"Different"}],quotes,[],second));
    assert.throws(()=>exactCart([quotes[0]],[{...quotes[0],number:"99"}],[],second));
    assert.throws(()=>exactCart([quotes[0]],[{...quotes[0],name:"Other Card"}],[],second));
    assert.throws(()=>exactCart([quotes[0]],[{...quotes[0],onlineQty:-1}],[],second));
    assert.throws(()=>exactCart([quotes[0]],[{...quotes[0],available:1.5}],[],second));
    assert.throws(()=>exactCart([quotes[0]],quotes,[],{...second,maxSubtotal:NaN}));
    const first=exactCart([legacy],quotes,[],second).items[0];
    assert.throws(()=>exactCart([legacy],quotes,[{...first,collectorNumber:"17"}],second));
    assert.throws(()=>exactCart([legacy],quotes,[{...first,unitPrice:1}],second));
    assert.throws(()=>exactCart([legacy],quotes,[first],{...second,quantity:3}));
    const all=resultPicks({...memory,shown:1},{type:"resultBuild",cards:["all"]});
    assert.equal(all.length,2);
    assert.equal(uniqueSeeds(all).length,1);
    assert.equal(resultPicks({...memory,shown:1},{type:"resultBuild",cards:["shown"]}).length,1);
    assert.equal(result.binder?.length,1);
    assert.equal(result.binder?.[0].owned,2);
    assert.equal(result.catalog.length,1);
    assert.deepEqual(result.deck?.map(h=>h.deck),["alternative","selected"]);
    assert.equal(artworkMatches("dog",index,null,null).shop,null);
    console.log("PASS public artwork tags, exact editions, scope, availability, price, pagination, cache isolation and partial results");
  }finally{global.fetch=original}
}
void test();
