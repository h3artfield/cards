// Replay validated tool arguments on the local sample shop. No live AI or checkout.
(async()=>{
 const [{chromium},{default:assert}]=await Promise.all([import("playwright"),import("node:assert/strict")]);
 const b=await chromium.launch({headless:true});
 try{
  const p=await b.newPage({serviceWorkers:'block',viewport:{width:1300,height:880}});
  const origin='http://127.0.0.1:18309';
  p.setDefaultTimeout(30000);
  const errors=[];
  const responses=[
   {type:"artwork",cards:[],name:"dog"},
   {type:"resultCart",cards:["2"],quantity:1},
   {type:"resultBuild",cards:["all"]}
  ];
  let turn=0;
  p.on('console',c=>{if(c.type()==="error"&&!c.text().includes('Failed to load resource'))console.log("js",c.text().slice(0,120))});
  p.on("request",r=>{if(r.method()==="POST"||r.isNavigationRequest()) console.log("route",r.method(),new URL(r.url()).pathname.slice(0,90))});
  p.on("response",r=>{if(r.status()>=400) console.log("HTTP",r.status(),new URL(r.url()).pathname.slice(0,90))});
  setTimeout(async()=>{if(!p.isClosed()) console.log("STATE",p.url(),errors,(await p.locator("body").innerText()).slice(0,245),await p.locator(".vd-ask input").count())},6800).unref();
  p.on('pageerror',e=>errors.push(e.message.slice(0,80)));

  await p.route("**/*",r=>{
   const u=new URL(r.request().url());
   if((u.origin!==origin&&u.hostname!=="cards.scryfall.io")||(u.pathname.startsWith("/api/") && !u.pathname.endsWith("/professor/coach") && !u.pathname.endsWith("/professor/artwork") && !u.pathname.endsWith("/deck-editor/around") && r.request().method()!=="GET"))return r.abort();
   if(u.pathname.endsWith("/professor/coach")){
     const body=r.request().postDataJSON();
     if(turn){
       assert(body.recentResults.shown===8&&body.recentResults.count===19);
       assert.match(body.recentResults.titles[1],/Dogmeat/);
       assert(!JSON.stringify(body.recentResults).includes("inventoryItemId"));
     }
     return r.fulfill({json:{reply:"Review this selection.",mode:"model",tools:[responses[turn++]]}});
   }
   return r.continue();
  });
  await p.goto(origin+'/lab-full-shelf-0',{waitUntil:'domcontentloaded'});
  await p.locator(".vd-ask input:enabled:visible").first().waitFor();
  await p.waitForLoadState("load");
  await p.waitForTimeout(1400);
  console.log("loaded",errors);
  async function ask(q){
    const input=p.locator(".vd-ask input:visible").first();
    await input.fill(q);
    const pending=p.waitForResponse(r=>r.url().endsWith('/professor/coach'),{timeout:90000});
    await input.press('Enter');
    console.log("asked");
    const res=await pending;
    const data=await res.json();
    console.log(res.status(),data.mode,data.tools?.map(t=>t.type),data.reply?.slice(0,950),data.error?.slice(0,80));
    assert.equal(data.mode,'model');
    assert.equal(res.request().postDataJSON().proposals.length,5);
    await p.locator('.deck-answer:visible').filter({hasText:data.reply.slice(0,24)}).first().waitFor();
    console.log("response tools",data.tools);return data;
  }


  await ask("GOT ANY CARDS ITH DOGS ON THEM");
  const gallery=p.locator('.pa-gallery');
  await gallery.locator("article").first().waitFor();
  const second=await gallery.locator("article").nth(1).innerText();
  console.log("second",second);assert.match(second,/Dogmeat/);
  await ask("ADD THE SECOND ONE TO MY CART");
  const confirm=gallery.getByRole("button",{name:/Add to cart/});
  await confirm.waitFor({timeout:10000});
  console.log(await gallery.innerText());
  assert.match(await gallery.innerText(),/Dogmeat/);
  await confirm.click();
  await gallery.getByText("Added to cart.",{exact:false}).waitFor();
  await ask("BUILD ME A DECK AROUND THE CARDS WITH DOGS ON THEM");
  await gallery.locator("summary").waitFor({timeout:50000});
  console.log((await gallery.innerText()).slice(0,890));
  await gallery.locator("summary").click();
  assert.match(await gallery.innerText(),/17 Favorites/i);
  assert.equal(await gallery.locator(".pa-favorites button").count(),17);
  await gallery.screenshot({path:'.cache/recall-results.png'});
  await p.setViewportSize({width:390,height:820});
  await p.waitForTimeout(350);
  assert(await gallery.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await gallery.screenshot({path:'.cache/recall-results-phone.png'});
  assert.equal(turn,3);
  assert.deepEqual(errors,[]);
  console.log("errors",errors);
 } finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,320),e.stack.split('\n').at(-1));process.exitCode=1})