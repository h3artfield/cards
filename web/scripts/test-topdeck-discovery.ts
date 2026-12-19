import assert from "node:assert/strict";
import {createTopDeckReader, LODGE_ORGANIZER, withTopDeckEvents} from "../src/lib/store-calendar/topdeck-discovery";
import type {StoreEventPublic} from "../src/lib/store-calendar/types";
import {upcomingEvents} from "../src/lib/professor-deck-editor/shop-events";
import {monthRangeIso} from "../src/lib/store-calendar/date-utils";
const store="the-game-lodge", zone="America/Chicago";
const t0=Date.parse("2026-12-17T18:00Z");
const friday={tid:"fnm-18",name:"FNM Commander",format:"EDH",game:"Magic: The Gathering",
  startDate:Date.parse("2026-12-19T00:00:00Z")/1000,endDate:null,registeredCount:4,capacity:32};
const later={...friday,tid:"jan-01",startDate:friday.startDate+14*86400};
const dayOff={...friday,tid:"closed",startDate:friday.startDate+7*86400};
const row={id:"local",storeId:store,title:"FNM Commander",startAt:"2026-12-19T01:00:00.000Z",
  endAt:"2026-12-19T05:00:00.000Z",category:"commander",published:true,signupCount:8,
  spotsRemaining:null,createdAt:"",updatedAt:""} satisfies StoreEventPublic;
const closed={...row,title:"Closed",id:"calee-65007",startAt:"2026-12-25T17:00:00.000Z"};
async function run(){
 let time=t0,calls=0;
 const get=createTopDeckReader(async(url,opts)=>{
   calls++;
   const query=new URL(String(url));
   assert.equal(query.origin,"https://topdeck.gg");
   assert.equal(query.searchParams.get("organizer"),LODGE_ORGANIZER);
   assert.equal(opts?.redirect,"error");
   assert.equal(new Headers(opts?.headers).get("Authorization"),"synthetic");
   const tournaments=calls===1?Array(50).fill(friday):[later,dayOff,{...friday,tid:"../evil"}];
   return Response.json({found:53,tournaments});
 },()=>time);
 assert.equal(await get("other","synthetic"),undefined);
 assert.equal((await get(store))?.status,"unconfigured");
 assert.equal(calls,0);
 const [feed,second]=await Promise.all([get(store,"synthetic"),get(store,"synthetic")]);
 assert.equal(feed,second);
 assert.equal(feed?.status,"current");
 assert.equal(calls,2);
 assert.equal(feed.tournaments.length,3);
 assert(!JSON.stringify(feed).includes("synthetic"));
 const original=[row,closed];
 const events=withTopDeckEvents(original,feed,zone,null,t0);
 assert.equal(events.length,3);
 const matches=upcomingEvents(events,zone,{type:"events",from:"topdeck",to:"upcoming",cards:[]},t0);
 assert.deepEqual(matches.map(e=>e.id),["local","topdeck-jan-01"]);
 assert.equal(matches[0].signupCount,8);
 assert.equal(matches[0].startAt,row.startAt);
 assert.equal(matches[0].endAt,row.endAt);
 assert.equal(matches[1].spotsRemaining,28);
 assert.equal(matches[0].topDeck?.url,"https://topdeck.gg/event/fnm-18");
 const month=monthRangeIso("2026-12",zone)!;
 const same={...row,title:"FNM: Organized Play Commander",signupUrl:"https://discord.gg/example"};
 const combined=withTopDeckEvents([same,closed],feed,zone,month,t0);
 assert.equal(combined.length,2);
 assert.equal(combined[0].startAt,"2026-12-19T01:00:00.000Z");
 const during=withTopDeckEvents([same,closed,{...row,id:"other",title:"Friday Night Magic/Prize Supported Commander",startAt:"2026-12-18T17:00:00.000Z"}],
   feed,zone,month,Date.parse("2026-12-19T00:30Z"));
 assert.equal(during.length,3);
 assert.equal(during.find(e=>e.id==="other")?.topDeck,undefined);
 assert.equal(during.find(e=>e.id==="local")?.topDeck?.url,matches[0].topDeck?.url);
 assert.equal(combined[0].signupUrl,same.signupUrl);
 assert.equal(combined[0].topDeck?.url,matches[0].topDeck?.url);
 assert.equal(combined[0].topDeck?.externalOnly,false);
 assert.equal(combined[0].signupCount,8);
 assert.equal(withTopDeckEvents([{...row,signupUrl:matches[0].signupUrl},closed],feed,zone,month,t0).length,2);
 assert.equal(withTopDeckEvents(original,feed,zone,month,friday.startDate*1000).length,2);
 assert.ok(withTopDeckEvents([],feed,zone,null,friday.startDate*1000).some(e=>e.topDeck?.url==="https://topdeck.gg/event/fnm-18"));
 assert.equal(withTopDeckEvents([],feed,zone,null,friday.startDate*1000+13*3600_000).some(e=>e.topDeck?.url==="https://topdeck.gg/event/fnm-18"),false);
 assert.equal(withTopDeckEvents(original,undefined,zone),original);
 assert.equal((await get(store,"synthetic")),feed);
 assert.equal(calls,2);
 time+=301000;
 await get(store,"synthetic");
 assert.equal(calls,4);
 let failed=0;
 const down=createTopDeckReader(async()=>{failed++;return new Response("",{status:429,headers:{"Retry-After":"360"}})},()=>time);
 assert.equal((await down(store,"synthetic"))?.status,"unavailable");
 time+=120000;
 assert.equal(withTopDeckEvents(original,await down(store,"synthetic"),zone),original);
 assert.equal(failed,1);
 console.log("PASS TopDeck organizer scope, pagination, caching, holiday, month, store times, deduplication, 429 and local signup preservation");
}
void run();
