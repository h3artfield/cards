import assert from "node:assert/strict";
import {checkTools} from "../src/lib/professor-deck-editor/assistant-tools";
import {eventReceipt,eventQuery,upcomingEvents} from "../src/lib/professor-deck-editor/shop-events";
import {shelfNeeds} from "../src/lib/professor-deck-editor/shelf-cart";
import type {CollectionCard} from "../src/lib/types";
import type {StoreEventPublic} from "../src/lib/store-calendar/types";

const command=(params:object)=>checkTools([{cards:[],...params}],null,[],[],null,false)[0];
const now=Date.parse("2026-12-19T03:00:00Z"); // 9 pm Friday in Tennessee
const event=(id:string,startAt:string,extra:object={})=>({
  id,startAt,storeId:"the-game-lodge",published:true,category:"commander",title:"Magic",...extra
} as StoreEventPublic);
const rows=[
  event("sun","2026-12-21T01:00:00Z",{title:"Commander bracket 3"}),
  event("friday","2026-12-19T04:00:00Z",{signupUrl:"https://discord.gg/abc"}),
  event("calee-65007","2026-12-19T23:00:00Z"),
  event("fake","2026-12-19T23:00:00Z",{category:"other",signupUrl:"https://topdeck.gg.invalid/event/abc"}),
  event("sat","2026-12-19T22:00:00Z",{signupUrl:"https://topdeck.gg/event/league-3",requiredBracket:4}),
  event("old","2026-12-19T01:00:00Z"),event("draft","2026-12-19T16:00:00Z",{published:false})
];
const dates=(args:object)=>upcomingEvents(rows,"America/Chicago",command({type:"events",...args}),now).map(e=>e.id);
const narrow={type:"events",cards:[],from:"topdeck",to:"weekend",quantity:3};
assert.equal(checkTools([narrow],null,[],[],null,false,undefined,"What Commander nights does our store have this weekend?")[0].from,"commander");
assert.equal(checkTools([narrow],null,[],[],null,false,undefined,"What TopDeck events do we have?")[0].from,"topdeck");
assert.deepEqual(dates({to:"weekend"}),["sat","sun"]);
assert.deepEqual(dates({to:"weekend",quantity:3}),["sun"]);
assert.deepEqual(dates({from:"topdeck"}),["sat"]);
assert.deepEqual(dates({to:"tomorrow"}),["sat"]);
assert.deepEqual(dates({to:"sunday"}),["sun"]);
assert.deepEqual(dates({to:"today"}),["friday"]);
assert.throws(()=>dates({to:"random"}));
assert.throws(()=>dates({quantity:7}));
assert.throws(()=>command({type:"events",cards:["Sol Ring"]}));
// Real planning errors reproduced with synthetic events and a frozen shop clock.
const provider=eventQuery({from:"commander",to:"weekday",quantity:3,name:"Game Lodge"},
  "I can only get a ride this Saturday. Any bracket 3 Commander events at the Game Lodge on TopDeck.gg that day?");
assert.deepEqual(provider,{type:"events",cards:[],from:"topdeck",to:"saturday",quantity:3});
const past=(tool:ReturnType<typeof eventQuery>)=>[{role:"assistant",content:eventReceipt(tool)}];
const expanded=eventQuery({from:"topdeck",to:"upcoming",quantity:3},
  "Keep that day but drop the bracket filter.",past(provider));
assert.deepEqual(expanded,{type:"events",cards:[],from:"topdeck",to:"saturday"});
const following=eventQuery({from:"topdeck",to:"weekend",quantity:4},
  "We are coming next weekend, not this one. TopDeck.gg B4 please.");
assert.equal(following.to,"next weekend");
const ordinal=checkTools([{type:"events",cards:["2"],from:"commander",to:"weekend"}],
  null,[],[],null,false,undefined,"Can you show just the second one? Is it full?",undefined,null,[],past(following))[0];
assert.deepEqual(ordinal,{...following,name:"2"});
assert.match(eventReceipt(ordinal),/Event #2/);
assert.match(eventReceipt(ordinal,{total:100,bracket:3}),/verified bracket 3 differs from your bracket 4/);
assert.match(eventReceipt(ordinal,{total:100}),/100 cards including the command zone. Check the bracket/);
assert.match(eventReceipt(ordinal,{total:90}),/Commander requires 100/);
assert.match(eventReceipt(ordinal),/haven’t signed you up or submitted/);
assert.equal(eventQuery({from:"topdeck",to:"weekday",quantity:4},"Find Commander on TopDeck this Friday").quantity,undefined);
assert.equal(eventQuery({from:"topdeck",to:"friday",quantity:4},"TopDeck Friday for bracket three").quantity,3);
assert.equal(checkTools([{type:"shelfCart",cards:[]}],null,[],[],null,false,undefined,
  "Sleeving my decks for different people. Make a single cart for everything missing.")[0].from,"separate");
assert.equal(checkTools([{type:"events",cards:[],from:"topdeck"},{type:"view",cards:[],page:"TopDeck"}],
  null,[],[],null,false,undefined,"First TopDeck event please.").length,1);
const fnm=eventQuery({from:"topdeck",to:"friday",name:"1"});
const interrupted=[...past(fnm),{role:"user",content:"Prepare my cart"},{role:"assistant",content:"Review your cart."},
  {role:"user",content:"Same budget."},{role:"assistant",content:"Cart preview."}];
const resume="Return to the first FNM you found. Am I eligible? Check my list but do not register.";
assert.deepEqual(eventQuery({from:"commander",to:"upcoming"},resume,interrupted),fnm);
assert.deepEqual(checkTools([],null,[],[],null,false,undefined,resume,undefined,null,[],interrupted),[fnm]);
assert.deepEqual(checkTools([],null,[],[],null,false,undefined,"Show the first one",undefined,null,[],interrupted),[]);
assert.deepEqual(checkTools([],null,[],[],null,false,undefined,resume,undefined,null,[],
  [...interrupted,{role:"user",content:"Forget the event."}]),[]);
// A real player came back to a recurring series after a card search and strategy.
const fridays=eventQuery({from:"topdeck",to:"weekday"},
  "Find TopDeck.gg Commander events on Fridays, bracket three.");
assert.equal(eventQuery({from:"topdeck",to:"friday",name:"3"},"TopDeck on Friday, bracket 3").name,undefined);
assert.deepEqual(eventQuery({from:"commander",to:"upcoming",name:"1"},"Back to all those events",past({...fridays,name:"1"})),fridays);
const mixed=[...past(fridays),{role:"user",content:"Show some frog printings."},
  {role:"assistant",content:"Frog cards in the shop."},{role:"user",content:"Can I tutor Scrap Trawler?"},
  {role:"assistant",content:"Use a two-mana artifact."}];
const firstFriday="Back to that first Friday event you found. Is this deck eligible? Just check, no signup.";
assert.deepEqual(eventQuery({from:"topdeck",to:"friday"},firstFriday,mixed),{...fridays,name:"1"});
assert.deepEqual(checkTools([],null,[],[],null,false,undefined,firstFriday,undefined,null,[],mixed),[{...fridays,name:"1"}]);
assert.deepEqual(eventQuery({from:"commander",to:"friday"},"Return to the third Friday tournament you listed",mixed),
  {...fridays,name:"3"});
assert.equal(eventQuery({from:"topdeck",to:"fridays"},"Only this Friday please",past(fridays)).to,"friday");
assert.deepEqual(checkTools([],null,[],[],null,false,undefined,"Show the first Friday card",undefined,null,[],mixed),[]);
const corrected=eventQuery({from:"topdeck",to:"weekend",name:"2"},
  "Oops, I meant the third one.",past(ordinal));
assert.deepEqual(corrected,{...following,name:"3"});
const withReference=(text:string)=>checkTools([],null,[],[],null,false,undefined,text,undefined,null,[],past(following));
assert.deepEqual(withReference("Can you sign me up for the first one?"),[{...following,name:"1"}]);
assert.deepEqual(withReference("Is the second event full yet?"),[{...following,name:"2"}]);
assert.deepEqual(withReference("Show the second one in my cart."),[]);
assert.deepEqual(withReference("How can my deck cast two spells on turn two?"),[]);
assert.equal(eventQuery({from:"topdeck",to:"weekend"},"Goodbye, TopDeck. Show me all Commander nights this weekend.",past(ordinal)).from,"commander");
assert.throws(()=>dates({to:"2026-02-30"}));
assert.throws(()=>dates({to:"2026-13-01"}));
const others=[...rows,event("next","2026-12-26T22:00:00Z",{
  signupUrl:"https://discord.gg/example",topDeck:{url:"https://topdeck.gg/event/next-4"},requiredBracket:4
})];
const feedOnly=event("td-commander","2026-12-24T01:00:00Z",
  {title:"Holiday league",category:"magic",topDeck:{commander:true,url:"https://topdeck.gg/event/holiday"}});
assert.deepEqual(upcomingEvents([feedOnly],"America/Chicago",eventQuery({from:"commander"}),now),[feedOnly]);
const matches=(to:string)=>upcomingEvents(others,"America/Chicago",{...following,to},now).map(e=>e.id);
assert.deepEqual(matches("saturday"),["sat"]);
assert.deepEqual(matches("saturdays"),["sat","next"]);
assert.deepEqual(matches("next weekend"),["next"]);
assert.deepEqual(matches("weekend"),["sat"]);
// Midnight after the spring time change arrives only 23 hours later.
assert.deepEqual(upcomingEvents([event("dst","2027-03-15T05:30:00Z")],"America/Chicago",
  eventQuery({to:"tomorrow"}),Date.parse("2027-03-14T06:30:00Z")).map(e=>e.id),["dst"]);
const row=(name:string,copies=1,id:string|null=name)=>({name,copies,oracleId:id,cardKey:name});
const binder=[{displayName:"Plains",status:"owned",quantity:2,scryfallId:"other-print"},
  {displayName:"Plains",status:"owned",quantity:1,needsReview:true},
  {displayName:"Sol Ring",status:"traded",quantity:1}] as CollectionCard[];
const rosters=[[row("Plains",3),row("Sol Ring")],[row("Plains",1,null),row("Plains",3),row("Sol Ring",1,null)]];
const needs=(separate:boolean)=>Object.fromEntries(shelfNeeds(rosters,binder,separate).map(c=>[c.name,c.copies]));
assert.deepEqual(needs(false),{Plains:2,"Sol Ring":1});
assert.deepEqual(needs(true),{Plains:5,"Sol Ring":2});
rosters.reverse();
assert.deepEqual(needs(false),{Plains:2,"Sol Ring":1});
assert.throws(()=>shelfNeeds([[row("Plains",0)]],binder,false));
assert.throws(()=>command({type:"shelfCart",scope:"selection"}));
assert.equal(command({type:"shelfCart",maxSubtotal:34.26}).maxSubtotal,34.26);
console.log("PASS shop calendar, store-local dates, bracket filters, cart plan and shared ownership");
