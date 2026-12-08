/* Loads the chosen commander's table from the store, then the table itself.
   The plan's four sliders work from the first moment, while the table is still being set. */
(function(){
  const parts=location.pathname.split("/").filter(Boolean);
  const slug=parts[0]==="s"&&parts[1]?decodeURIComponent(parts[1]):"the-game-lodge";
  const params=new URLSearchParams(location.search);
  const commander=(params.get("commander")||"").trim();
  const setup="/s/"+encodeURIComponent(slug)+"/inventory/professor";
  const $=id=>document.getElementById(id);
  const loading=$("loading");
  $("backLink").href="/s/"+encodeURIComponent(slug)+"/inventory";
  $("newCmd").href=setup;
  if(!commander){location.replace(setup);return;}
  const short=commander.split(",")[0];
  $("cmdTitle").textContent=commander;
  // The commander's card waits on the stage until the Plinth is ready for it.
  $("loadCard").src="https://api.scryfall.com/cards/named?format=image&version=normal&exact="+encodeURIComponent(commander);
  $("loadCard").alt=commander;
  $("loadNote").textContent="Gathering what "+short+" decks run";
  $("advLink").href=setup+"?commander="+encodeURIComponent(commander)+"&advanced=1";
  $("studyGo").textContent="Study "+short;
  const list=k=>(params.get(k)||"").split(",").map(s=>s.trim()).filter(Boolean);
  window.WAR_TABLE_CONFIG={professorUrl:"/api/store/"+encodeURIComponent(slug)+"/war-table/professor",slug,
    bracket:Number(params.get("bracket"))||null,ask:(params.get("ask")||"").slice(0,200),
    style:params.get("style")||"",win:params.get("win")||"",cs:params.get("cs")||"",
    themes:list("themes"),prefer:list("prefer"),avoid:list("avoid"),prefs:(params.get("prefs")||"").slice(0,300),
    // A deck opened from My decks: dealt out of the deck box once the table is set.
    deckId:(params.get("deck")||"").slice(0,200)};

  /* ---- the plan's sliders ---- */
  const BRACKET=["Exhibition","Core","Upgraded","Optimized","cEDH"];
  const TEMPO=["Aggressive","Leans aggressive","Balanced","Leans controlling","Controlling"];
  const RELY=["Built around "+short,"Leans on "+short,"Balanced","Mostly without "+short,"Works without "+short];
  const BUDGET=["Up to $0.25 a card","Up to $0.50 a card","Up to $1 a card","Up to $2 a card","Up to $5 a card","Up to $10 a card","Up to $25 a card","No limit"];
  const STYLE_TEMPO={"aggressive-proactive":0,"all-in-explosive":0,"tempo-disruptive":1,"value-midrange":2,"engine-synergy":2,"control-reactive":4,"defensive-pillow-fort":3,"stax-taxes":3,"big-mana-battlecruiser":3};
  const CS_RELY={"commander-centric":0,"independent":4};
  const SL={bracket:["slBracket",1,5,v=>v+" "+BRACKET[v-1]],tempo:["slTempo",0,4,v=>TEMPO[v]],rely:["slRely",0,4,v=>RELY[v]],budget:["slBudget",0,7,v=>BUDGET[v]]};
  const read=k=>{try{return JSON.parse(localStorage.getItem(k)||"null");}catch(e){return null;}};
  const mine=(read("wartable.v3:"+commander.toLowerCase())||{}).plan||{};
  const last=read("wartable.plan")||{};
  const fromUrl={bracket:Number(params.get("bracket"))||undefined,tempo:STYLE_TEMPO[params.get("style")],rely:CS_RELY[params.get("cs")],
    budget:params.has("budget")?Number(params.get("budget")):undefined};
  const S={};
  Object.entries(SL).forEach(([k,[id,lo,hi]])=>{
    const pick=[fromUrl[k],mine[k],last[k],{bracket:3,tempo:2,rely:2,budget:7}[k]].find(v=>Number.isInteger(v)&&v>=lo&&v<=hi);
    S[k]=pick;
  });
  function show(k){
    const [id,lo,hi,label]=SL[k],input=$(id),out=$(id+"V"),p=(S[k]-lo)/(hi-lo),text=label(S[k]);
    input.value=String(S[k]);input.setAttribute("aria-valuetext",text);out.textContent=text;
    // The value sits under the handle, kept inside the panel at either end.
    out.style.left=(p*100)+"%";out.style.transform="translateX(-"+(p*100)+"%)";
  }
  Object.keys(SL).forEach(k=>{
    show(k);
    $(SL[k][0]).addEventListener("input",e=>{
      const v=Number(e.target.value);if(v===S[k])return;const before={...S};S[k]=v;show(k);
      try{localStorage.setItem("wartable.plan",JSON.stringify(S));}catch(err){}
      if(window.WT_onPlan)window.WT_onPlan(k,before);
    });
  });
  window.WT_PLAN={S,set(k,v){if(!SL[k]||v===S[k])return;const before={...S};S[k]=v;show(k);try{localStorage.setItem("wartable.plan",JSON.stringify(S));}catch(err){}if(window.WT_onPlan)window.WT_onPlan(k,before);},label:(k,v)=>SL[k][3](v==null?S[k]:v)};
  // Study or skip can be chosen before the table is set; it starts the moment it is.
  const ask=mode=>{if(window.WT_start)window.WT_start(mode);else{window.WT_PENDING=mode;$(mode==="study"?"studyGo":"planGo").setAttribute("aria-pressed","true");}};
  $("studyGo").onclick=()=>ask("study");
  $("planGo").onclick=()=>ask("plan");

  function script(src){return new Promise((res,rej)=>{const s=document.createElement("script");s.src=src;s.onload=res;s.onerror=rej;document.body.appendChild(s);});}
  function fail(text){loading.textContent="";const p=document.createElement("p");p.textContent=text+" ";const a=document.createElement("a");a.href=setup;a.textContent="Pick a commander";p.appendChild(a);loading.appendChild(p);}

  fetch("/api/store/"+encodeURIComponent(slug)+"/war-table/pool?commander="+encodeURIComponent(commander),{headers:{Accept:"application/json"}})
    .then(async r=>{const j=await r.json().catch(()=>null);if(!r.ok||!j||!j.cards)throw new Error((j&&j.error)||"The table could not be set.");return j;})
    .then(async pool=>{
      window.WAR_TABLE_DATA=pool;
      if(pool.stats&&pool.stats.decks)$("loadNote").textContent="Reading "+pool.stats.decks.toLocaleString("en-US")+" "+short+" decks";
      await script("/war-table/js/data.js");
      await script("/war-table/js/plan.js");
      await script("/war-table/js/professor.js");
      await script("/war-table/js/table.js");
      await script("/war-table/js/combos.js");
      await script("/war-table/js/box.js");
      await script("/war-table/js/lodge.js");
      await script("/war-table/js/world.js");
      await script("/war-table/js/study.js");
      await script("/war-table/js/shop.js");
    })
    .catch(e=>fail(e&&e.message?e.message:"The table could not be set."));
})();
