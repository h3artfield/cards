// Run locally from web. With --recorded, replay decisions captured from OpenAI.
import fs from "node:fs";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {chromium} from "playwright";
const {bundle,css,memoryEndpoint}=createRequire(import.meta.url)("./test-professor-account-ui.cjs");
const chrome="C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser=await chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});
const captured=process.argv.includes("--recorded");
try{
 for(const provider of [false,true]){
  const turn=captured?JSON.parse(fs.readFileSync(".cache/coach-eval/open-"+(provider?"recall/localevents":"binder/shopdays")+"-2.json","utf8"))[0]:
    {q:"Which events?",out:{mode:"model",reply:"Check the shop calendar.",tools:[{type:"events",cards:[],...(provider?{from:"topdeck",to:"upcoming"}:{from:"commander",to:"weekend",quantity:3})}]}};
  const page=await browser.newPage({viewport:{width:360,height:830},serviceWorkers:"block"});
  page.setDefaultTimeout(4500);
  await page.clock.setFixedTime(new Date("2026-12-17T18:00:00Z"));
  const errors=[];
  let answer=turn.out;
  page.on("pageerror",e=>errors.push(e.message));
  const events=[{title:"Saturday Commander",id:"a&b",category:"commander",startAt:"2026-12-19T22:00Z",requiredBracket:3,signupUrl:"https://discord.gg/example"},
   {title:"January Commander",id:"b",category:"commander",startAt:"2027-01-06T21:00Z",requiredBracket:4,signupUrl:"https://topdeck.gg/event/example"}];
  const decks=[{deckId:"1",deckName:"Miirym",registrationBracket:3},{deckId:"2",deckName:"Old deck",registrationBracket:3,registrationBracketStale:true}];
  await page.route("**/*",route=>{
   const req=route.request(), url=new URL(req.url()),path=url.pathname;
   if(url.hostname==="fixture.invalid"){
    if(path==="/")return route.fulfill({contentType:"text/html",body:"<!doctype html><body></body>"});
    if(path.endsWith("/coach"))return route.fulfill({json:answer});
    if(path.endsWith("/decks"))return route.fulfill({json:{decks}});
    if(path.endsWith("/events"))return route.fulfill({json:{events,calendarSettings:{timezone:"America/Chicago"}}});
   }
   errors.push(path);
   return route.abort();
  });
  await memoryEndpoint(page);
  await page.goto("https://fixture.invalid/");
  await page.addScriptTag({content:bundle});
  await page.addStyleTag({content:css.join("\n")});
  await page.evaluate(()=>{window.testActor="fixture";window.mount({slug:"the-game-lodge",cards:[]})});
  const input=page.getByRole("textbox").first();
  await input.fill(turn.q);
  await input.press("Enter");
  const panel=page.getByRole("region",{name:"Shop events"});
  if(provider){
    await panel.getByText("January Commander").waitFor();
    assert.equal(await panel.getByText("Saturday Commander").count(),0);
    assert.match(await panel.getByRole("link",{name:/Prepare list/}).getAttribute("href"),/event=b&month=2027-01/);
    const requestFirst=async()=>{
      answer={mode:"model",reply:"Choose that event.",tools:[{type:"events",cards:[],from:"topdeck",to:"upcoming",name:"1"}]};
      await input.fill("What about the first tournament?");
      await input.press("Enter");
    };
    events.unshift({...events[1],id:"sooner",title:"Newly added",startAt:"2026-12-22T22:00Z",signupUrl:"https://topdeck.gg/event/other"});
    await requestFirst();
    await panel.getByText("Event #1 · Show all dates").waitFor();
    await panel.getByText("January Commander").waitFor();
    assert.equal(await panel.getByText("Newly added").count(),0);
    events.pop();
    await requestFirst();
    await panel.getByText(/No replacement selected/).waitFor();
    assert.equal(await panel.getByText("Newly added").count(),0);
    await panel.getByText("Include local Commander nights").click();
  }
  await panel.getByText("Saturday Commander").waitFor();
  assert.match(await panel.getByRole("link",{name:/View event/}).getAttribute("href"),/event=a%26b&month=2026-12/);
  await panel.getByText(/1 saved deck matches/).click();
  await panel.getByText("Miirym",{exact:true}).waitFor();
  assert.equal(await panel.locator("details").getByText("Old deck").count(),0);
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await panel.getByRole("combobox",{name:"Event bracket"}).selectOption("5");
  await panel.getByText(/No upcoming matches/).waitFor();
  assert.deepEqual(errors,[]);
  console.log("PASS events",provider?"TopDeck.gg":"local Commander","360px");
  await page.close();
 }
}finally{await browser.close()}
