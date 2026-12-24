"use client";
import {familyFor} from "@/lib/semantic-visualization/creature-language";
import {artSubjects} from "@/lib/professor-deck-editor/art-subjects";
import {useState} from "react";
import type {ArtReading,Brief,FitPrint,VisualReport} from "@/lib/professor-deck-editor/fit-brief";

function sample(a:ArtReading){return "https://cards.scryfall.io/art_crop/"+a.face+"/"+a.id[0]+"/"+a.id[1]+"/"+a.id+".jpg"}
type Pattern="style"|"palette"|"motif";
function labels(row:ArtReading,k:Pattern){
  if(k==="motif")return artSubjects(row.motif);
  const tag=row[k]?.split(" & ")[0];
  return tag?[tag]:[];
}
function counts(v:VisualReport,k:Pattern){
  const groups=new Map<string,Set<string>>();
  for(const row of v.read)for(const label of labels(row,k)){
    if(!groups.has(label))groups.set(label,new Set());
    groups.get(label)!.add(row.illustration);
  }
  return [...groups].map(([name,ids])=>({name,n:ids.size})).filter(a=>a.n>=2).sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name)).slice(0,4);
}
function Print({p,title}:{p:FitPrint;title:string}){
  return <a target="_blank" rel="noreferrer" href={"https://scryfall.com/card/"+encodeURIComponent(p.set.toLowerCase())+"/"+encodeURIComponent(p.number)}>
    <small>{title} · {p.set} #{p.number}</small>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {p.vision&&<img src={sample(p.vision)} referrerPolicy="no-referrer" alt={p.name+" by "+p.artist}/>}
    <b>{p.artist||"Uncredited"}</b>
    <small>{[p.vision?.palette,p.vision?.style].filter(Boolean).join(" · ")}</small>
  </a>
}
export function ArtworkStudy({visual:v,busy,apply,choose,table}:{visual?:VisualReport;busy:boolean;apply:(b:Brief)=>void;choose:(p:FitPrint)=>boolean;table:Brief["table"]}){
  const [at,select]=useState(0),[msg,tell]=useState(""),[query,find]=useState("");
  const [open,setOpen]=useState(false);
  const [pattern,filter]=useState<Pattern>();
  if(!v)return null;
  const row=v.echoes.length?v.echoes[at%v.echoes.length]:undefined;
  const styles=counts(v,"style"),palettes=counts(v,"palette"),motifs=counts(v,"motif");
  const needle=query.trim().toLowerCase().replaceAll("-"," ");
  const terms=familyFor(needle)?.art.split(", ")??[];
  const found=v.read.filter(r=>{
    if(pattern)return labels(r,pattern).includes(query);
    const subjects=[...artSubjects(r.motif),...artSubjects(r.back?.motif)];
    return terms.some(t=>subjects.includes(t))||
      [r.name,...subjects,r.style,r.palette,r.back?.style,r.back?.palette].filter(Boolean).join(" ").toLowerCase().replaceAll("-"," ").includes(needle);
  });
  return <details className="fc-study" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Explore artwork · {v.read.length}/{v.requested} distinct cards
      {!open&&!!styles.length&&<small>Suggested style · {styles[0].name} in {styles[0].n} illustrations</small>}
    </summary>
    <p>{v.illustrations.toLocaleString()} distinct illustrations across {v.checked.toLocaleString()} printings. Each image is analyzed once. Defaults are previews. Only chosen editions can earn art credit.</p>
    {v.read.length<v.requested&&<small>Artwork unavailable for {v.missing.join(", ")}. Check the saved card and printing. These images earn no credit.</small>}
    <div className="fc-study-groups">{(["palette","style","motif"] as const).map(k=>{
      const options=k==="style"?styles:k==="palette"?palettes:motifs;
      return !!options.length&&<div key={k}>
        <b>{k==="style"?"Suggested styles":k==="motif"?"Possible subjects":"Dominant colors"}</b>
        {options.map(({name,n})=><button key={name} type="button" disabled={busy} onClick={()=>{find(name);filter(k)}} aria-pressed={query===name&&pattern===k}>{name.replaceAll("-"," ")} <strong>{n}</strong></button>)}
      </div>
    })}</div>
    <small>Counts use distinct front illustrations. Subjects can overlap. Style and subject are model estimates. Select a pattern to see the evidence.</small>
    {row&&!query&&<div className="fc-alternate">
      <b>{row.to.name}</b>
      <p>This version looks closer to your commander. Same rules, different illustration.</p>
      <div className="fc-pair"><Print p={row.from} title="Shown"/><Print p={row.to} title="Alternative"/></div>
      <div className="fc-options">
        <button type="button" className="dq-sub" disabled={busy} onClick={()=>{
          if(choose(row.to)){tell("Selected "+row.to.set+" #"+row.to.number+" for "+row.to.name+". Binder unchanged.");select(0)}
          else tell("Could not select this printing.");
        }}>Use this printing</button>
        {v.echoes.length>1&&<button type="button" className="dq-link" onClick={()=>select(n=>n+1)}>Next · {at%v.echoes.length+1}/{v.echoes.length}</button>}
      </div>
    </div>}
    {msg&&<small role="status">{msg}</small>}
    <label>Check the illustrations
      <input type="search" value={pattern?query.replaceAll("-"," "):query} onChange={e=>{filter(undefined);find(e.target.value)}} placeholder="Card, color, subject or style"/>
    </label>
    <div className="fc-options">
    {pattern&&!!found.length&&<button className="dq-sub" type="button" disabled={busy} onClick={()=>apply(pattern==="motif"?
        {mode:"art",art:query,terms:"",table,title:query.replaceAll("-"," ")+" illustrations"}:
        {mode:pattern,terms:query,table,title:query+(pattern==="palette"?" palette":"")})}>
      Use {query.replaceAll("-"," ")} {pattern==="motif"?"art":pattern}
    </button>}
    {!!query&&<button type="button" className="dq-link" onClick={()=>{filter(undefined);find("")}}>Show all</button>}
    </div>
    <div className="fc-reads">{found.map(r=><div key={r.name}>
      {[r,...(r.back&&!pattern?[r.back]:[])].map(a=><a key={a.face} href={sample(a)} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={sample(a)} alt={r.name+" "+a.face} referrerPolicy="no-referrer" loading="lazy"/>
        <small>{r.set} #{r.number}{a.face==="back"?" · reverse":""}</small><b>{r.name}</b>
        <small>{[a.palette,a.style,a.motif&&"Possible "+a.motif].filter(Boolean).join(" · ")}</small>
      </a>)}
    </div>)}</div>
    {!found.length&&<p>No matching visual evidence for those words.</p>}
  </details>
}
