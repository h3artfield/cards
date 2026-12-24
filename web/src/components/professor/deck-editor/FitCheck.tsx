"use client";

import {useEffect,useRef,useState} from "react";
import {ArtworkStudy} from "./ArtworkStudy";
import {ThemeDirections} from "./ThemeDirections";
import {engineNames} from "@/lib/professor-deck-editor/fit-patterns";
import {families,familyFor,countedKinds,countingMatch} from "@/lib/semantic-visualization/creature-language";
import type {DeckCardPrintingV1} from "@/lib/professor-deck-editor/types-v1";
import {tableProfile} from "@/lib/professor-deck-editor/fit-table";
import type {Piece} from "@/lib/professor-deck-editor/workshop";
import {printChoices,choicePrinting} from "@/lib/professor-deck-editor/fit-coach";
import {exactPrint,type PrintMap} from "@/lib/professor-deck-editor/deck-fit";
import {parseBrief,type Brief,type FitPrint} from "@/lib/professor-deck-editor/fit-brief";
import type {assessFit} from "@/lib/professor-deck-editor/fit-assessment";
import type {useFitPrints} from "./useFitPrints";
import "./fit-check.css";

export function ThemeEditor({slug,commander,initial,save,cancel,syncing,leaders,hint}:{
  slug:string;commander:string;leaders:{name:string;id?:string}[];hint:string;initial:Brief;save:(b:Brief|null)=>void;cancel:()=>void;syncing:boolean;
}){
  const [draft,edit]=useState(initial);
  const [story,type]=useState("");
  const [message,tell]=useState("");
  const [busy,wait]=useState(false);
  const [sources,showSources]=useState<{set:string;number:string;image:string;name:string}[]>([]);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function suggest(){
    const controller=new AbortController();
    active.current=controller;
    wait(true);tell("");
    try{
      const res=await fetch("/api/store/"+encodeURIComponent(slug)+"/professor/fit-check",{
        method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,
        body:JSON.stringify({action:"interpret",story,commander,leaders,hint})});
      const data=await res.json();
      if(controller.signal.aborted)return;
      const proposal=parseBrief(JSON.stringify(data.brief));
      if(!res.ok||!proposal){tell(data.error||"Try a simpler description or edit the criteria below.");return}
      showSources(data.sources??[]);edit({...proposal,table:draft.table});tell(data.explanation+" Review the criteria before saving.");
    }catch{if(!controller.signal.aborted)tell("The Professor is offline. You can still choose your own criteria.")}
    finally{if(!controller.signal.aborted)wait(false)}
  }
  const clean=parseBrief(JSON.stringify(draft));
  return <form className="fc-editor" onSubmit={e=>{e.preventDefault();if(clean&&!busy&&!syncing)save(clean)}}>
    <label>What’s the story behind this deck?
      <textarea rows={2} maxLength={500} value={story} onChange={e=>type(e.target.value)} disabled={busy}
        placeholder="Sea creatures and spells with ships in the art."/>
    </label>
    <button data-interpret type="button" className="dq-sub" disabled={busy||!leaders.length&&!story.trim()} onClick={suggest}>{busy?"Reading the art and rules…":story.trim()?"Interpret my theme":"Read commander art & rules"}</button>
    {sources.map(s=><span className="fc-source" key={s.name}><img alt={s.name} src={s.image} width={84} height={62}/>{s.name} · {s.set} #{s.number}</span>)}
    {draft.style&&<p><b>Commander art style</b> · {draft.style}</p>}
    {message&&<p role="status">{message}</p>}
    <fieldset disabled={busy}>
      <label className="fc-wide">Table you’re building for
        <select value={draft.table??3} onChange={e=>edit({...draft,table:Number(e.target.value) as Brief["table"]})}>
          {([1,2,3,4,5] as const).map(n=><option key={n} value={n}>Bracket {n} · {tableProfile(n).name}</option>)}
        </select>
        <small>{tableProfile(draft.table??3).aim} The bracket check still reviews your list separately.</small>
      </label>
      <label>Theme name<input value={draft.title??""} maxLength={120} placeholder="Optional" onChange={e=>edit({...draft,title:e.target.value})}/></label>
      <label>Match by<select value={draft.mode} onChange={e=>edit({table:draft.table,mode:e.target.value as Brief["mode"],terms:""})}>
        <option value="type">Creature types</option><option value="text">Card names, types or rules</option>
        {(draft.mode==="style"||draft.mode==="palette")&&<option value={draft.mode}>{draft.terms}</option>}<option value="artist">Illustrator</option><option value="engine">Specific strategy</option><option value="performance">Play to win</option><option value="art">Artwork</option><option value="edition">Editions</option><option value="plan">Inferred game plan</option>
      </select></label>
      {["type","text"].includes(draft.mode)&&<label className="fc-wide">{draft.mode==="type"?"Creature types":"Words or phrases"}
        <input maxLength={120} list="fc-families" placeholder="Sea creatures, Wizards, Dragons" value={draft.terms} onChange={e=>{
          const terms=e.target.value, f=familyFor(terms), prev=familyFor(draft.terms);
          edit({...draft,terms,art:f?.art??(prev?.art===draft.art?"":draft.art),title:f?.title??(prev?.title===draft.title?"":draft.title)});
        }}/>
        <datalist id="fc-families">{families.map(f=><option key={f.title} value={f.title}/>)}</datalist>
        {familyFor(draft.terms)&&<small>Includes {familyFor(draft.terms)!.types.join(", ")||"illustrated subjects"} and matching art on other card types.</small>}
      </label>}
      {draft.mode==="artist"&&<label>Artist name<input value={draft.terms} onChange={e=>edit({...draft,terms:e.target.value})}/></label>}
      {draft.mode==="engine"&&<label>Strategy<select value={draft.terms} onChange={e=>edit({...draft,terms:e.target.value,title:e.target.value})}>
        <option value="">Choose a strategy</option>{engineNames.map(name=><option key={name}>{name}</option>)}</select></label>}
      {!["artist","engine","performance","style","palette"].includes(draft.mode)&&<>
      <label className="fc-wide">Artwork tags<input value={draft.art??""} maxLength={200} placeholder="ship, starfish, underwater" onChange={e=>edit({...draft,art:e.target.value})}/>
        <small>Commas mean any. Use + for tags on the same printing, like woman + red-hair + looking-left.</small>
      </label>
      <label>Set codes<input maxLength={120} value={draft.sets??""} placeholder="LTR, LTC" onChange={e=>edit({...draft,sets:e.target.value})}/></label>
      <label>Related phrases · half credit<input maxLength={120} value={draft.related??""} placeholder="harbor, lighthouse" onChange={e=>edit({...draft,related:e.target.value})}/></label>
      </>}
      {(draft.art||draft.sets||draft.mode==="artist"||draft.mode==="palette"||draft.mode==="style")&&<label className="fc-wide">Cards without a chosen printing
        <select value={draft.selectedOnly?"selected":"review"} onChange={e=>edit({...draft,selectedOnly:e.target.value==="selected"})}>
          <option value="review">Review alternatives before a final score</option>
          <option value="selected">Give no art or edition credit</option>
        </select>
      </label>}
    </fieldset>
    <p>Any direct match counts once. For a strict artwork check, choose Artwork and leave sets and related phrases blank.</p>
    {!clean&&<p role="status">Enter valid criteria for the selected mode. Use up to six artwork groups, four tags per group and eight set codes.</p>}
    <div className="dq-controls">
      <button type="submit" className="dq-go" disabled={!clean||busy||syncing}>Use theme</button>
      <button type="button" className="dq-sub" disabled={syncing||busy} onClick={()=>save(null)}>Reset</button>
      <button type="button" className="dq-sub" onClick={cancel}>Cancel</button>
    </div>
  </form>
}

type Review=ReturnType<typeof assessFit>;
type Entry=Review["rows"][number];
export type FitTools={
  lookup:ReturnType<typeof useFitPrints>;
  choosePrint:(card:Piece,printing:DeckCardPrintingV1)=>boolean;
};
function Printing({card,options,chosen,choose,disabled,tags,dismiss}:{tags?:string;dismiss:()=>void;card:Piece;options:FitPrint[];chosen?:DeckCardPrintingV1;choose:FitTools["choosePrint"];disabled:boolean}){
  const [at,select]=useState(0);
  const p=options[at%options.length];
  if(!p)return null;
  const chooseLevel=(level:"subject"|"detail"|"absent")=>choose(card,{...choicePrinting(p),...(p.art&&tags?{fitArt:{tags,level}}:{})});
  return <div className="fc-pick">
    <a href={"https://scryfall.com/card/"+encodeURIComponent(p.set.toLowerCase())+"/"+encodeURIComponent(p.number)} target="_blank" rel="noreferrer">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={p.image} loading="lazy" alt={p.name+" · "+p.set+" "+p.number} referrerPolicy="no-referrer"/>
    </a>
    <div><b>{card.name}</b>
      <p>{chosen?chosen.setCode.toUpperCase()+" #"+chosen.collectorNumber:"Default printing"} → {p.set} #{p.number}</p>
      <small>{p.visualMatch?(p.tagged?"Vision and art tag":"Visual estimate")+" · "+[p.vision?.motif,p.vision?.palette,p.vision?.style].filter(Boolean).join(" · "):p.art?"Art tag · "+tags:"Matches this printing request"}{p.artist?" · "+p.artist:""} · Same rules{card.quantity>1?" · All "+card.quantity+" copies":""}</small>
      <div className="fc-options">
        <button type="button" className="dq-sub" disabled={disabled} onClick={()=>chooseLevel("subject")}>{p.art?"Use · featured":"Use this printing"}</button>
        {p.art&&<button type="button" className="dq-sub" disabled={disabled} onClick={()=>chooseLevel("detail")}>Use · detail</button>}
        <button type="button" className="dq-link" onClick={dismiss}>Skip card</button>
        {options.length>1&&<button type="button" className="dq-link" onClick={()=>select(n=>(n+1)%options.length)}>Next · {at%options.length+1}/{options.length}</button>}
      </div>
    </div>
  </div>
}
export function FitCheck({apply,confirmed,readArt,review,lookup,choosePrint,disabled,locked,protect,brief,reading}:FitTools&{
  apply:(b:Brief|null)=>void;confirmed:boolean;readArt:()=>void;review:Review;reading?:string;disabled:boolean;locked:string[];protect:(name:string)=>boolean;brief:Brief|null;
}){
  const {prints,pending,partial}=lookup;
  const {summary:s,table,rows,helpers,weak,gaps,fragile}=review;
  const {profile}=table;
  const leader=rows.find(r=>r.card.isCommander&&countedKinds(r.card.oracleText).length);
  const kinds=countedKinds(leader?.card.oracleText??"");
  const extraType=familyFor(brief?.terms??"")?.types.find(k=>!kinds.includes(k));
  const counted=rows.filter(r=>countingMatch(r.card.typeLine,r.card.oracleText,kinds));
  const wild=counted.filter(r=>countingMatch(r.card.typeLine,r.card.oracleText,kinds)==="Changeling");
  const [view,show]=useState(brief?.mode==="performance"?"Support":"Matches");
  useEffect(()=>{show(brief?.mode==="performance"?"Support":brief?.mode==="artist"?"Prints":"Matches")},[brief?.mode,brief?.terms]);
  const evidence=useRef<HTMLDetailsElement>(null);
  const nav=useRef<HTMLDivElement>(null);
  function inspect(group:string){
    show(group);more(8);
    if(evidence.current)evidence.current.open=true;
    requestAnimationFrame(()=>nav.current?.scrollIntoView({block:"center"}));
  }
  const [limit,more]=useState(6);
  const [message,tell]=useState("");
  const [skipped,skip]=useState<string[]>([]);
  const options=rows.filter(r=>!skipped.includes(r.card.name)).map(row=>({row,prints:printChoices(row.card,prints)})).filter(o=>o.prints.length)
    .sort((a,b)=>a.row.grade-b.row.grade||b.row.links.length-a.row.links.length);
  const groups:Record<string,Entry[]>={Support:helpers,Counted:counted,Matches:rows.filter(r=>r.grade===1),
    Related:rows.filter(r=>r.grade===.5),Review:weak,All:rows};
  const items=groups[view]??[];
  const count=view==="Prints"?options.length:items.length;
  return <>
    {brief&&<ThemeDirections brief={brief} confirmed={confirmed} review={review} prints={prints} apply={apply} inspect={inspect} busy={disabled} readArt={readArt}/>}
    {lookup.checking&&<small role="status">Comparing illustrations…</small>}
    {lookup.visualMissing&&<small>Image analysis unavailable. Showing card and printing data only. <button className="dq-link" type="button" onClick={lookup.retry}>Retry</button></small>}
    <ArtworkStudy visual={prints.visual} table={profile.bracket} busy={disabled} apply={apply} choose={p=>{
      const r=rows.find(x=>x.card.name===p.name&&(!x.card.oracleId||x.card.oracleId===p.oracleId));
      return !!r&&choosePrint(r.card,choicePrinting(p));
    }}/>
    <details ref={evidence} className="dq-evidence fc-check">
    <summary>Card breakdown · {pending?"Checking prints…":options.length?options.length+(options.length===1?" card has alternate art":" cards have alternate art"):helpers.length+" supporting cards"}</summary>
    {reading&&<p>{reading}</p>}
    <details className="fc-table">
      <summary>How this plays at Bracket {profile.bracket}</summary>
      <b>Building for Bracket {profile.bracket} · {profile.name}</b>
      <p>{profile.aim}</p>
      {table.line&&<p>{table.line}</p>}
      {table.interaction&&<small>{table.interaction}</small>}
      {profile.bracket>1&&<details><summary>What happens if the commander leaves?</summary>
        <p>{s.linked-s.independent} of {s.linked} connected spells lose their only specific links. {s.independent} keep a partner.</p>
        {table.builtIn.length>0&&<p>The command zone can provide {table.builtIn.join(", ").toLowerCase()}. Check these library counts before deciding you need more of the same role.</p>}
        {s.linked>s.independent&&<p>Check whether your {table.protection} protection cards can actually save the engine. A removal spell can stop a threat without saving your commander.</p>}
      </details>}
      {table.sequence&&<details><summary>Work through the finish</summary><p>{table.sequence}</p></details>}
      {!!table.conflicts.length&&<details><summary>Review bracket flags · {table.conflicts.length}</summary>{table.conflicts.map(note=><p key={note}>{note}</p>)}</details>}
    </details>
    {leader&&<div className="fc-rule">
      <b>What {leader.card.name.split(",")[0]} counts</b>
      <p>{kinds.join(" · ")}</p>
      <button type="button" className="dq-link" onClick={()=>inspect("Counted")}>
        {counted.length} eligible cards · {wild.length} with changeling
      </button>
      <small>Each permanent counts once. {extraType?"The "+extraType+" type fits the theme but doesn’t add to this count. ":""}Changeling works in play. Its illustration is checked separately.</small>
    </div>}
    <div className="fc-metrics">
      <div><span>Theme</span><b>{brief?.mode==="performance"?"Off":brief?(s.score===null?s.theme+"% found":s.theme+"/100"):"Preview"}</b><small>{s.matched} of {s.distinct} distinct cards match directly</small></div>
      <div><span>Play</span><b>{s.play}/100</b><small>{s.themed?s.functional+" of "+s.themed+" themed spells have a link or role":"No themed spells confirmed yet"}</small></div>
    </div>
    <p>{s.linked} of {s.spells} library spells have a specific interaction. {s.independent} still connect without the command zone.
      {gaps.length>0&&" Below guide · "+gaps.map(g=>g.job+" "+g.total+"/"+g.target).join(", ")+ "."}</p>
    {fragile.slice(0,2).map(({card,stranded})=><details className="fc-risk" key={card.key}>
      <summary>Lose {card.name} · {stranded.length} spells lose their only link</summary>
      <p>{stranded.join(" · ")}</p><p>These cards can still do other jobs. Look for a second payoff before cutting this one.</p>
      {!card.isCommander&&<button type="button" className="dq-link" disabled={disabled||locked.includes(card.name)} onClick={()=>protect(card.name)}>{locked.includes(card.name)?"Protected":"Protect from swaps"}</button>}
    </details>)}
    <details className="fc-method"><summary>How the score works</summary>
      <p>Each distinct card counts once for theme, including lands and commanders. A matching edition, featured illustration, direct type, game plan or phrase earns one. For a chosen printing, tagged details and unreviewed tags earn half. A visual subject estimate alone needs your confirmation. Color and style themes compare the chosen front artwork to the selected visual pattern. Related phrases and type support earn half. The largest match wins. Repeated basics can’t pad the grade.</p>
      <p>Play averages the applicable checks. Library spells with a role or a specific partner ({s.purpose}%), specific interaction coverage, {profile.bracket>1&&<>coverage of support roles ({s.roles}%), </>} and mana consistency ({s.mana}%). {profile.bracket>=4&&<>A fifth check ({s.resilience}%) averages the share of connected spells that keep a partner after losing the commander and the odds of finding two interaction cards in the first ten. </>} Mana uses the weaker of third-land odds and average direct color access when available.</p>
      <p>{profile.bracket===1?"Exhibition scores only the theme. Play is shown for information.":<>
        {s.adjusted?<>A specific link to a direct match can earn {s.supportCredit}% of a point. Only the best match counts. Helpers share a cap of two support slots per direct match. The Professor averages coverage across all {s.distinct} choices and the equivalent of {Number(s.coreSlots.toFixed(1))} theme slots. The second view sets aside ordinary land and support needs up to the deck’s role targets. A multi-role spell can take only one support slot. </>:
          <>Your printing criteria apply to every card. Mechanical links alone earn no printing credit. </>}
        {profile.functionWeight}% of the available points depend equally on Play and how much of the credited material does a job ({s.joint}%). Lands and commanders use the deck’s overall share of useful spells.
      </>}</p>
      <p>These weights are the Professor’s estimates. They don’t determine bracket eligibility or predict wins. A broad trigger alone earns no connection credit. Art tags can miss details or refer to different subjects.</p>
      {brief&&<p>Active criteria · {[brief.terms,brief.art,brief.sets,brief.related&&"Related "+brief.related].filter(Boolean).join(" · ")||"Game plan"}</p>}
    </details>
    {lookup.noArtHits&&<p role="status">Scryfall returned no paper illustrations for these tags. Check the wording under Edit theme. Review any visual candidates separately.</p>}
    {partial&&<p role="status">Printing results are incomplete. Only found matches are shown. <button type="button" className="dq-link" onClick={lookup.retry}>Retry</button></p>}
    <div ref={nav} className="fc-nav">{["Support","Prints","Matches",...(leader?["Counted"]:[]),"Related","Review","All"].map(name=>
      <button type="button" key={name} aria-pressed={name===view} onClick={()=>{show(name);more(6);tell("")}}>{name} {name==="Prints"?options.length:groups[name].length}</button>)}</div>
    {message&&<p role="status">{message}</p>}
    {view==="Prints"?<>
      <p>Pick the exact printing for this deck. Check the illustration. A featured subject earns full credit and a background detail earns half. Click the image for a closer look.</p>
      {!!skipped.length&&<button className="dq-link" type="button" onClick={()=>skip([])}>Show {skipped.length} skipped</button>}
      {options.slice(0,limit).map(({row,prints:choices})=><Printing tags={brief?.art} dismiss={()=>skip(list=>[...list,row.card.name])} key={row.card.key+choices[0].id} card={row.card} chosen={prints.chosen?.get(row.card.name)} options={choices} disabled={disabled} choose={(c,p)=>{
        const ok=choosePrint(c,p);tell(ok?"Selected "+p.setCode+" #"+p.collectorNumber+" for "+c.name+".":"Could not apply this printing.");return ok;
      }}/>)}
    </>:<>
      {view==="Review"&&<p>These spells have no specific link or support role. Check for a purpose the Professor missed before cutting them.</p>}
      <ul>{items.slice(0,limit).map(row=>{
        const {card,links,roles,direct,source}=row;
        const example=(view==="Counted"?links.find(l=>l.partner===leader?.card.name):null)??direct[0]??row.specific[0]??links[0];
        const pick=prints.chosen?.get(card.name);
        return <li key={card.key}><div><b>{card.name}</b><small>{[source,pick?pick.setCode.toUpperCase()+" #"+pick.collectorNumber:prints.shown?.get(card.name)&&source==="Art detail"?"Displayed art · no saved print":"Default print",exactPrint(card,prints)?.art?"Tagged art":""].filter(Boolean).join(" · ")}</small>
          {pick&&brief?.art&&exactPrint(card,prints)?.art&&<label className="fc-rate">Art in this printing
            <select value={pick.fitArt?.tags===brief.art?pick.fitArt.level:"unreviewed"} disabled={disabled} onChange={e=>{
              const level=e.target.value as "subject"|"detail"|"absent";
              choosePrint(card,{...pick,fitArt:{tags:brief.art!,level}});
            }}><option value="unreviewed" disabled>Unreviewed</option><option value="subject">Featured</option><option value="detail">Detail</option><option value="absent">Doesn't fit</option></select>
          </label>}
          {!card.isCommander&&<button type="button" className="dq-link" disabled={disabled||locked.includes(card.name)}
            onClick={()=>tell(protect(card.name)?"Protected "+card.name:"Protected "+card.name+" for this visit")}>{locked.includes(card.name)?"Protected":"Protect from swaps"}</button>}</div>
          <div>{example?<><b>{example.partner}</b> · {example.strength<.8?"Broad interaction · ":""}{example.reason}</>:roles.join(" · ")||(card.land?"Land":"No interaction identified")}
            {links.length>1&&<details><summary>{links.length} connections</summary>{links.map(l=><p key={l.partner}>{l.partner} · {l.reason}</p>)}</details>}
          </div></li>
      })}</ul>
    </>}
    {count===0&&!pending&&<p>{view==="Prints"?"No alternative printing found. Try an artwork tag or edition in Edit theme.":"No cards in this group."}</p>}
    {limit<count&&<button type="button" className="dq-link" onClick={()=>more(n=>n+8)}>Show more · {count-limit} left</button>}
  </details></>
}
