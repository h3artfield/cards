/* The Lodge's half of the table: the deck card (bracket and a few lines about the deck) and saving to an account. */
(function(){
  const slug=(window.WAR_TABLE_CONFIG||{}).slug||"the-game-lodge";
  const api="/api/store/"+encodeURIComponent(slug);
  const wrap=$("deckCardWrap");
  let lastCard=null;

  function deckCards(){return order.filter(i=>!paused.has(i)).map(i=>({name:C[i].name,rank:R[C[i].r].d,mv:C[i].mv}));}
  function stockSummary(){
    const inCase=order.filter(i=>!paused.has(i)&&C[i].stock).map(i=>C[i]);
    const total=inCase.reduce((a,c)=>a+(c.stock.price||0),0);
    return inCase.length?inCase.length+" in the case at the Lodge ($"+total.toFixed(2)+")":"";
  }
  function openCard(v){
    lastCard=v;const st=stats();
    $("dcArt").src=CMD.img||"";$("dcArt").alt=CMD.name;
    $("dcCmd").textContent=CMD.name;
    $("dcName").textContent=v.name;
    $("dcBracket").textContent=v.bracket?"Bracket "+v.bracket+(v.bracketName?" · "+v.bracketName:""):"Bracket not measured yet";
    $("dcBracket").title=(v.bracketWhy||[]).join(" ");
    $("dcPitch").textContent=v.pitch||"";
    const ul=$("dcStrengths");ul.textContent="";(v.strengths||[]).forEach(s=>ul.appendChild(el("li","",s)));
    $("dcWatch").textContent=v.watchOut?"Watch out: "+v.watchOut:"";
    $("dcStats").textContent=[st.L.length+" spells + "+LANDS+" lands","average mana value "+st.avg.toFixed(1),stockSummary()].filter(Boolean).join(" · ");
    wrap.hidden=false;$("dcClose").focus();
  }
  async function rate(){
    const cards=deckCards();
    if(cards.length<10){say(["Muster at least ten pieces and I will write up the deck."]);return;}
    const b=$("rateDeck");b.disabled=true;b.textContent="Reading the deck…";
    try{
      const r=await fetch(api+"/war-table/verdict",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({commander:CMD.name,cards,armyName:cname||undefined,ranks:R.map((g,i)=>({name:g.n,job:g.d,count:count(i),target:g.t}))})});
      const v=await r.json();if(!r.ok)throw new Error(v&&v.error||"failed");
      if(!cname&&v.name){cname=v.name;$("cname").value=cname;mapDirty=true;save();}
      openCard(v);
    }catch(e){say(["I could not write up the deck just now. Try again in a moment."]);}
    finally{b.disabled=false;b.textContent="Rate my deck";}
  }
  /* The real save to My decks. Resolves true when it went through; a guest is sent to sign in with the table kept. */
  async function saveDeck(){
    const note=$("saveNote");
    if(!order.length){note.textContent="Muster some pieces first.";return false;}
    note.textContent="Saving…";
    const list=deckText().split("\n").slice(1).join("\n");
    try{
      const r=await fetch(api+"/professor/deck-editor",{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({commanderName:CMD.name,deckName:cname||(lastCard&&lastCard.name)||CMDN+" at the war table",decklist:list})});
      if(r.status===401){
        note.textContent="Sign in to save. Your table stays here while you do.";
        location.href="/sign-in?store="+encodeURIComponent(slug)+"&return=1&redirect="+encodeURIComponent(location.pathname+location.search);
        return false;
      }
      const j=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(j&&j.error||"Could not save");
      const id=(j.deck&&j.deck.deckId)||j.deckId;
      note.textContent="";
      const a=el("a","",id?"Saved. Open it in My decks.":"Saved to My decks.");a.href="/s/"+encodeURIComponent(slug)+"/decks"+(id?"/"+encodeURIComponent(id):"");note.appendChild(a);
      return true;
    }catch(e){note.textContent=e&&e.message?e.message:"Could not save the deck.";return false;}
  }
  // Saving plays the deck box: the cards go into the box, the save runs, and they come back out.
  const saveThroughBox=()=>typeof saveWithBox==="function"?saveWithBox(saveDeck):saveDeck();
  $("rateDeck").onclick=rate;
  $("saveDeck").onclick=saveThroughBox;
  $("dcSave").onclick=()=>{wrap.hidden=true;saveThroughBox();};
  $("dcCopy").onclick=()=>{wrap.hidden=true;$("dl").open=true;copyList();};
  $("dcClose").onclick=()=>{wrap.hidden=true;};
  wrap.addEventListener("click",e=>{if(e.target===wrap)wrap.hidden=true;});
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!wrap.hidden)wrap.hidden=true;});
  // The finale invites the rating once the deck is mustered.
  const fin=$("finale");if(fin&&!fin.querySelector(".rate-hint")){const p=el("p","note rate-hint","Rate it to see its bracket and a short write-up.");fin.appendChild(p);}
})();
