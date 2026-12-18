// Browser replay. The default fixtures need no API keys or saved player lists.
// Pass --recorded to also exercise the recorded live coach decisions.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
import {chromium} from "playwright";
const {bundle,css,memoryEndpoint}=createRequire(import.meta.url)("./test-professor-account-ui.cjs");
const chrome="C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser=await chromium.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});
const slug="shelf", key="cs9k-cart:"+slug;
const entry=(name,copies=1)=>({name,copies,oracleId:name});
const first=[entry("Sol Ring"),entry("Island",2),entry("Island"),entry("Swiftfoot Boots"),entry("Lightning Greaves")];
const second=[entry("Sol Ring"),entry("Island",2),entry("Lightning Greaves"),entry("Missing")];
const cards=["Sol Ring","Island"].map(displayName=>({displayName,quantity:1,status:"owned",scryfallId:"other",oracleId:displayName}));
const initial=[{inventoryItemId:"Island",name:"Island",unitPrice:1,quantity:1,onlineQty:6,maxQuantity:6}];
const stock=(name,listPrice)=>({name,inventoryItemId:name,cartEligible:true,quantity:6,onlineQty:6,listPrice,setName:"Fixture"});
async function run(group,width,overflow=false){
 const turn=process.argv.includes("--recorded")?JSON.parse(fs.readFileSync(".cache/coach-eval/open-"+group+"/shelfall-2.json","utf8"))[0]:
 {q:"Get the missing cards across my decks",out:{mode:"model",reply:"Review your cart.",tools:[{type:"shelfCart",cards:[],missing:true,...(group==="checkout"?{from:"separate"}:group==="recall"?{maxSubtotal:75}:{})}]}};
 const page=await browser.newPage({viewport:{width,height:844},serviceWorkers:"block"});
 const errors=[];
 let price=group==="recall"?99:2;
 let fail=group==="binder";
 page.setDefaultTimeout(4500);
 page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   if(req.resourceType()==="image")return route.abort();
   if(url.hostname==="fixture.invalid"){
     if(p==="/")return route.fulfill({contentType:"text/html",body:"<!doctype html><html><body></body></html>"});
     if(p.endsWith("/coach"))return route.fulfill({json:turn.out});
     if(p.endsWith("/decks"))return route.fulfill({json:{partialFailure:fail?"failed":null,decks:[
       {deckId:"a",origin:"manual",roster:overflow?[...first,...Array.from({length:100},(_,i)=>entry("Extra "+i))]:first},{deckId:"b",origin:"professor",roster:[]}
     ]}});
     if(p.endsWith("/structure")&&url.searchParams.get("deckId")==="b")return route.fulfill({json:{roster:second}});
     if(p.endsWith("/collection"))return route.fulfill({json:{cards}});
     if(p.endsWith("/inventory-match")){
       const names=req.postDataJSON().cardNames;
       const inventoryByName=Object.fromEntries(names.filter(n=>n!=="Missing").map(n=>[n,stock(n,n==="Swiftfoot Boots"?price:1)]));
       return route.fulfill({json:{inventoryByName}});
     }
     if(p.endsWith("/"+slug))return route.fulfill({json:{store:{counterPickup:false}}});
     if(p.endsWith("/trade-credit"))return route.fulfill({json:{balance:0}});
   }
   errors.push(req.method()+" "+p);
   return route.abort();
 });
 await memoryEndpoint(page);
 await page.goto("https://fixture.invalid/");
 await page.addScriptTag({content:bundle});
 await page.addStyleTag({content:css.join("\n")});
 await page.evaluate(({slug,key,initial})=>{
   localStorage.setItem(key,JSON.stringify(initial));
   window.testActor="fixture";
   window.mount({slug,cards:[]});
 },{slug,key,initial});
 const cart=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
 const input=page.getByRole("textbox").first();
 const panel=page.getByRole("region",{name:"All decks cart preview"});
 try{
   await input.fill(turn.q);
   await input.press("Enter");
   if(fail){
     await panel.getByText(/could not be loaded/).waitFor();
     fail=false;
     await panel.getByRole("button",{name:"Retry"}).click();
   }
   const check=panel.getByRole("checkbox",{name:/Count separate/});
   const add=n=>panel.getByRole("button",{name:"Add "+n+" to cart"});
   if(overflow){
     await add(100).waitFor();
     const last=panel.getByRole("checkbox",{name:/Include Extra 99 /});
     assert.equal(await last.isEnabled(),false);
     await panel.getByRole("checkbox",{name:/Include Swiftfoot Boots/}).uncheck();
     await last.check();
     await add(100).click();
     await page.getByText(/No purchase or hold/).waitFor();
     const lines=await cart();
     assert.equal(lines.length,100);
     assert.ok(lines.some(line=>line.name==="Extra 99"));
     assert.ok(!lines.some(line=>line.name==="Swiftfoot Boots"));
   }else if(group==="recall"){
     await panel.getByText(/exceed your limit/).waitFor();
     assert.equal(await panel.getByRole("button",{name:/Add .*to cart/}).count(),0);
     await panel.getByRole("checkbox",{name:/Include Swiftfoot Boots/}).uncheck();
     await add(2).waitFor();
     await panel.getByText("Clear selection").click();
     assert.equal(await add(0).isEnabled(),false);
     await panel.getByText("Select all").click();
     await panel.getByText(/exceed your limit/).waitFor();
     assert.deepEqual(await cart(),initial);
   }else{
     const split=group==="checkout";
     assert.equal(await check.isChecked(),split);
     await add(split?7:3).waitFor();
     await check.click();
     await add(split?3:7).waitFor();
     await check.click();
     const accept=add(split?7:3);
     await accept.waitFor();
     assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
     price=4;
     await accept.click();
     await panel.getByText(/Review the updated selection/).waitFor();
     assert.deepEqual(await cart(),initial);
     await accept.click();
     await page.getByText(/No purchase or hold/).waitFor();
     const lines=await cart();
     assert.equal(lines.find(c=>c.name==="Swiftfoot Boots").unitPrice,4);
     assert.deepEqual(Object.fromEntries(lines.map(c=>[c.name,c.quantity])),{
       Island:split?4:2,"Swiftfoot Boots":1,"Lightning Greaves":split?2:1,...(split?{"Sol Ring":1}:{})
     });
   }
   assert.deepEqual(errors,[]);
   console.log("PASS shelf cart",group,width,overflow?"100 listings":"");
 }catch(e){
   console.log(errors,(await page.locator('body').innerText()).slice(-680));
   throw e;
 }finally{await page.close()}
}
try{for(const [group,width] of [["binder",390],["checkout",1210],["recall",360]])await run(group,width);await run("binder",390,true)}
finally{await browser.close()}
