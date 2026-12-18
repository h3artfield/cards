// Isolated Next preview with the real demo memory endpoint. All model and
// listing requests use local recordings. Block external requests and saves.
const assert=require("node:assert/strict"), {chromium}=require("playwright");
const origin="http://127.0.0.1:18309";
const turns=require("../.cache/coach-eval/complex-recall/v4-1.json");
const dog=turns[0].memory.rows[1];
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
 const p=await browser.newPage({serviceWorkers:"block",viewport:{width:390,height:840}});
 p.setDefaultTimeout(40000);
 const errors=[];let idx=0;
 p.on("pageerror",e=>errors.push(e.message.slice(0,150)));
 await p.route("**/*",async r=>{
  const req=r.request(),u=new URL(req.url()),path=u.pathname;
  try{
   if(u.origin!==origin)return r.abort();
   if(path.endsWith("/professor/memory"))return r.continue();
   if(path.endsWith("/professor/coach")){
     const q=req.postDataJSON(),record=turns[idx];
     assert.equal(q.messages.at(-1).content,record.q);
     if(idx>=2)assert.equal(q.savedResults.titles[0],dog.name);
     if(idx>=3)assert.equal(q.recentResults.subject,"rabbit");
     if(idx>=2)assert(!JSON.stringify(q.savedResults).includes("inventoryItemId"));
     idx++;return r.fulfill({json:record.out});
   }
   if(path.endsWith("/professor/artwork")){
     const tag=req.postDataJSON().tag,rows=turns[tag==="dog"?0:2].memory.rows;
     return r.fulfill({json:{tag,total:rows.length,shop:rows,binder:null,catalog:[],unresolved:{shop:0,binder:0},snapshot:true}});
   }
   if(path.endsWith("/deck-editor/around")){
     const q=req.postDataJSON();assert(!q.save);assert.equal(q.tag,"rabbit");
     assert.deepEqual(q.picks.map(x=>x.id),[0,3].map(i=>turns[2].memory.rows[i].id));
     return r.continue();
   }
   if(path.startsWith("/api/")&&req.method()!=="GET")return r.abort();
   return r.continue();
  }catch(e){errors.push(e.message.slice(0,220));return r.abort()}
 });
 const memory=async()=>await (await p.request.get(origin+"/api/store/fixture/professor/memory")).json();
 for(const [i,t] of turns.entries()){
    // Shop response starts the flow as a persisted snapshot. Binder and
    // workshop steps run on their respective UI after full navigation.
    if(i===0){
      const auth=await memory();
      const r=await p.request.put(origin+"/api/store/fixture/professor/memory",{headers:{origin},data:{scope:auth.scope,revision:auth.revision,memory:{messages:[{role:"user",content:t.q},{role:"assistant",content:t.out.reply}],results:{...t.memory,snapshot:true}}}});
      assert.equal(r.status(),200);idx++;continue;
    }
    const binder=t.surface==="binder";
    await p.goto(origin+(binder?"/lab-deck-shelf?view=binder":"/lab-full-shelf-0"),{waitUntil:"domcontentloaded"});
    if(binder)await p.locator(".binder-prof>summary").first().click();
    const input=p.locator(binder?'input[aria-label="Ask about my binder"]:enabled':'.vd-ask input[type=text]:enabled').first();
    await input.fill(t.q);
    await input.press("Enter");
    let ok=false;
    for(let retry=0;retry<160;retry++){
      if(errors.length)throw Error(errors.join(" "));
      const m=(await memory()).memory;
      if(m?.messages.at(-1).content===t.out.reply&&m.results?.tag===t.memory.tag){
        assert.equal(m.saved.rows[0].inventoryItemId,dog.inventoryItemId);
        ok=true;break;
      }
      await p.waitForTimeout(100);
    }
    assert(ok,"missing response on turn "+(i+1));
    if(i===4){
      const review=p.locator('.pa-choice').first();
      await review.waitFor();
      const label=await review.innerText();
      assert(label.includes(dog.name)&&label.includes("#"+dog.number)&&label.includes(dog.finish));
      await p.getByRole("button",{name:/Add to cart/}).first().click();
      await p.getByText("Added to cart.",{exact:false}).first().waitFor();
    }
    if(i===5){
      await p.locator(".pa-decklist, .pa-gallery summary").first().waitFor();
      assert.equal(await p.locator(".pa-favorites button").count(),2);
    }
    console.log("PASS",i+1,t.surface);
 }
 assert.equal(idx,6);assert.deepEqual(errors,[]);
 const auth=await memory();
 assert.equal((await p.request.delete(origin+"/api/store/fixture/professor/memory",{headers:{origin},data:{scope:auth.scope,revision:auth.revision}})).status(),200);
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,380),e.stack.split("\n").slice(-2));process.exitCode=1});
