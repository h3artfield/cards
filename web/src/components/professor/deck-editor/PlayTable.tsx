"use client";

import { useEffect, useLayoutEffect, useImperativeHandle, useRef, useState, type DragEvent, type Ref, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { scryfallNamedImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import {
  isAllowedSinglesParentOrigin,
  isEmbeddedSinglesFrame,
  postToSinglesParent,
  TGL_SINGLES_SOURCE,
  type TglSinglesInboundMessage,
} from "@/lib/store-inventory/singles-embed-bridge";
import "./play-table.css";

import {describeHand, type PracticeHand} from "@/lib/professor-deck-editor/hand-mentor";
import {draw, makeCard, moveCard, record, reorderHand, shuffle, startTable, undo,
  type Table, type TableCard, type Zone, type Spot} from "@/lib/professor-deck-editor/practice-table";
import {HandCoach} from "./ReportWatch";

const names:Record<Zone,string>={library:"Library",command:"Command",hand:"Hand",battlefield:"Battlefield",graveyard:"Graveyard",exile:"Exile"};
const targets={p:"battlefield",h:"hand",g:"graveyard",x:"exile",c:"command",l:"library"} as const;
const hints=[["P","Play"],["T","Tap / untap"],["F","Flip"],["+ −","Counters"],["G","Graveyard"],["H","Hand"],["X","Exile"],["C","Command"],["L / B","Top / bottom"],["D","Draw"],["N","Next turn"],["S","Shuffle"],["Z","Undo"]];
const hidden=(c:TableCard)=>c.zone==="library"||c.faceDown;
const label=(c:TableCard)=>hidden(c)?"Face-down card":c.piece.name;
const limit=(v:number,max:number)=>Math.max(0,Math.min(v,max));

function Art({card,images}:{card:TableCard;images?:Record<string,string>}){
  const [failed,setFailed]=useState("");
  if(hidden(card))return <img className="pt-back" src="/mtgback.jpeg" alt="Face-down card" draggable={false}/>;
  const name=card.piece.name;
  const src=images?.[name]||images?.[name.toLowerCase()]||scryfallNamedImageUrl(name);
  if(failed===src||card.piece.typeLine==="Token")return <span className="pt-fallback"><small>{card.token?"Token":card.piece.typeLine}</small><strong>{name}</strong><span>{card.piece.oracleText}</span></span>;
  return <img src={src} alt={name} draggable={false} onError={()=>setFailed(src)}/>;
}

export function PlayTable({opening,commanders,images,onClose,redeal,selectBottom,readHand}:{
  opening:PracticeHand;commanders:Piece[];images?:Record<string,string>;onClose:()=>void;
  redeal:(mulligans?:number)=>void;selectBottom:(indices:number[])=>void;
  readHand?:Ref<()=>PracticeHand|null>;
}){
  const [history,setHistory]=useState(()=>({now:startTable(opening.held,opening.library,commanders),past:[] as Table[]}));
  const {now:table,past}=history;
  const {cards,life,turn,lands,started}=table;
  const [menu,setMenu]=useState<{id:string;x:number;y:number}|null>(null);
  const [hover,setHover]=useState<{id:string;x:number;top:number;bottom:number}|null>(null);
  const [panel,setPanel]=useState<Zone|"help"|"coach"|"restart"|null>(null);
  const [search,find]=useState("");
  const [drag,setDrag]=useState<string|null>(null);
  const serial=useRef(0);
  const menuRef=useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDialogElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const rowRef=useRef<HTMLDivElement>(null);
  const lastHandSize=useRef(opening.held.length);
  const embedSlice = useRef<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    const embedded = isEmbeddedSinglesFrame();
    const fit = () => {
      const slice = embedSlice.current;
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      // On thegamelodge.store the deck sits in an iframe as tall as the page.
      // window.innerHeight is that full iframe, so the hand lands far below the
      // screen. The store page reports the slice that is actually visible.
      const top = slice ? slice.top : (viewport?.offsetTop ?? 0);
      const height = slice ? slice.height : embedded ? 0 : (viewport?.height ?? window.innerHeight);
      node.style.setProperty("top", `${top}px`, "important");
      node.style.setProperty("left", `${slice ? 0 : (viewport?.offsetLeft ?? 0)}px`, "important");
      node.style.setProperty("width", `${width}px`, "important");
      node.style.setProperty("height", `${height}px`, "important");
      node.style.setProperty("max-width", `${width}px`, "important");
      node.style.setProperty("max-height", `${height}px`, "important");
      node.style.setProperty("--table-h",height+"px");
      node.style.setProperty("--table-w",width+"px");
      node.style.visibility = embedded && !slice ? "hidden" : "visible";
    };
    const onMessage = (event: MessageEvent) => {
      if (!isAllowedSinglesParentOrigin(event.origin)) return;
      const message = event.data as TglSinglesInboundMessage | null;
      if (!message || message.source !== TGL_SINGLES_SOURCE || message.type !== "viewport") return;
      if (!Number.isFinite(message.top) || !Number.isFinite(message.height) || message.height < 120) return;
      embedSlice.current = { top: message.top, height: message.height };
      fit();
    };
    if (embedded) {
      window.addEventListener("message", onMessage);
      postToSinglesParent({ source: TGL_SINGLES_SOURCE, type: "ready" });
    }
    fit();
    if (!node.open) node.showModal();
    const root = document.documentElement;
    const body = document.body;
    const previousRoot = root.style.overflow;
    const previousBody = body.style.overflow;
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    const viewport = window.visualViewport;
    window.addEventListener("resize", fit);
    viewport?.addEventListener("resize", fit);
    viewport?.addEventListener("scroll", fit);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("resize", fit);
      viewport?.removeEventListener("resize", fit);
      viewport?.removeEventListener("scroll", fit);
      root.style.overflow = previousRoot;
      body.style.overflow = previousBody;
      if (node.open) node.close();
    };
  }, []);

  const inZone=(zone:Zone)=>cards.filter(c=>c.zone===zone);
  const held=inZone("hand"),library=inZone("library"),field=inZone("battlefield");
  useLayoutEffect(()=>{
    const row=rowRef.current;
    if(row && held.length>lastHandSize.current)row.scrollLeft=row.scrollWidth;
    lastHandSize.current=held.length;
  },[held.length]);
  const owe=started?0:Math.max(0,opening.mulligans-1);
  const choosing=owe>0;
  const hand:PracticeHand=started?{...opening,held:held.map(c=>c.piece),kept:true,bottom:[],library:library.map(c=>c.piece)}:opening;
  useImperativeHandle(readHand,()=>()=>hand);
  const selected=menu?cards.find(c=>c.id===menu.id):null;
  const hovered=hover?cards.find(c=>c.id===hover.id):null;
  const preview=hovered && !drag && !menu && !panel && !hidden(hovered) ? hovered : null;
  const shown=panel && panel in names?panel as Zone:null;
  const matches=shown?inZone(shown).filter(c=> (shown==="library"?c.piece.name:label(c)).toLowerCase().includes(search.trim().toLowerCase())):[];
  if(shown==="library")matches.sort((a,b)=>a.piece.name.localeCompare(b.piece.name));
  else matches.reverse();

  function dismiss(){
    setMenu(null);setPanel(null);setHover(null);setDrag(null);find("");
  }
  function openPanel(next:typeof panel){dismiss();setPanel(next)}
  function commit(next:Table){
    setHistory(record(history,next));dismiss();
  }
  function back(){setHistory(undo(history));dismiss()}
  function change(c:TableCard,patch:Partial<TableCard>){
    setHistory(record(history,{...table,started:true,message:"",cards:cards.map(row=>row===c?{...row,...patch}:row)}));
    setMenu(null);
  }
  function keep(){
    if(opening.bottom.length!==owe)return;
    const ids=opening.bottom.map(i=>"hand"+i);
    const bottom=ids.map(id=>held.find(c=>c.id===id)!);
    setHistory({now:{...table,started:true,cards:[...cards.filter(c=>!ids.includes(c.id)),...bottom.map(c=>makeCard(c.piece,"library",c.id))],
      message:"Kept "+(7-owe)+" cards"},past:[]});
    dismiss();
  }
  function spot(land:boolean,point?:Spot,offset=0):Spot{
    const el=fieldRef.current!;
    const box=el.getBoundingClientRect();
    const w=el.querySelector(".pt-card")?.clientWidth??el.querySelector(".pt-measure")!.clientWidth;
    const dx=Math.max(1,box.width-w),dy=Math.max(1,box.height-w*1.4);
    const cols=Math.max(2,Math.floor((box.width-12)/(w+10)));
    // Fill gaps left by removed permanents before overlapping another row.
    let n=0;
    if(!point){
      let skip=offset;
      for(;n<cols*6;n++){
        const left=12+(n%cols)*(dx-24)/(cols-1);
        const top=12+(Math.floor(n/cols)*38)%Math.max(50,dy*.53);
        if(field.some(c=>Math.abs((c.x??0)*dx/100-left)<w*.75 &&
          Math.abs((c.y??0)*dy/100-(land?dy-top:top))<32))continue;
        if(!skip--)break;
      }
    }
    const x=point?point.x-box.left-w/2:12+(n%cols)*(dx-24)/(cols-1);
    const row=((Math.floor(n/cols)*38)%Math.max(50,dy*.53))+12;
    const y=point?point.y-box.top-w*.7:land?dy-row:row;
    return {x:100*limit(x/dx,1),y:100*limit(y/dy,1)};
  }
  function move(c:TableCard,zone:Zone,point?:Spot,bottom=false){
    if(choosing)return;
    const next=moveCard(table,c.id,zone,zone==="battlefield"?spot(c.piece.land,point):undefined,bottom);
    commit(shown==="library"&&zone!=="library"?{...shuffle(next),message:"Found "+c.piece.name+" · Library shuffled"}:next);
  }
  function token(source?:TableCard,many=false){
    const count=many?limit(Math.floor(Number(window.prompt("How many copies?","2"))),20):1;
    if(!count)return;
    const name=source?.piece.name??window.prompt("Token name","Treasure")?.trim();
    if(!name)return;
    const piece:Piece=source?.piece??{name,key:name,oracleId:"",typeLine:"Token",oracleText:"",mv:null,quantity:1,roles:[],isCommander:false,land:false};
    const copies=Array.from({length:count},(_,i)=>({
      ...makeCard(piece,"battlefield","copy-"+(++serial.current)),token:true,...spot(piece.land,undefined,i)
    }));
    commit({...table,started:true,cards:[...cards,...copies],message:count+" × "+name});
  }
  function pointAt(c:TableCard,node:HTMLElement){
    if(drag||panel||menu||c.zone==='library'){setHover(null);return}
    const rect=node.getBoundingClientRect(),root=frameRef.current!.getBoundingClientRect();
    setHover({id:c.id,x:rect.left+rect.width/2-root.left,top:rect.top-root.top,bottom:root.bottom-rect.top});
  }
  function actions(c:TableCard,node:HTMLElement){
    const box=node.getBoundingClientRect(),root=frameRef.current!.getBoundingClientRect();
    setHover(null);
    setMenu({id:c.id,x:box.left+box.width/2-root.left,y:box.top+box.height/2-root.top});
  }
  useLayoutEffect(()=>{
    const node=menuRef.current,root=frameRef.current;
    if(!node||!root||!menu)return;
    const position=()=>{
      node.style.left=10+limit(menu.x-10,root.clientWidth-node.offsetWidth-20)+"px";
      node.style.top=10+limit(menu.y-node.offsetHeight/2-10,root.clientHeight-node.offsetHeight-20)+"px";
    };
    position();
    const observer=new ResizeObserver(position);
    observer.observe(root);observer.observe(node);
    node.querySelector("button")?.focus({preventScroll:true});
    return ()=>observer.disconnect();
  },[menu]);
  function select(c:TableCard){
    const index=Number(c.id.slice(4));
    const ids=opening.bottom;
    if(ids.includes(index))selectBottom(ids.filter(i=>i!==index));
    else if(ids.length<owe)selectBottom([...ids,index]);
  }
  function hotkey(e:KeyboardEvent){
    if(e.defaultPrevented||e.isComposing||e.altKey||e.metaKey||e.ctrlKey&&e.key.toLowerCase()!=="z"||
        (e.target instanceof HTMLElement&&e.target.closest("input,textarea,select,[contenteditable]")&&e.key!=="Escape"))return;
    const k=e.key.toLowerCase();
    if(k==="escape"){
      e.preventDefault();e.stopPropagation();
      if(menu)setMenu(null);else if(panel||drag)dismiss();else onClose();
      return;
    }
    if(drag||e.repeat)return;
    const focus=document.activeElement;
    const id=focus instanceof HTMLElement && focus.matches(".pt-card:focus-visible")?focus.dataset.uid:null;
    const c=selected??cards.find(row=>row.id===(hover?.id??id));
    if(panel&&!selected)return;
    if(!"p t f g h x c l b d n s z ? + = - _".split(" ").includes(k))return;
    e.preventDefault();e.stopPropagation();
    if(k==="?")return openPanel("help");
    if(choosing)return;
    if(!selected){
      if(k==="d")return commit(draw(table));
      if(k==="n")return commit(draw(table,true));
      if(k==="z")return back();
      if(k==="s"&&library.length)return commit(shuffle(table));
    }
    if(!c||c.zone==="library" && shown!=="library")return;
    if(k==="p"&&c.zone==="battlefield")return;
    if(k in targets)return move(c,targets[k as keyof typeof targets]);
    if(k==="b")return move(c,"library",undefined,true);
    if(c.zone!=="battlefield")return;
    if(k==="t")change(c,{tapped:!c.tapped});
    if(k==="f")change(c,{faceDown:!c.faceDown});
    if(k==="+"||k==="=")change(c,{counters:c.counters+1});
    if((k==="-"||k==="_")&&c.counters)change(c,{counters:c.counters-1});
  }
  useEffect(()=>{
    window.addEventListener("keydown",hotkey,true);
    return ()=>window.removeEventListener("keydown",hotkey,true);
  });
  function drop(e:DragEvent<HTMLElement>,zone:Zone,to?:TableCard){
    e.preventDefault();e.stopPropagation();
    const from=cards.find(c=>c.id===drag);
    setDrag(null);
    if(!from||choosing)return;
    if(zone==="hand"&&to&&from.zone==="hand")commit({...table,cards:reorderHand(table,from.id,to.id).cards});
    else move(from,zone,{x:e.clientX,y:e.clientY});
  }
  function face(c:TableCard,listed=false){
    const onField=c.zone==="battlefield";
    const isHand=c.zone==="hand";
    const locked=choosing&&!isHand;
    const mark=choosing&&isHand?opening.bottom.indexOf(Number(c.id.slice(4))):-1;
    const next=listed&&c.zone==="library"?{...c,zone:"hand" as const}:c;
    const action=(node:HTMLElement)=>{
      if(choosing){if(isHand)select(c);return}
      if(listed||window.matchMedia("(pointer:coarse)").matches)return actions(c,node);
      if(onField)change(c,{tapped:!c.tapped});
      else if(c.zone==="library")commit(draw(table));
      else if(isHand||c.zone==="command")move(c,"battlefield");
      else openPanel(c.zone);
    };
    return <button type="button" key={c.id} className="pt-card" data-uid={c.id}
      data-down={hidden(next)||undefined} data-tapped={c.tapped||undefined}
      aria-label={c.zone==="library"&&!listed?"Draw from library":label(next)+(c.tapped?", tapped":"")+(c.counters?", "+c.counters+" counters":"")}
      aria-pressed={isHand&&choosing?mark>=0:undefined}
      disabled={locked} draggable={!choosing&&!listed}
      style={onField?{"--left":"calc((100% - var(--card-width)) * "+(c.x??0)/100+")",left:"var(--left)",top:"calc((100% - var(--card-width) * 1.4) * "+(c.y??0)/100+")",zIndex:cards.indexOf(c)+1} as CSSProperties:undefined}
      onPointerEnter={e=>{if(e.pointerType!=="touch")pointAt(c,e.currentTarget)}}
      onPointerLeave={()=>setHover(old=>old?.id===c.id?null:old)}
      onFocus={e=>{if(e.currentTarget.matches(":focus-visible"))pointAt(c,e.currentTarget)}}
      onBlur={()=>setHover(old=>old?.id===c.id?null:old)}
      onDragStart={e=>{e.dataTransfer.setData("text/plain","Practice card");e.dataTransfer.effectAllowed="move";setHover(null);setDrag(c.id)}}
      onDragEnd={()=>setDrag(null)}
      onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,c.zone,c)}
      onContextMenu={e=>{e.preventDefault();if(!choosing)actions(c,e.currentTarget)}}
      onClick={e=>action(e.currentTarget)}>
      <Art card={next} images={images}/>
      {mark>=0&&<b>Bottom {mark+1}</b>}
      {c.token&&<b>Token</b>}
      {!!c.counters&&<em>{c.counters}</em>}
      {c.note&&!hidden(c)&&<i>✎</i>}
    </button>
  }
  const landsInHand=held.filter(c=>c.piece.land).length;
  const modal=held.filter(c=>!c.piece.land&&c.piece.flexLand).length;
  return createPortal(<dialog ref={frameRef} className="pt" aria-label="Solo play"
      onCancel={e=>{e.preventDefault();if(menu||panel)dismiss();else onClose()}}>
    <header className="pt-bar">
      <div className="pt-turn"><small>Turn</small><strong>{turn}</strong></div>
      <button className="pt-next" disabled={choosing} title="Untap, reset land plays and draw · N" onClick={()=>commit(draw(table,true))}>Next turn <span>→</span></button>
      <div className="pt-life"><button aria-label="Lose 1 life" onClick={()=>commit({...table,life:life-1,message:""})}>−</button>
        <strong aria-label="Life total"><span>♥</span> {life}</strong><button aria-label="Gain 1 life" onClick={()=>commit({...table,life:life+1,message:""})}>+</button></div>
      <div className="pt-controls">
        <button onClick={()=>commit(draw(table))} disabled={choosing||!library.length}>Draw <kbd>D</kbd></button>
        <button onClick={()=>commit(shuffle(table))} disabled={choosing||library.length<2}>Shuffle <kbd>S</kbd></button>
        <button onClick={()=>token()} disabled={choosing}>Add token</button>
        <button disabled={!past.length} onClick={back}>Undo <kbd>Z</kbd></button>
      </div>
      <button className="pt-shortcuts" onClick={()=>openPanel("help")} aria-label="How to play and shortcuts">?</button>
      <button aria-label="Close" className="pt-close" onClick={onClose}>×</button>
    </header>
    <main className="pt-board">
      <div className="pt-field" data-reading={preview?.zone==="hand"||undefined} ref={fieldRef} onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,"battlefield")}>
        <span className="pt-measure" aria-hidden="true"/>
        {!field.length&&<div className="pt-hint">
          <div className="pt-sigil" aria-hidden="true">✦</div>
          <strong>{choosing?"Choose "+owe+" to put back":"Battlefield"}</strong>
          <span>{choosing?"Select cards in your hand, then keep the rest.":<><span className="pt-desktop">Drag a card here or click to play it.</span><span className="pt-touch">Tap a card and choose Play to battlefield.</span></>}</span>
          {!choosing&&<small>Hover to read · Right-click for actions · T to tap</small>}
        </div>}
        {field.map(c=>face(c))}
      </div>
      <aside className="pt-zones">
        {(["command","library","graveyard","exile"] as const).map(zone=>{
          const pile=inZone(zone),top=zone==="library"?pile[0]:pile.at(-1);
          return <section className="pt-pile" key={zone} data-zone={zone} data-stack={pile.length>1||undefined}
            onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,zone)}>
            <button className="pt-label" disabled={!pile.length||choosing} aria-label={(zone==="library"?"Search ":"View ")+names[zone]}
              onClick={()=>openPanel(zone)}>{names[zone]} <b>{pile.length}</b></button>
            {top?face(top):<span className="pt-empty" aria-hidden="true">{zone==="exile"?"◇":zone==="graveyard"?"†":"•"}</span>}
          </section>
        })}
      </aside>
    </main>
    <section className="pt-hand" data-drag={!!drag} onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,"hand")}>
      <div className="pt-info">
        <strong>Hand <b>{held.length}</b></strong>
        <span className="pt-count">{landsInHand} land{landsInHand===1?"":"s"}{modal?" + "+modal+" modal":""}</span>
        <span className="pt-notice" role="status">{choosing?opening.bottom.length+" / "+owe+" selected":table.message}</span>
        {started?<span className="pt-land">Land plays <b>{lands}</b></span>:<>
          <button className="pt-keep" disabled={opening.bottom.length!==owe} onClick={keep}>Keep {7-owe}</button>
          {owe<7&&<button onClick={()=>redeal(opening.mulligans+1)}>{opening.mulligans?"Mulligan to "+(6-owe):"Free mulligan"}</button>}
          <button className="pt-plan" onClick={()=>openPanel("coach")}>Plan this hand</button>
        </>}
        <button onClick={()=>started?openPanel("restart"):redeal()}>New hand</button>
      </div>
      <div ref={rowRef} className="pt-row" onScroll={()=>setHover(null)}>{held.map(c=>face(c))}</div>
    </section>
    {preview&&hover&&<div className="pt-preview" aria-hidden="true" key={preview.id}
      style={preview.zone==="hand"?{left:"clamp(10px, calc("+hover.x+"px - var(--preview)/2), calc(100% - var(--preview) - 10px))",bottom:hover.bottom+56}:hover.x>innerWidth/2?{left:10,top:10}:{right:10,top:10}}>
      <Art card={preview} images={images}/>{preview.note&&<p>{preview.note}</p>}
    </div>}
    {panel&&<div className="pt-overlay" onClick={dismiss}>
      <section className="pt-sheet" onClick={e=>e.stopPropagation()} role="dialog" aria-label={shown?names[shown]:"Practice tools"}>
        <header><strong>{shown?names[shown]+" · "+inZone(shown).length:panel==="help"?"Table controls":panel==="restart"?"Deal a new hand?":"Opening hand"}</strong>
        <button aria-label="Close panel" onClick={dismiss}>×</button></header>
        {shown&&<>
          {shown==="library"&&<p>Search results are alphabetical. Taking a card shuffles the remaining library.</p>}
          <input autoFocus placeholder="Find a card…" aria-label="Find a card" value={search} onChange={e=>find(e.target.value)}/>
          <div className="pt-list">{matches.map(c=>face(c,true))}</div>
          {!matches.length&&<p>No matching cards.</p>}
        </>}
        {panel==="coach"&&<>
          <p className="pt-read">{describeHand(opening)}</p>
          <HandCoach first={opening.mulligans===0} held={opening.held} owed={owe} bottom={opening.bottom} kept={false} library={opening.library}/>
        </>}
        {panel==="restart"&&<><p>This clears the table, turn history and life total. Your saved deck stays intact.</p>
          <button onClick={dismiss}>Keep playing</button> <button className="pt-next" onClick={()=>redeal()}>Deal seven</button></>}
        {panel==="help"&&<>
          <p>Click a card to play or tap it. Right-click or touch for actions. Click a zone name to browse it. Click the library to draw.</p>
          <p>Next turn untaps your battlefield, clears the land count and draws one. Handle triggered abilities and special untap rules manually.</p>
          <div className="pt-keys">{hints.map(([key,text])=><span key={key}><kbd>{key}</kbd>{text}</span>)}</div>
        </>}
      </section>
    </div>}
    {menu&&selected&&<div className="pt-overlay pt-shade" onClick={()=>setMenu(null)}>
      <section ref={menuRef} className="pt-menu" onClick={e=>e.stopPropagation()} role="dialog" aria-label="Card actions">
        <div className="pt-menu-header"><strong>{shown==="library"?selected.piece.name:label(selected)}</strong>
          <button type="button" aria-label="Close card actions" onClick={()=>setMenu(null)}>×</button></div>
        {(!hidden(selected)||shown==="library")&&<div className="pt-touch pt-touch-read">
          <Art card={shown==="library"?{...selected,zone:"hand"}:selected} images={images}/>
        </div>}
        {selected.zone==="library"&&!shown&&<>
          <button onClick={()=>commit(draw(table))}>Draw</button>
          <button onClick={()=>openPanel("library")}>Search library</button>
          <button onClick={()=>commit(shuffle(table))}>Shuffle</button>
        </>}
        {selected.zone==="battlefield"&&<>
          <button onClick={()=>change(selected,{tapped:!selected.tapped})}>{selected.tapped?"Untap":"Tap"} <kbd>T</kbd></button>
          <button onClick={()=>change(selected,{faceDown:!selected.faceDown})}>{selected.faceDown?"Turn face up":"Flip face down"} <kbd>F</kbd></button>
          <div className="pt-counter"><button aria-label="Remove counter" disabled={!selected.counters} onClick={()=>change(selected,{counters:selected.counters-1})}>−</button>
            Counters · {selected.counters}<button aria-label="Add counter" onClick={()=>change(selected,{counters:selected.counters+1})}>+</button></div>
          {!hidden(selected)&&<button onClick={()=>{const note=window.prompt("Note",selected.note);if(note!==null)change(selected,{note})}}>{selected.note?"Edit note":"Add note"}</button>}
        </>}
        {selected.token?<button onClick={()=>move(selected,"graveyard")}>Remove token</button>:<>
          {Object.entries(targets).map(([key,z])=>z===selected.zone?null:
            <button key={key} onClick={()=>move(selected,z)}>{z==="library"?"Top of library":z==="battlefield"?"Play to battlefield":names[z]} <kbd>{key.toUpperCase()}</kbd></button>)}
          {selected.zone!=="library"&&<button onClick={()=>move(selected,"library",undefined,true)}>Bottom of library <kbd>B</kbd></button>}
        </>}
        {!hidden(selected)&&<div className="pt-counter"><button onClick={()=>token(selected)}>Token copy</button><button onClick={()=>token(selected,true)}>Multiple…</button></div>}
      </section>
    </div>}
  </dialog>,document.body);
}
