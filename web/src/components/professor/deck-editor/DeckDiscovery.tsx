"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import {printChoices,choicePrinting} from "@/lib/professor-deck-editor/fit-coach";
import type {FitPrint} from "@/lib/professor-deck-editor/fit-brief";
import {FitCheck, ThemeEditor, type FitTools} from "./FitCheck";
import {assessFit} from "@/lib/professor-deck-editor/fit-assessment";
import { type PrintMap, discoveryQueue, fitLens, themesFor, type Brief, type Swap } from "@/lib/professor-deck-editor/deck-fit";
import { diagnose, jobsOf, type Evidence, type Piece, type Plan, type Target } from "@/lib/professor-deck-editor/workshop";
import { CommanderLandscape } from "./Horizon";
import { useQueueSound } from "./useQueueSound";
import "./discovery.css";

type Props = FitTools & {
  prints:PrintMap; slug:string;
  suggestion?:Brief; preference: Brief|null; changePreference:(b:Brief|null)=>boolean; checkBracket:()=>void;
  data: Evidence; target: Target; locked: string[]; plans: Plan[];
  report: ReturnType<typeof diagnose>; bracket: number | null; disabled: boolean;
  images?: Record<string,string>; summary?: string;
  correct:(c:Piece)=>boolean; protect: (name:string)=>boolean; apply:(p:Swap,printing?:FitPrint)=>boolean; tune:()=>void; deck:()=>void;
  undo?:()=>void; saveError?:string; syncing:boolean;
  owned?: (c:Piece)=>boolean;
};

const kind = (c:Piece) => c.typeLine.split(" // ")[0].split(" — ")[0].replace(/^(Legendary |Basic )/,"");
const value = (n:number|null) => n ?? "—";
const identity = (p:Swap) => JSON.stringify([p.out.key,p.add.oracleId || p.add.name]);

function FactCard({c,src,incoming,onInspect,selected,review}:{c:Piece;src?:string;incoming:boolean;onInspect:(button:HTMLButtonElement)=>void;selected:boolean;review:boolean}){
  const [bad,setBad]=useState(false);
  return <button type="button" className={"dq-card "+(incoming?"dq-in":"dq-out")} onClick={e=>onInspect(e.currentTarget)} aria-label={"Read "+c.name} aria-pressed={selected}>
    <span className="dq-tag">{review?(incoming?"Add to deck":"Move to Cuts"):(incoming?"Suggested":"In your deck")}</span>
    <span className="dq-float">
      <span className="dq-face">
        <span className="dq-backup"><small>{c.manaCost || kind(c)}</small><strong>{c.name}</strong><span>{c.typeLine}</span><span>{c.oracleText}</span></span>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {!bad && <img alt={c.name} src={src||scryfallNamedImageUrl(c.name.split(" // ")[0])} referrerPolicy="no-referrer" onLoad={e=>{e.currentTarget.style.opacity="1"}} onError={()=>setBad(true)}/>}
      </span>
    </span>
    <b>{c.name}</b>
    <span>{kind(c)}{c.land || c.mv==null ? "" : " · MV "+c.mv}</span>
  </button>
}

function Metric({label,from,to}:{label:string;from:number|null;to:number|null}){
  const changed=to!==from;
  return <div><span>{label}</span><b>{value(from)}
    {changed&&<> <span aria-label="to">→</span> <em data-decrease={from!=null&&to!=null&&to<from}>{value(to)}</em></>}
  </b></div>;
}

type Exchange = {swap:Swap;revision:number;fit:number|null;structure:number|null;brief:Brief;images:Props["images"]};

function SwapResult({exchange,props,saved}:{exchange:Exchange;props:Props;saved:boolean}){
  const {swap}=exchange;
  const after=fitLens(props.data.cards,exchange.brief,props.prints).read(props.data.cards);
  return <div className="dq-story" role="status">
      <span className="dq-caption">{saved?"In your deck":"Saving swap…"}</span>
      <h2>{swap.add.name}</h2>
      <p>{saved?swap.out.name+" moved to Cuts.":"Replacing "+swap.out.name+"."}</p>
      {saved&&<div className="dq-metrics">
        {exchange.brief.mode!=="performance"&&<Metric label="Theme matches" from={exchange.fit} to={after.direct}/>}
        <Metric label="Structure" from={exchange.structure} to={props.report.score}/>
      </div>}
    </div>;
}

import { ManaChange } from "./ManaChange";
function Comparison({p,lens,props,review,exchange,saved,printing,usePrint,togglePrint}:{printing?:FitPrint;usePrint:boolean;togglePrint:(on:boolean)=>void;p:Swap;lens:ReturnType<typeof fitLens>;props:Props;review:boolean;exchange:Exchange|null;saved:boolean}){
  const {data,report,target,owned}=props;
  const images=exchange?exchange.images:props.images;
  const next=useMemo(()=>exchange?data.cards:[...data.cards.filter(c=>c.key!==p.out.key),p.add],[data.cards,p,exchange]);
  const after=useMemo(()=>exchange?report:diagnose(next,target,data.pairs),[next,target,data.pairs,exchange,report]);
  const nextLens=useMemo(()=>{
    if(!printing||!usePrint||exchange)return lens;
    const preview=Object.assign(new Map(props.prints),{chosen:new Map(props.prints.chosen),options:props.prints.options,partial:props.prints.partial,shown:props.prints.shown});
    preview.set(p.add.name,printing.set);
    preview.chosen.set(p.add.name,choicePrinting(printing));
    return fitLens(data.cards,props.preference??props.suggestion??themesFor(data.cards).initial,preview);
  },[props.prints,printing,usePrint,exchange,lens,data.cards,props.preference,props.suggestion,p.add.name]);
  const beforeFit=lens.read(data.cards), afterFit=nextLens.read(next);
  const links=(d:typeof report,c:Piece)=>d.links.filter(l=>l.from===c.name||l.to===c.name);
  const oldLinks=links(report,p.out),newLinks=links(after,p.add);
  const pair=newLinks.find(l=>data.cards.some(c=>c.isCommander && (l.to===c.name||l.from===c.name)))??newLinks[0];
  const [inspect,setInspect]=useState<Piece|null>(null);
  const story=useRef<HTMLDivElement>(null);
  const lastCard=useRef<HTMLButtonElement|null>(null);
  const read=(c:Piece,button:HTMLButtonElement)=>{
    if(inspect===c){back();return}
    lastCard.current=button;
    setInspect(c);
  };
  function back(){
    setInspect(null);
    lastCard.current?.focus({preventScroll:true});
    story.current?.closest("dialog")?.scrollTo({top:0,behavior:"auto"});
  }
  useEffect(()=>{
    if(!inspect)return;
    story.current?.focus({preventScroll:true});
    if(window.matchMedia("(max-width: 840px)").matches)
      story.current?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  },[inspect]);
  const changes=after.groups.flatMap((g,i)=>g.total!==report.groups[i].total?[{name:g.job,from:report.groups[i].total,to:g.total}]:[]);

  const detail = (c:Piece) => c.oracleText.replace(/\s*\([^()]*\)/g,"").split("\n").filter(t=>!/^(\([^)]*\)|Flying|Trample|Haste|Vigilance)$/i.test(t.trim())).find(t=>t.trim())||c.oracleText||c.typeLine;
  const role=jobsOf(p.out).filter(job=>!detail(p.out).toLowerCase().startsWith(job.toLowerCase()+" ")).join(" and ");
  const themeGain=(lens.grade(p.add)??0)>(lens.grade(p.out)??0);
  const lead=themeGain ? "Add "+p.add.name+" to the plan" :
    changes.some(c=>c.to>c.from) ? "More "+changes.find(c=>c.to>c.from)!.name.toLowerCase()+" for your deck" :
    pair ? "Connect with "+(pair.from===p.add.name?pair.to:pair.from) :
    (p.out.mv??0)>(p.add.mv??99) ? "Lower your mana curve" : "Try a different role";
  const newRisk=after.conflicts.filter(m=>!report.conflicts.includes(m));
  const changeMetric=changes.find(c=>c.to>c.from)??changes[0]??{name:"Deck links",from:report.links.length,to:after.links.length};
  return <>
    <div className="dq-gallery" data-reading={!!inspect || review} data-review={review} inert={!!exchange}>
      <FactCard c={p.out} src={images?.[p.out.name]} incoming={false} onInspect={button=>read(p.out,button)} selected={inspect===p.out} review={review}/>
      <span aria-hidden className="dq-arrow">→</span>
      <FactCard c={p.add} src={printing?.image||images?.[p.add.name]} incoming onInspect={button=>read(p.add,button)} selected={inspect===p.add} review={review}/>
    </div>
    {exchange?<SwapResult props={props} exchange={exchange} saved={saved}/>:<div className="dq-story" ref={story} tabIndex={-1} aria-label={inspect?.name}>
      {inspect ? <>
        <button className="dq-sub" type="button" onClick={back}>← Back to comparison</button>
        <h2>{inspect.name}</h2><b>{inspect.typeLine} · {inspect.manaCost || "No mana cost"}</b>
        <p className="dq-oracle">{inspect.oracleText || "No printed rules text."}</p>
      </> : <>
        <span className="dq-caption">{review?"Confirm one change":"The Professor’s pick"}</span>
        <h2>{lead}</h2>
        <div className="dq-metrics">
          {props.preference?.mode==="performance"?<Metric label="Play" from={assessFit(data.cards,lens,report,true).summary.play} to={assessFit(next,nextLens,after,true).summary.play}/>:props.preference?<Metric label={beforeFit.unresolved||afterFit.unresolved?"Fit so far":"Fit Check"} from={assessFit(data.cards,lens,report,true).summary.provisional} to={assessFit(next,nextLens,after,true).summary.provisional}/>:<Metric label="Theme matches" from={beforeFit.direct} to={afterFit.direct}/>}
          <Metric label={changeMetric.name} from={changeMetric.from} to={changeMetric.to}/>
          <Metric label="Structure" from={report.score} to={after.score}/>
        </div>
        <div className="dq-reason">
          <strong>What you give up</strong>
          <p>{role && role+" · "}{detail(p.out)}{!p.out.land&&!p.add.land&&p.add.mv!=null&&p.out.mv!=null&&p.add.mv>p.out.mv?" Mana value rises by "+(p.add.mv-p.out.mv)+".":""}</p>
          <strong>What you gain</strong>
          <p>{detail(p.add)}</p>
          {pair && <p>{pair.from} → {pair.to}. {pair.reason}</p>}
        </div>
        {printing&&<label className="dq-print"><input type="checkbox" checked={usePrint} onChange={e=>togglePrint(e.target.checked)}/>
          <span>Use {printing.set} #{printing.number}{printing.artist?" · "+printing.artist:""}<small>{printing.visualMatch&&!printing.tagged?"Visual estimate · "+(printing.vision?.motif||printing.vision?.style||printing.vision?.palette||"Review the illustration"):printing.art?"Tagged artwork":printing.edition?"Matches your edition":"Matches your illustrator"} · No purchase</small></span>
        </label>}
        {review && !exchange && <ManaChange cards={data.cards} plans={[p]}/>}
        {review && <p role="status">{p.out.name} moves to Cuts. {p.add.name} {p.add.bench?"moves from your bench":"joins the deck"}. You can undo this edit.</p>}
        {newRisk.map(s=><p key={s} className="dq-warning">{s}</p>)}
        {after.floor>report.floor&&<p className="dq-warning">Bracket floor rises from {report.floor} to {after.floor}. Review table fit.</p>}
        <details><summary>Why this swap{owned?.(p.add)?" · In your binder":""}</summary>
          <p>{p.reason}</p>
          <p>{p.out.name} has {oldLinks.length} inferred links here. {p.add.name} would have {newLinks.length}. The scores describe the list, not your chances of winning.</p>
          {props.preference?.mode!=="performance"&&<p>{props.preference?"Your theme":"Suggested theme"} · {lens.label||"No theme yet"}. {beforeFit.direct} of {beforeFit.total} direct matches become {afterFit.direct} of {afterFit.total}.</p>}
        </details>
      </>}

    </div>}
  </>
}

export function DeckDiscovery(props:Props){
  const {data,report,bracket,disabled,images,plans,locked}=props;
  const {initial,why}=useMemo(()=>themesFor(data.cards),[data.cards]);
  const brief=props.preference??props.suggestion??initial;
  const lens=useMemo(()=>fitLens(data.cards,brief,props.prints),[data.cards,brief,props.prints]);
  const fit=lens.read(data.cards);
  const [editing,edit]=useState(false);
  const [open,openQueue]=useState(false),[reviewKey,setReviewKey]=useState("");
  const [message,tell]=useState("");
  const [visited,visit]=useState<string[]>([]);
  const dialog=useRef<HTMLDialogElement>(null);
  // Don't offer to cut a sole enabler of multiple themed spells in a
  // casual swap. The player can still choose that change in the editor.
  const reviewFit=useMemo(()=>assessFit(data.cards,lens,report,true),[data.cards,lens,report]);
  const queue=useMemo(()=>discoveryQueue(data.cards,plans,brief,
    [...locked,...(brief.mode==="performance"?[]:reviewFit.fragile.map(a=>a.card.name))],props.prints,props.target,data.pairs),[data.cards,data.pairs,plans,brief,locked,props.prints,reviewFit,props.target]);
  const [accepted,accept]=useState<string[]>([]);
  const [exchange,setExchange]=useState<Exchange|null>(null);
  const {play,enabled,unavailable,toggle}=useQueueSound();
  const [lastSwap,setLastSwap]=useState<{id:string;name:string;revision:number}|null>(null);
  const [feedback,reportAction]=useState("");
  const [reverse,setReverse]=useState(false);
  const applied=accepted.filter(name=>data.cards.some(c=>c.name===name));
  const undoable=lastSwap && props.undo && lastSwap.revision===data.revision && applied.includes(lastSwap.name);
  const [limit,setLimit]=useState(12);
  const available=queue.filter(c=>!accepted.includes(c.out.name));
  const candidates=available.filter(c=>!visited.includes(identity(c))).slice(0,Math.max(0,limit-visited.length));
  const current=candidates[0];
  const printing=current&&!current.add.bench?printChoices(current.add,props.prints)[0]:undefined;
  const [opted,setOpted]=useState("");
  const printKey=printing&&current?identity(current)+printing.id:"";
  const usePrint=!!printKey&&printKey===opted;
  const previous=visited.slice().reverse().find(id=>available.some(c=>identity(c)===id));
  const restart=()=>{setOpted("");visit([]);accept([]);setLimit(queue.length);tell("");confirm(false);setLastSwap(null);reportAction("");setReverse(false)};
  const [notice,note]=useState("");
  const leaders=data.cards.filter(c=>c.isCommander).map(c=>{
    const pick=props.prints.chosen?.get(c.name);
    return {name:c.name,oracleId:c.oracleId||undefined,
      id:pick?.scryfallId??props.prints.shown?.get(c.name),set:pick?.setCode,number:pick?.collectorNumber};
  });
  const commander=leaders.map(c=>c.name).join(" & ");
  const hint=[initial.title,why].filter(Boolean).join(". ");
  // ThemeEditor cancels its request on unmount. Replacing the source
  // artwork or the theme must also retire its draft and sample images.
  const editorKey=JSON.stringify([props.slug,leaders,hint,brief,props.target]);
  const tentative=(!props.preference||reviewFit.summary.score==null)&&reviewFit.summary.provisional!=null;
  const score=disabled?null:reviewFit.summary.provisional;
  const moved = (p:Swap)=>{visit(v=>[...v,identity(p)]);confirm(false);tell("");setReverse(false)};
  const goBack=()=>{
    play("back");
    setReverse(true);reportAction("");tell("");
    visit(v=>v.filter(key=>key!==previous));
  };
  const keep=(p:Swap)=>{
    play("pick");
    const persisted=props.protect(p.out.name);
    reportAction("Protected "+p.out.name+(persisted?"":" for this visit"));
    moved(p);
  };
  const undoSwap=()=>{
    if(!lastSwap||!undoable||disabled)return;
    play("back");
    props.undo?.();
    setReverse(true);confirm(false);reportAction("");tell("");
    visit(v=>v.filter(key=>key!==lastSwap.id));
    accept(v=>v.filter(name=>name!==lastSwap.name));
    setLastSwap(null);
  };
  const id=current?identity(current):"";
  const approvalKey=id+"@"+data.revision;
  const review=!!current&&reviewKey===approvalKey;
  function confirm(on:boolean){setReviewKey(on?approvalKey:"")}
  const shown=exchange?.swap??current;
  // The editor is optimistic. Wait for both the saved revision and its new
  // analysis before advancing the queue or celebrating a successful swap.
  const saved=!!exchange && !props.syncing && !props.saveError && exchange.revision===data.revision &&
    data.cards.some(c=>c.name===exchange.swap.add.name) &&
    !data.cards.some(c=>c.name===exchange.swap.out.name);
  useEffect(()=>{
    if(!exchange || (props.syncing&&!props.saveError))return;
    // Synchronize the receipt with the rendered, server-confirmed revision.
    const frame=window.requestAnimationFrame(()=>{
      if(!saved){
        tell(props.saveError||"The deck changed. Review the current cards before trying again.");
        setExchange(null);
        return;
      }
      const {swap,revision}=exchange;
      setLastSwap({id:identity(swap),name:swap.add.name,revision});
      accept(old=>old.includes(swap.add.name)?old:[...old,swap.add.name]);
      visit(old=>old.includes(identity(swap))?old:[...old,identity(swap)]);
      if(!open)setExchange(null);
      else play("save");
    });
    return ()=>window.cancelAnimationFrame(frame);
  },[exchange,props.syncing,props.saveError,saved,open,play]);
  useEffect(()=>{
    if(!saved||!open)return;
    const timer=window.setTimeout(()=>setExchange(null),window.matchMedia("(prefers-reduced-motion: reduce)").matches?80:1280);
    return ()=>window.clearTimeout(timer);
  },[saved,open]);
  useEffect(()=>{dialog.current?.scrollTo(0,0)},[id,data.revision]);
  useEffect(()=>{
    if(open && dialog.current && !dialog.current.open)dialog.current.showModal();
    if(!open)dialog.current?.close();
  },[open]);
  const save=(v:Brief|null)=>{
    if(!props.changePreference(v)){note("Could not save this theme.");return} edit(false);restart();setLimit(12);note("");
  };
  const start=()=>{if(!current||!visited.length)restart();tell("");confirm(false);openQueue(true)};
  const commit=()=>{
    if(!current||disabled||exchange)return;
    if(!review){play("pick");confirm(true);dialog.current?.scrollTo(0,0);return}
    if(props.apply(current,usePrint?printing:undefined)){
      setOpted("");
      setExchange({swap:current,revision:data.revision+1,fit:fit.direct,structure:report.score,brief,images});
      dialog.current?.scrollTo(0,0);
      reportAction("");tell("");confirm(false);setReverse(false);
    }
    else tell("This change couldn’t be applied. Refresh the list and review again.");
  };
  return <div className="dq">
    <section className="dq-hero">
      <CommanderLandscape key={commander} name={data.cards.find(c=>c.isCommander)?.name??commander} printing={images?.[commander]}/>
      <div className="dq-copy">
        <span className="dq-caption">Deck report</span>
        <h2>{commander}</h2>
        <div className="dq-marks">
          <div><span>{brief.mode==="performance"?"Play":tentative?(props.preference?"Fit so far":"Fit preview"):"Fit Check"}</span><strong key={score} aria-live="polite">{value(brief.mode==="performance"?reviewFit.summary.play:score)}<small>{score!=null||brief.mode==="performance"?"/100":""}</small></strong></div>
          <div><span>Structure</span><strong>{value(report.score)}</strong></div>
          <div><span>Bracket</span><button type="button" aria-label="Review bracket" className="dq-bracket" onClick={props.checkBracket}>{bracket??"Check"}</button></div>
        </div>
        <p>{brief.mode==="performance"?"Play to win · Theme scoring is off.":lens.active?<><b>{lens.label}</b> · {reviewFit.summary.matched} of {reviewFit.summary.distinct} distinct cards match directly. Scored for Bracket {props.target}.{fit.illustrated>0&&<> {fit.illustrated} {fit.illustrated===1?"has":"have"} tagged art.</>}{props.preference?.selectedOnly&&" Only chosen printings earn art or edition credit."}</>:"Choose the story you want your deck to tell."}</p>
        {props.lookup.pending?<p role="status">Checking selected printings…</p>:!!props.preference&&!!fit.unresolved&&<p>{fit.unresolved} card slots still need a printing or art check. {props.preference&&!props.preference.selectedOnly&&!props.lookup.partial&&<button className="dq-link" type="button" disabled={props.syncing||disabled} onClick={()=>save({...brief,selectedOnly:true})}>Score unchosen prints without art or edition credit</button>}</p>}
        {fit.total!==100&&<p>{fit.total} cards · {fit.total>100?"Remove":"Add"} {Math.abs(100-fit.total)} to score your list.</p>}
        <button className="dq-link" type="button" aria-expanded={editing} onClick={()=>edit(!editing)}>{props.preference?"Edit theme":"Choose your own theme"}</button>
      </div>
    </section>
    {data.cards.filter(c=>c.unknown).map(c=><div className="fc-table" key={c.key}>
      <b>Check the card or printing for {c.name}</b>
      <p>{c.correction?"One playable paper match. Move the original entry to Cuts and add the matching card?":"No unique catalog match. Verify the card before scoring."}</p>
      {c.correction&&<button className="dq-sub" type="button" disabled={props.syncing||locked.includes(c.name)}
        onClick={()=>{if(!props.correct(c))note("Couldn’t apply this correction. Check the list before retrying.")}}>Replace with {c.correction.name}</button>}
    </div>)}
    {editing&&<ThemeEditor key={editorKey} leaders={leaders} hint={hint} slug={props.slug} commander={commander} initial={{...brief,table:props.target}} save={save} syncing={props.syncing} cancel={()=>edit(false)}/>}
    <FitCheck apply={save} confirmed={!!props.preference} readArt={()=>{
      edit(true);
      requestAnimationFrame(()=>{
        const button=document.querySelector<HTMLButtonElement>(".fc-editor [data-interpret]");
        button?.scrollIntoView({block:"center"});button?.click();
      });
    }} reading={props.preference?undefined:props.suggestion?"The Professor suggested this theme during the build. Check it against the current cards.":why} review={reviewFit} lookup={props.lookup} choosePrint={props.choosePrint} brief={brief}
      locked={locked} protect={props.protect} disabled={props.syncing||props.lookup.pending}/>
    {props.saveError&&<p role="alert">{props.saveError}</p>}
    {notice&&<p role="status">{notice}</p>}
    <section className="dq-launch">
      {!disabled && candidates.length>0 && <div aria-hidden="true" className="dq-hand">
        {candidates.slice(0,3).reverse().map(({add})=>
          // eslint-disable-next-line @next/next/no-img-element
          <img key={add.name} alt="" referrerPolicy="no-referrer" loading="lazy" src={images?.[add.name]||scryfallNamedImageUrl(add.name.split(" // ")[0])} onError={e=>{e.currentTarget.hidden=true}}/>
        )}
      </div>}
      <div className="dq-invite"><h3>Swap queue</h3>
        <p>{disabled?"Finish checking this list to review swaps.":queue.length?"Compare one swap at a time. Keep the cards you love.":"No eligible swaps under your current limits."}</p>
      </div>
      <button type="button" disabled={disabled} className="dq-go" onClick={queue.length?start:props.tune}>
        {queue.length ? (current?"Explore "+candidates.length+" swap"+(candidates.length===1?"":"s"):"Review again") : "Open Tune"} <span aria-hidden>→</span>
      </button>
    </section>
    {props.summary && <p className="dq-summary">{props.summary}</p>}
    <dialog ref={dialog} className="dq-dialog" aria-label="Swap queue" onClose={()=>{openQueue(false);confirm(false)}}>
      {open&&<>
        <div className="dq-top"><strong>Swap queue</strong><span aria-live="polite">{disabled?"Updating…":candidates.length+" remaining"}</span>
          <div className="dq-progress" aria-hidden style={{transform:"scaleX("+(current?visited.length/(visited.length+candidates.length):1)+")"}}/>
          {!unavailable&&<button className="dq-audio" type="button" aria-label="Swap sounds" title={enabled?"Mute swap sounds":"Enable swap sounds"} aria-pressed={enabled} onClick={toggle}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9h4l5-4v14l-5-4H3Z"/>
              <path d={enabled?"M16 8q4 4 0 8M19 5q7 7 0 14":"M16 10l5 5m0-5-5 5"}/>
            </svg>
          </button>}
          <button type="button" aria-label="Close swap queue" className="dq-close" onClick={()=>openQueue(false)}>×</button></div>
        {disabled&&!exchange?<div className="dq-done" role="status">{props.saveError||"Checking your updated deck…"}<p>Close the queue to review any outstanding checks.</p></div>:
          shown?<div key={identity(shown)} className={exchange?"dq-body dq-exchange":"dq-body"} data-saved={saved} data-reverse={reverse}>
            <Comparison key={review||exchange?"review":"preview"} printing={exchange?undefined:printing} usePrint={usePrint} togglePrint={on=>setOpted(on?printKey:"")} p={shown} props={props} lens={lens} review={review||!!exchange} exchange={exchange} saved={saved}/>
          </div>:
          <div className="dq-done"><h2>Queue complete</h2><p>{applied.length?"Added to your deck · "+applied.join(", "):"Your list is unchanged."}</p></div>}
        <div className="dq-foot">
          {exchange?<button type="button" className="dq-sub" disabled={!saved} onClick={()=>setExchange(null)}>{saved?(current?"Next swap":"Finish"):"Saving…"}</button>:<>
          {!disabled&&(message||props.saveError||feedback||undoable)&&<div className="dq-feedback" role="status">
            <span>{message||props.saveError||feedback||("Added "+lastSwap?.name)}</span>
            {undoable&&!review&&!feedback&&<button type="button" onClick={undoSwap}>Undo swap</button>}
          </div>}
          {!disabled&&current&&<>
            {review ? <button className="dq-sub" type="button" onClick={()=>confirm(false)}>Cancel</button> : <>
              <button className="dq-sub" type="button" disabled={!previous} onClick={goBack}>Previous</button>
              <button className="dq-sub" type="button" title="Protect this card from future cuts" onClick={()=>keep(current)}>Protect card</button>
              <button className="dq-sub" type="button" onClick={()=>{play("pick");reportAction("");moved(current)}}>Skip</button>
            </>}
            <button type="button" className="dq-go" onClick={commit}>{review?"Apply swap":"Review swap"} <span aria-hidden>→</span></button>
          </>}
          {!disabled&&!current&&<>{previous&&<button className="dq-sub" type="button" onClick={goBack}>Previous</button>}<button className="dq-sub" type="button" disabled={!queue.length} onClick={restart}>Start over</button>
            <button className="dq-go" type="button" onClick={()=>{openQueue(false);props.deck()}}>View deck</button></>}
          </>}
        </div>
      </>}
    </dialog>
  </div>
}
