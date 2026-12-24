// Public Scryfall artwork only. Match print identity before interpreting any pixels.
// Browser receives evidence and alternatives, never raw CLIP vectors or a customer's deck history.
import {artSubjects} from "./art-subjects";
import {gunzipSync} from "node:zlib";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {defaultPrinting} from "../deck-builder/default-printings-server";
import {artGroups,setCodes,type Brief,type FitPrint,type ArtReading,type VisualReport} from "./fit-brief";
import {artistName} from "./fit-patterns";

type Face=[name:string,oracle:string,id:string,set:string,number:string,side:"front"|"back",illustration:string,artist:string,lang:string,setName:string];
type Art=[vector:string,motifs:string[],style:string,palette:string,strength:number[],margin:number];
type Index={version:string,prints:Face[],arts:Record<string,Art>};
type Library={byName:Map<string,Face[]>;arts:Record<string,Art>;version:string};
export type VisualSource={name:string;oracleId?:string;id?:string;set?:string;number?:string;leader?:boolean;unresolved?:boolean;candidate?:boolean};
const key=(s:string)=>s.normalize("NFC").toLowerCase().replaceAll("’","'").trim();
let loaded:Library|null|undefined;
export function library(){
  if(loaded!==undefined)return loaded;
  try{
    const file=join(process.cwd(),"data/scan-index/magic/fit-art-v1.json.gz");
    const {version,prints,arts}=JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as Index;
    if(version!=="clip-l14-32bd6428-v1")throw Error();
    const byName=new Map<string,Face[]>();
    for(const p of prints){
      if(!arts[p[6]])continue;
      const n=key(p[0]);
      if(!byName.has(n))byName.set(n,[]);
      byName.get(n)!.push(p);
    }
    loaded={version,byName,arts};
  }catch{loaded=null;console.warn("Vision index unavailable. Using printing metadata only.");}
  return loaded;
}
function view(s:VisualSource,lib:Library){
  if(s.unresolved)return {s,current:undefined,rows:[] as Face[]};
  const def=defaultPrinting(s.name);
  const all=lib.byName.get(key(s.name))??(def?lib.byName.get(key(def.name))??[]:[]);
  const rows=all.filter(r=>!s.oracleId||s.oracleId===r[1]);
  const id=s.id||def?.scryfallId;
  const current=rows.find(r=>r[5]==="front"&&r[2]===id&&(!s.set||r[3]===s.set.toUpperCase())&&(!s.number||r[4]===s.number));
  return {s,current,rows};
}
// Resolve a pasted printing only when all of its identity fields agree.
export function exportedPrinting(name:string,oracleId:string,set:string,number:string){
  const lib=library();
  if(!lib)return;
  const options=lib.byName.get(key(name))?.filter(r=>r[1]===oracleId&&r[3]===set&&r[4].toLowerCase()===number.toLowerCase()&&r[5]==="front");
  if(options?.length!==1)return;
  const r=options[0],id=r[2];
  return {scryfallId:id,setCode:r[3],collectorNumber:r[4],language:r[8],setName:r[9],artist:r[7],
    imageNormal:"https://cards.scryfall.io/normal/front/"+id[0]+"/"+id[1]+"/"+id+".jpg"};
}
function vector(art:Art){
  const bytes=Buffer.from(art[0],"base64");
  return new Int8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength);
}
function cosine(a:Int8Array,b:Int8Array){
  let dot=0,x=0,y=0;
  for(let i=0;i<a.length;i++){dot+=a[i]*b[i];x+=a[i]*a[i];y+=b[i]*b[i]}
  return dot/Math.sqrt(x*y||1);
}
const ambiguous=new Set(["goblin","kobold","elf","dwarf","vampire","knight","zombie","wizard","demon","eldritch-horror","angel","fairy","giant","warrior","soldier","water-elemental"]);
const generic=new Set(["object","abstract","human","landscape","monster","magic"]);
export function subject(a:Art){
  const [first,second]=a[4];
  // Cosines are ranking signals, never interpreted as probability or rules text.
  const label=a[1][0];
  if(generic.has(label)||first<.275||first-second<.012)return;
  // A reptile and a Kobold, for instance, often have extremely similar silhouettes.
  if(ambiguous.has(label)&&(first<.30||first-second<.022))return;
  if(label==="kobold"&&first<.33)return;
  return label;
}
function evidence(r:Face,a:Art):ArtReading{
  return {id:r[2],face:r[5],illustration:r[6],palette:a[3],motif:subject(a),style:a[5]>=.016?a[2]:undefined};
}
function asPrint(r:Face,reading:ArtReading):FitPrint{
  const id=r[2];
  return {name:r[0],oracleId:r[1],id,set:r[3],number:r[4],setName:r[9],language:r[8],artist:r[7],
    image:"https://cards.scryfall.io/normal/front/"+id[0]+"/"+id[1]+"/"+id+".jpg",
    illustration:r[6],vision:reading,art:false,edition:false};
}
export function motifMatch(motif:string|undefined,tags:string[][]){
  // No automatic evidence for a compound tag, negative, or other unsupported visual relation.
  return !!motif&&tags.some(g=>g.length===1&&artSubjects(motif).includes(g[0]));
}
export function feature(a:Art,brief:Brief){
  return brief.mode==="palette"?a[3].split(" & ")[0]===brief.terms:
    brief.mode==="style"&&a[5]>=.016&&a[2]===brief.terms;
}
function printingFilter(brief:Brief){
  const tags=brief.art?artGroups(brief.art):[];
  const sets=setCodes(brief.sets);
  return (r:Face,a:Art)=>feature(a,brief)||sets.includes(r[3])||
    (brief.mode==="artist"&&artistName(r[7])===artistName(brief.terms))||
    !!(tags.length&&motifMatch(subject(a),tags));
}
// Candidate retrieval only. The workshop must still enforce paper legality,
// color identity, user restrictions and actual utility before offering a swap.
export function printingCandidates(brief:Brief){
  const lib=library(),ids=new Set<string>();
  if(!lib)return ids;
  const matches=printingFilter(brief);
  for(const faces of lib.byName.values())for(const r of faces){
    if(r[5]==="front"&&r[8]==="en"&&!ids.has(r[1])&&matches(r,lib.arts[r[6]]))ids.add(r[1]);
  }
  return ids;
}
export function visualReview(sources:VisualSource[],brief:Brief):VisualReport{
  const lib=library();
  const out:VisualReport={model:lib?.version??"",requested:sources.filter(s=>!s.candidate).length,missing:[],read:[],checked:0,faces:0,illustrations:0,hits:[],echoes:[]};
  if(!lib)return out;
  const groups=sources.map(s=>view(s,lib));
  const refs=groups.filter(g=>!g.s.candidate&&g.s.leader&&g.current).map(g=>vector(lib.arts[g.current![6]]));
  const prints=new Set<string>(),art=new Set<string>();
  const tags=brief.art?artGroups(brief.art):[];
  const constrained=!!(brief.art||brief.sets||["palette","style","artist"].includes(brief.mode));
  const matches=printingFilter(brief);
  const sets=setCodes(brief.sets);
  for(const {s,current,rows} of groups){
    if(!s.candidate)for(const r of rows){prints.add(r[2]);art.add(r[6]);out.faces++}
    const selected=current&&lib.arts[current[6]];
    if(!current||!selected){if(!s.candidate)out.missing.push(s.name);continue}
    if(!s.candidate){
      const back=rows.find(p=>p[2]===current[2]&&p[5]==="back");
      out.read.push({name:s.name,...evidence(current,selected),set:current[3],number:current[4],
        ...(back?{back:evidence(back,lib.arts[back[6]])}:{})});
    }
    const seen=new Set<string>();
    const similarity=(a:Art)=>refs.length?Math.max(...refs.map(v=>cosine(v,vector(a)))):0;
    const baseline=selected&&refs.length?similarity(selected):0;
    let best:FitPrint|undefined,score=baseline;
    const candidates=rows.filter(r=>r[5]==="front").sort((a,b)=>Number(b[2]===current?.[2])-Number(a[2]===current?.[2])||
      Number(b[8]==="en")-Number(a[8]==="en")||a[2].localeCompare(b[2]));
    for(const r of candidates){
      const variant=sets.length||brief.mode==="artist"?r[2]:r[6];
      if(seen.has(variant)&&r[2]!==current?.[2])continue;
      seen.add(variant);
      const a=lib.arts[r[6]],reading=evidence(r,a);
      const matched=matches(r,a);
      if(matched){
        const p=asPrint(r,reading);p.name=s.name;p.art=motifMatch(reading.motif,tags);p.edition=sets.includes(r[3]);
        p.visualMatch=p.art||feature(a,brief);
        out.hits.push(p);
      }
      if(s.candidate||s.leader||r[6]===current[6]||r[8]!=="en"||!refs.length||brief.mode==="performance"||constrained&&!matched)continue;
      const sim=similarity(a);
      if(sim>score&&sim>=.52&&sim-baseline>=.065){
        best=asPrint(r,reading);score=sim;
      }
    }
    if(best&&current&&selected)out.echoes.push({from:{...asPrint(current,evidence(current,selected)),name:s.name},to:{...best,name:s.name},gain:Math.round(1000*(score-baseline))});
  }
  out.checked=prints.size;out.illustrations=art.size;
  out.echoes.sort((a,b)=>b.gain-a.gain);
  out.echoes=out.echoes.slice(0,6);
  return out;
}
