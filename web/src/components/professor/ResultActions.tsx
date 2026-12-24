"use client";
import {useCallback, useEffect, useRef, useState} from "react";
import {useCart} from "@/hooks/useCart";
import {CartPanel} from "@/components/store-inventory/CartPanel";
import type { Tool } from "@/lib/professor-deck-editor/assistant-tools";
import type { CollectionCard } from "@/lib/types";
import { earlierDialogue } from "@/lib/professor-deck-editor/conversation-memory";
import { inspectResults, estimateResults, resultOffers, verifySavedSlots } from "@/lib/professor-deck-editor/result-memory";
import { readFocus, rememberProposal, exactCart, resultContext, resultPicks, uniqueSeeds, resultAction, type ResultItem, type ResultMemory } from "@/lib/professor-deck-editor/result-memory";
import "./artwork-results.css";

type Scope="all"|"shown";
type Action={memory?:ResultMemory;tool:Tool;onScope?:(scope:Scope)=>void};
import { rememberShoppingDraft, nextSuggestions, portableConversation, readConversationMemory, readNotes, withTurn, type ConversationMemory } from "@/lib/professor-deck-editor/conversation-memory";

type Envelope={scope?:string;revision:number;memory:ConversationMemory};
const empty=():Envelope=>({revision:0,memory:{messages:[]}});
// Serialize writes across route changes. Hold only pending operations, never
// account data in browser storage or a global history cache.
const pendingSaves=new Map<string,Promise<void>>();
const memoryEvent="professor-memory-changed";

export function useResultMemory(slug:string,deckId?:string){
  const url="/api/store/"+encodeURIComponent(slug)+"/professor/memory"+(deckId?"?deck="+encodeURIComponent(deckId):"");
  const state=useRef<Envelope>(empty());
  const generation=useRef(0);
  const clearing=useRef(false);
  const [view,setView]=useState<Envelope>(empty);
  const [resetKey,bump]=useState(0);
  const [loaded,loadedUrl]=useState("");
  const [status,notice]=useState("");
  const [confirm,askClear]=useState(false);
  const [action,show]=useState<Action>();
  const [previous,recall]=useState<ResultMemory>();
  const ready=loaded===url;
  const reset=useCallback(()=>{
    clearing.current=false;state.current=empty(); generation.current++;
    setView(state.current); show(undefined);recall(undefined);askClear(false);
    bump(n=>n+1);
  },[]);
  const load=useCallback(async(force=false)=>{
    const epoch=generation.current;
    if(pendingSaves.has(url))await pendingSaves.get(url);
    if(epoch!==generation.current)return;
    const before=state.current;
    try{
      const r=await fetch(url,{cache:"no-store",credentials:"same-origin"});
      if(!r.ok)throw Error();
      const data=await r.json();
      if(epoch!==generation.current||state.current!==before)return;
      if(typeof data.scope!=="string"||!data.scope||!Number.isSafeInteger(data.revision))throw Error();
      if(!force&&before.scope===data.scope&&before.revision===data.revision)return;
      const memory=data.memory==null?{messages:[]}:readConversationMemory(data.memory);
      if(!memory)throw Error();
      if(before.scope||before.memory.messages.length)reset();
      state.current={scope:data.scope,revision:data.revision,memory};
      setView(state.current); notice("");loadedUrl(url);
    }catch{
      if(epoch!==generation.current||before!==state.current)return;
      if(before.scope)reset();
      notice("Memory unavailable · this page only");loadedUrl(url);
    }
  },[reset,url]);
  const invalidate=useCallback(()=>{reset();loadedUrl("");void load(true)},[load,reset]);
  useEffect(()=>{
    const lifecycle=generation;
    const check=()=>{if(!document.hidden)void load()};
    const notify=(e:Event)=>{if((e as CustomEvent).detail===url)check()};
    const channel=typeof BroadcastChannel!=="undefined"?new BroadcastChannel(memoryEvent):null;
    if(channel)channel.onmessage=e=>{if(e.data===url)check()};
    const restore=(e:PageTransitionEvent)=>{if(e.persisted)invalidate()};
    window.addEventListener(memoryEvent,notify);
    window.addEventListener("pageshow",restore);
    window.addEventListener("focus",check);
    document.addEventListener("visibilitychange",check);
    void load(true);
    return ()=>{
      lifecycle.current++;
      channel?.close();
      window.removeEventListener(memoryEvent,notify);
      window.removeEventListener("pageshow",restore);
      window.removeEventListener("focus",check);
      document.removeEventListener("visibilitychange",check);
    };
  },[load,invalidate,url]);
  const update=useCallback((memory:ConversationMemory,forget=false)=>{
    if(clearing.current)return;
    const owner=state.current;
    if(forget){
      generation.current++;
      clearing.current=true;
      loadedUrl("");show(undefined);recall(undefined);bump(n=>n+1);
    }
    const epoch=generation.current;
    owner.memory=memory;
    setView({...owner});
    if(!owner.scope){
      if(forget){reset();loadedUrl(url)}
      return;
    }
    notice(forget?"Clearing…":"Saving…");
    const task=(pendingSaves.get(url)??Promise.resolve()).then(async()=>{
      if(!owner.scope||memory!==owner.memory)return;
      const saved=portableConversation(memory);
      try{
        const res=await fetch(url,{method:forget?"DELETE":"PUT",credentials:"same-origin",keepalive:true,
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify({scope:owner.scope,revision:owner.revision,memory:forget?undefined:saved})});
        if(res.status===409||res.status===401||res.status===403){
          owner.scope=undefined;
          if(epoch===generation.current)invalidate();
          return;
        }
        if(!res.ok)throw Error();
        const data=await res.json();
        if(data.scope!==owner.scope||!Number.isSafeInteger(data.revision)||data.revision<=owner.revision)throw Error();
        owner.revision=data.revision;
        if(epoch===generation.current&&owner.memory===memory){
          if(forget){clearing.current=false;loadedUrl(url);setView({...owner})}
          notice(memory.results&&!saved.results?"Large search · results available on this page only":"");
        }
        if(typeof BroadcastChannel!=="undefined"){
          const channel=new BroadcastChannel(memoryEvent);channel.postMessage(url);channel.close();
        }
        window.dispatchEvent(new CustomEvent(memoryEvent,{detail:url}));
      }catch{
        if(epoch===generation.current&&forget){clearing.current=false;loadedUrl(url);void load(true)}
        if(epoch===generation.current)notice(forget?"Couldn’t clear saved memory. Try again.":"Couldn’t save · this page only");
      }
    });
    pendingSaves.set(url,task);
    void task.finally(()=>{if(pendingSaves.get(url)===task)pendingSaves.delete(url)});
  },[invalidate,load,reset,url]);
  const capture=useCallback((results?:ResultMemory)=>{
    const m=state.current.memory;
    if(m.results===results)return;
    update({...m,results});
  },[update]);
  const rememberEvents=useCallback((filter:string,ids:string[])=>{
    const m=state.current.memory;
    const order={filter,ids:ids.slice(0,60)};
    if(JSON.stringify(order)===JSON.stringify(m.eventOrder))return;
    update({...m,eventOrder:order});
  },[update]);
  const rememberTurn=useCallback((question:string,reply:string,commander?:string)=>{
    if(question.trim()&&reply?.trim())update(withTurn(state.current.memory,question,reply,commander));
  },[update]);
  const rememberDeck=useCallback((question:string,reply:string,tools:Tool[]=[])=>{
    if(!deckId||!question.trim()||!reply.trim())return;
    const memory=state.current.memory;
    const next=withTurn(memory,question,reply,undefined,"deck");
    const swaps=tools.filter(t=>t.type==="swap"&&t.cards.length===2).map(t=>({remove:t.cards[0],add:t.cards[1]}));
    const clear=/^(?:please )?(?:forget|discard|cancel|clear|drop) (?:all |the |that |my |these )?(?:suggested |proposed )?(?:swaps?|changes?|edits?)[.!? ]*$/i.test(question.trim());
    update({...next,changes:clear?undefined:swaps.length?nextSuggestions(memory.changes,swaps):memory.changes});
  },[deckId,update]);
  function begin(){
    show(undefined);recall(undefined);
    const {memory:m,scope}=state.current;
    const memory=m.results,epoch=generation.current;
    return {context:resultContext(memory),shoppingDraft:m.shoppingDraft,changes:m.changes,saved:resultContext(m.saved),scope,earlier:earlierDialogue(m.messages),history:m.messages.slice(-10),notes:m.notes??[],accept:(tools:Tool[],positions?:number[])=>{
      if(epoch!==generation.current)return;
      const changes=tools.filter(t=>t.type==="swap"&&t.cards.length===2).map(t=>({remove:t.cards[0],add:t.cards[1]}));
      const next=rememberShoppingDraft(m,tools);
      if(changes.length||next!==m)update(changes.length?{...next,changes:nextSuggestions(m.changes,changes)}:next);
      const focus=readFocus(positions,memory?.shown??0);
      const current=memory&&focus?{...memory,remembered:focus}:memory;
      if(tools.some(t=>t.type==="artwork"||t.type==="search"))capture();
      else if(current){if(focus)capture(current);if(current.tag)recall(current)}
      const requested=tools.filter(resultAction);
      if(requested.length===1){
        verifySavedSlots(memory,m.saved,requested[0]);
        const saved=requested[0].from==="saved";
        if(requested[0].type==='resultInspect'){
          show({memory:saved?m.saved:memory,tool:requested[0]});return;
        }
        if(saved){
          if(!m.saved)throw Error("That saved printing is unavailable. Please choose it again.");
          update({...state.current.memory,saved:rememberProposal(m.saved,requested[0])});
        }else if(current)capture(rememberProposal(current,requested[0]));
        show({memory:saved?m.saved:memory,tool:requested[0],onScope:(scope)=>{
          if(saved)return;
          const live=state.current.memory.results;
          if(live && live.rows===current?.rows)
            capture(rememberProposal(live,{...requested[0],cards:[scope]}));
        }});
      }
      else if(requested.length>1)throw Error("Please review one group of results at a time.");
    }};
  }
  const m=view.memory,notes=m.notes??[],results=m.results;
  const reminder=previous&&<details className="pa-recall">
    <summary>Recent results · {previous.tag} · {previous.shown} shown</summary>
    <ol>{previous.rows.slice(0,previous.shown).map((p,i)=><li key={i}>{previous.remembered?.includes(i+1)?"★ ":""}{p.printedTitle||p.name} · {p.set?.toUpperCase()} #{p.number}</li>)}</ol>
  </details>;
  const panel=ready&&(m.messages.length||results||notes.length||m.saved||status)?<details className="pa-memory">
    <summary>{deckId?"Deck memory":"Professor memory"}{results?" · "+(results.tag??results.source)+" · "+results.shown+" shown":""}{status?" · "+status:""}</summary>
    <div>
      <small>{view.scope?(deckId?"Only this deck · last 10 conversations and pinned notes for 30 days after your last update.":"Shared across this shop, your binder and decks for 30 days after your last update."):"This conversation stays on this page."} Past previews never place an order.</small>
      {m.shoppingDraft&&<div><strong>Last shopping preview</strong>
        <p>{m.shoppingDraft.scope==="all decks"?"All decks · "+m.shoppingDraft.copies+" copies":m.shoppingDraft.purpose}
        {m.shoppingDraft.ceilingCents!=null&&" · $"+(m.shoppingDraft.ceilingCents/100).toFixed(2)+" maximum"}</p>
        {m.shoppingDraft.wants?.map(({title,count,missing,matching},i)=><p key={i}>{count} × {title}{missing?" · missing only":""}{matching?" · matching copies":""}</p>)}
        <button type="button" onClick={()=>update({...m,shoppingDraft:undefined})}>Forget preview</button>
      </div>}
      {notes.map((n,i)=><p key={i}>★ {n} <button type="button" onClick={()=>update({...m,notes:notes.filter(x=>x!==n)})}>Unpin</button></p>)}
      {m.changes&&<details><summary>Recent suggested swaps</summary><ol>{m.changes.map(({remove,add},i)=><li key={i}>{remove} → {add}</li>)}</ol></details>}
      {m.saved&&<p><strong>Saved printings</strong> · {m.saved.rows.map(r=>[r.printedTitle||r.name,r.set?.toUpperCase(),r.number&&"#"+r.number,r.finish].filter(Boolean).join(" ")).join(" · ")}
        <button type="button" onClick={()=>update({...m,saved:undefined})}>Forget printings</button></p>}
      {results&&<ol>{results.rows.slice(0,results.shown).map((r,i)=><li key={i}>{results.remembered?.includes(i+1)?"★ ":""}{r.printedTitle||r.name} {r.set?.toUpperCase()} {r.number?"#"+r.number:""}</li>)}</ol>}
      {m.messages.map((line,i)=><p key={i}><strong>{line.role==="user"?"You":"Professor"} · </strong>{line.content}
        {line.role==="user"&&line.content.length<=300&&!notes.includes(line.content)&&<button type="button" onClick={()=>update({...m,notes:readNotes([...notes,line.content])})}>Pin</button>}</p>)}
      {confirm?<><button type="button" onClick={()=>{askClear(false);update({messages:[]},true)}}>Confirm clear</button>
        <button type="button" onClick={()=>askClear(false)}>Cancel</button></>:
        <button type="button" onClick={()=>askClear(true)}>{deckId?"Clear deck memory":"Clear memory"}</button>}
    </div>
  </details>:null;
  function changeSharing(separate:boolean){
    const latest=state.current.memory;
    if(latest.shoppingDraft?.scope!=="all decks")return;
    update({...latest,shoppingDraft:{...latest.shoppingDraft,copies:separate?"separate":"shared"}});
  }
  return {rememberDeck,eventOrder:m.eventOrder,rememberEvents,changeSharing,capture,begin,action,reminder,history:m.messages,scope:view.scope,ready,rememberTurn,panel,resetKey,invalidate};
}

async function post(slug: string, path: string, body: unknown) {
  const res = await fetch("/api/store/" + encodeURIComponent(slug) + "/professor/" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw Error(data?.error || "Couldn’t verify these cards. Please retry.");
  return data;
}
function message(e: unknown) {
  return e instanceof Error ? e.message : "Please try that again.";
}

export function ResultActions({ action, slug }: { action: Action; slug: string }) {
  let picks: ResultItem[];
  try {
    picks = resultPicks(action.memory, action.tool);
  } catch (e) {
    return <p role="alert">{message(e)}</p>;
  }
  const key = JSON.stringify([
    slug,
    action.tool,
    action.memory?.tag,
    picks.map((p) => [p.name, p.id, p.inventoryItemId]),
  ]);
  if(action.tool.type==="resultInspect")return <PrintingOwnership key={key} slug={slug} picks={picks}/>;
  return action.tool.type === "resultBuild" ? (
    <ResultDraft key={key} slug={slug} action={action} picks={picks} />
  ) : (
    <ResultCart key={key} slug={slug} action={action} picks={picks} />
  );
}

function PrintingOwnership({slug,picks}:{slug:string;picks:ResultItem[]}){
  const [binder,setBinder]=useState<CollectionCard[]>();
  const [failed,fail]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    void fetch("/api/store/"+encodeURIComponent(slug)+"/collection",{
      cache:"no-store",credentials:"same-origin",signal:controller.signal,
    }).then(async res=>{
      if(!res.ok)throw Error();
      const data=await res.json();
      if(!Array.isArray(data.cards))throw Error();
      if(!controller.signal.aborted)setBinder(data.cards);
    }).catch(()=>{if(!controller.signal.aborted)fail(true)});
    return ()=>controller.abort();
  },[slug]);
  if(failed)return <p role="alert">I couldn’t verify your binder. Sign in and try again.</p>;
  if(!binder)return <p role="status">Checking each printing and finish…</p>;
  return <section className="pa-gallery" aria-label="Exact printing ownership">
    {inspectResults(picks,binder).map(({pick,owned,uncertain},i)=>
      <div key={i} className="pa-choice">
        <div><strong>{pick.printedTitle||pick.name}</strong>
          <div>{[pick.set?.toUpperCase()||pick.setName,pick.number&&"#"+pick.number,
            pick.finish||(pick.inventoryItemId?"Nonfoil":"Any finish")].filter(Boolean).join(" · ")}</div>
          <b>{owned} owned</b>{uncertain>0&&<span> · {uncertain} unverified</span>}
        </div>
      </div>)}
    <small>Unverified copies need printing or finish details. Your cart hasn’t changed.</small>
  </section>;
}

async function reprice(slug: string, memory: ResultMemory, picks: ResultItem[]) {
  if (memory.tag) {
    const fresh = await post(slug, "artwork", { tag: memory.tag });
    if (!fresh.shop) throw Error("The shop inventory is unavailable. Please retry.");
    return fresh.shop as ResultItem[];
  }
  const response = await post(slug, "brew/inventory-match", { cardNames: picks.map((p) => p.name) });
  return resultOffers(response.inventoryByName ?? {});
}
function ResultCart({ slug, picks, action }: { slug: string; picks: ResultItem[]; action: Action }) {
  const cart = useCart(slug);
  const [ready, set] = useState<{ quote: ReturnType<typeof estimateResults>; stamp: string }>();
  const [problem, fail] = useState("");
  const [done, finish] = useState(false);
  const [busy, wait] = useState(false);
  const pending = useRef(false);
  const current = useRef(true);
  const { memory, tool } = action;
  const initial = useRef({ picks, read: cart.getLines });
  useEffect(() => {
    let live = true;
    current.current = true;
    const { picks: chosen, read } = initial.current;
    void reprice(slug, memory!, chosen)
      .then((offers) => {
        if (!live) return;
        if(tool.type==="resultEstimate"){
          set({quote:estimateResults(chosen,offers,tool),stamp:""});
          return;
        }
        const lines = read();
        set({ quote: exactCart(chosen, offers, lines, tool), stamp: JSON.stringify(lines) });
      })
      .catch((e) => {
        if (live) fail(message(e));
      });
    return () => {
      live = false;
      current.current = false;
    };
  }, [slug, memory, tool]);
  async function confirm() {
    if (!ready || tool.type==="resultEstimate" || pending.current || done) return;
    pending.current = true;
    wait(true);
    try {
      const offers = await reprice(slug, memory!, picks);
      if (!current.current) return;
      const lines = cart.getLines();
      const fresh = exactCart(picks, offers, lines, tool);
      if (ready.stamp !== JSON.stringify(lines) || JSON.stringify(fresh) !== JSON.stringify(ready.quote))
        throw Error("Your cart or the listing changed. Ask again to refresh the quote.");
      if(!await cart.addMany(fresh.items))throw Error("Review your updated cart and try again.");
      finish(true);
    } catch (e) {
      fail(message(e));
    } finally {
      pending.current = false;
      wait(false);
    }
  }
  if (problem) return <p role="alert">{problem}</p>;
  if (!ready) return <p role="status">Checking these exact printings…</p>;
  const estimate=tool.type==="resultEstimate";
  const {delta,total,limit}=ready.quote;
  if(estimate&&tool.numbersOnly)return (
    <section aria-label="Price estimate">
      <strong role="status">{delta!=null&&limit!=null
        ? "$"+limit.toFixed(2)+" − $"+total.toFixed(2)+" = "+(delta>0?"−":"")+"$"+Math.abs(delta).toFixed(2)
        : "$"+total.toFixed(2)}</strong>
    </section>
  );
  return (
    <section className="pa-gallery" aria-label={estimate?"Price estimate":"Review selected printings"}>
      {picks.map((p, i) => (
        <div key={i} className="pa-choice">
          {p.id && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              referrerPolicy="no-referrer"
              width="58"
              alt={p.printedTitle || p.name}
              src={"https://cards.scryfall.io/small/front/" + p.id[0] + "/" + p.id[1] + "/" + p.id + ".jpg"}
            />
          )}
          <div>
            <strong>
              {tool.from==="saved"?"★ Saved":"#"+tool.cards[i]} · {p.printedTitle || p.name}
            </strong>
            <div>
              {[
                p.set?.toUpperCase() || p.setName,
                p.number && "#" + p.number,
                ready.quote.items[i].condition
                  ?.toLowerCase()
                  .includes(ready.quote.items[i].finish?.toLowerCase() || "")
                  ? undefined
                  : ready.quote.items[i].finish,
                ready.quote.items[i].condition,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
            {ready.quote.items[i].quantity} × ${ready.quote.items[i].unitPrice.toFixed(2)}
            {estimate&&<> = ${(ready.quote.items[i].quantity*ready.quote.items[i].unitPrice).toFixed(2)}</>}
          </div>
        </div>
      ))}
      {estimate&&<div role="status">
        <strong>Subtotal · ${total.toFixed(2)}</strong>
        {delta!=null&&limit!=null&&<div>{delta===0?"Exactly on budget":
          "$"+Math.abs(delta).toFixed(2)+(delta>0?" over":" left from")} · ${limit.toFixed(2)} budget</div>}
        <small>Before tax · No items added or held.</small>
      </div>}
      {!estimate&&tool.maxSubtotal != null && <p>Maximum subtotal for these cards · ${tool.maxSubtotal.toFixed(2)}</p>}
      {memory?.snapshot && <p>Preview cart · simulated inventory</p>}
      {tool.type === "resultHold" && <p>Choose Reserve in the cart to confirm pickup.</p>}
      {estimate ? null : !done ? (
        <button className="pa-go" disabled={busy} onClick={confirm} type="button">
          {busy ? "Checking…" : "Add to cart · $" + ready.quote.total.toFixed(2)}
        </button>
      ) : (
        <>
          <p role="status">Added to cart. No order or reservation has been placed.</p>
          {!memory?.snapshot && <CartPanel slug={slug} />}
        </>
      )}
    </section>
  );
}

type Leader = { name: string; reason: string };
type Proposal = {
  hash: string;
  preview?: boolean;
  draft: {
    list: string[];
    lands: number;
    floor: number;
    opening: string[];
    protect?: string[];
    comboChecked?: boolean;
    gamePlan?: { label: string; why: string; count: number; examples: string[] }[];
    support?: { name: string; count: number; partners: string[] }[];
  };
};
function ResultDraft({ slug, action, picks }: { slug: string; action: Action; picks: ResultItem[] }) {
  const rows = action.memory?.rows ?? picks;
  const shown = action.memory?.shown ?? picks.length;
  const initial = action.tool.cards[0];
  const [scope, setScope] = useState<Scope | null>(initial === "all" || initial === "shown" ? initial : null);
  const source = scope === "all" ? rows : scope === "shown" ? rows.slice(0, shown) : picks;
  const originals = uniqueSeeds(source);
  const [seeds, choose] = useState(() => uniqueSeeds(picks));
  const [leaders, setLeaders] = useState<Leader[]>([]);
  const [preferred, select] = useState(action.tool.name || "");
  const [target, aim] = useState(3);
  const [draft, show] = useState<Proposal>();
  const [failure, fail] = useState("");
  const [saving, save] = useState(false);
  const savingNow = useRef(false);
  const saveId = useRef("");
  const [attempt, retry] = useState(0);
  const suggested = useRef<{ seeds: ResultItem[]; choices: Leader[] } | null>(null);
  const tag = action.memory?.tag;
  const route = "deck-editor/around";
  const request = useCallback(
    (args: object) =>
      post(slug, route, { tag, picks: seeds.map(({ name, id }) => ({ name, id })), target, ...args }),
    [slug, seeds, target, tag],
  );
  useEffect(() => {
    let live = true;
    if (!seeds.length || seeds.length > 30) return;
    const timer = setTimeout(async () => {
      try {
        const choices: Leader[] =
          suggested.current?.seeds === seeds ? suggested.current.choices : (await request({})).choices;
        if (!Array.isArray(choices)) throw Error("Commander suggestions are unavailable. Please retry.");
        if (!live) return;
        suggested.current = { seeds, choices };
        setLeaders(choices);
        const name = preferred || choices[0]?.name;
        if (!name) throw Error("No compatible commander. Remove a pick or try a different selection.");
        const preview = await request({ name });
        if (!live) return;
        if (!preview.hash || !Array.isArray(preview.draft?.list))
          throw Error("The draft could not be verified. Please retry.");
        show(preview);
      } catch (e) {
        if (live) fail(message(e));
      }
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [request, preferred, seeds, attempt]);
  const leader = preferred || leaders[0]?.name;
  function reset() {
    show(undefined);
    fail("");
  }
  function changeScope(next: Scope) {
    if (next === scope || saving) return;
    reset();
    setLeaders([]);
    setScope(next);
    choose(uniqueSeeds(next === "shown" ? rows.slice(0, shown) : rows));
    action.onScope?.(next);
  }
  async function saveDraft() {
    if (!draft || savingNow.current) return;
    savingNow.current = true;
    save(true);
    try {
      saveId.current ||= crypto.randomUUID();
      const r = await request({ name: leader, save: draft.hash, requestId: saveId.current });
      if (!r.deckId) throw Error("Couldn’t verify the new deck. Check My decks.");
      window.location.assign(
        "/s/" + encodeURIComponent(slug) + "/decks/" + encodeURIComponent(r.deckId) + "?workshop=1",
      );
    } catch (e) {
      fail(message(e));
      savingNow.current = false;
      save(false);
    }
  }
  return (
    <section className="pa-gallery" aria-label="Build around results">
      <div className="pa-heading">
        <strong>
          {tag ? tag + " artwork" : "Search results"} · {seeds.length} favorites
        </strong>
      </div>
      {scope && shown < rows.length && (
        <div className="pa-tabs" role="group" aria-label="Which matches to build around">
          <button
            type="button"
            disabled={saving}
            aria-pressed={scope === "shown"}
            onClick={() => changeScope("shown")}
          >
            Shown · {shown}
          </button>
          <button
            type="button"
            disabled={saving}
            aria-pressed={scope === "all"}
            onClick={() => changeScope("all")}
          >
            All matches · {rows.length}
          </button>
        </div>
      )}
      <p>One slot per distinct favorite. Remove a pick to rebuild. Your current deck stays unchanged.</p>
      {source.length > originals.length && (
        <p>Duplicate printings share one slot. The first selected artwork is kept.</p>
      )}
      {seeds.length < originals.length && (
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            reset();
            setLeaders([]);
            choose(originals);
          }}
        >
          Restore original picks
        </button>
      )}
      <div className="pa-tabs pa-favorites">
        {seeds.map((p) => (
          <button
            type="button"
            aria-label={"Remove " + (p.printedTitle || p.name)}
            disabled={saving || seeds.length === 1}
            key={p.name}
            onClick={() => {
              reset();
              setLeaders([]);
              choose(seeds.filter((s) => s.name !== p.name));
            }}
          >
            {p.id && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                referrerPolicy="no-referrer"
                loading="lazy"
                alt=""
                src={"https://cards.scryfall.io/small/front/" + p.id[0] + "/" + p.id[1] + "/" + p.id + ".jpg"}
              />
            )}
            <span>{p.printedTitle || p.name}</span> ×
          </button>
        ))}
      </div>
      {seeds.length > 30 ? (
        <p>Choose up to 30 favorites to draft.</p>
      ) : (
        <>
          <div className="pa-tabs pa-build">
            {!!leaders.length && (
              <label>
                Commander{" "}
                <select
                  disabled={saving}
                  value={leader}
                  onChange={(e) => {
                    reset();
                    select(e.target.value);
                  }}
                >
                  {preferred && !leaders.some((c) => c.name === preferred) && <option>{preferred}</option>}
                  {leaders.map((c) => (
                    <option key={c.name}>{c.name}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Target bracket{" "}
              <select
                disabled={saving}
                value={target}
                onChange={(e) => {
                  reset();
                  aim(Number(e.target.value));
                }}
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
          </div>
          {leaders.find((c) => c.name === leader)?.reason}
          {failure ? (
            <p role="alert">
              {failure}{" "}
              <button
                type="button"
                onClick={() => {
                  reset();
                  retry((n) => n + 1);
                }}
              >
                Retry preview
              </button>
            </p>
          ) : draft ? (
            <>
              <details>
                <summary>
                  Review 100 cards · {draft.draft.lands} land options · Estimated bracket floor{" "}
                  {draft.draft.floor}
                </summary>
                <p>{draft.draft.gamePlan?.[0]?.why}</p>
                {!!draft.draft.opening?.length && (
                  <p>
                    <strong>Early plays</strong> · {draft.draft.opening.join(" · ")}
                  </p>
                )}
                {!!draft.draft.protect?.length && (
                  <p>
                    <strong>Keep your board safe</strong> · {draft.draft.protect.join(" · ")}
                  </p>
                )}
                {!!draft.draft.support?.length && (
                  <div>
                    <strong>How the picks fit</strong>
                    {draft.draft.support.map((p) => (
                      <p key={p.name}>
                        {p.name} · {p.partners.length ? p.partners.join(" / ") : "No direct connection found"}
                      </p>
                    ))}
                  </div>
                )}
                {!draft.draft.comboChecked && (
                  <p>Combo coverage is incomplete. Recheck the bracket before play.</p>
                )}
                <div className="pa-decklist">
                  <strong>1 {leader} · Commander</strong>
                  {draft.draft.list.map((name, i) => (
                    <div key={i}>{name}</div>
                  ))}
                </div>
              </details>
              {action.memory?.snapshot || draft.preview ? (
                <p>Preview only · no deck saved</p>
              ) : (
                <button className="pa-go" type="button" disabled={saving} onClick={saveDraft}>
                  {saving ? "Saving…" : "Save as a new deck"}
                </button>
              )}
            </>
          ) : (
            <p role="status">Checking colors and building 100 cards…</p>
          )}
        </>
      )}
    </section>
  );
}
