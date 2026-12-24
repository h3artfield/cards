import {engineNames} from "./fit-patterns";
export type Brief = {
  style?:string;
  mode:"type"|"text"|"plan"|"edition"|"art"|"artist"|"engine"|"performance"|"palette"|"style";
  terms:string;
  title?:string;
  sets?:string;
  art?:string;
  related?:string;
  selectedOnly?:boolean;
  table?:1|2|3|4|5;
};
export const setCodes=(s?:string)=>[...new Set((s??"").toUpperCase().split(",").map(x=>x.trim()).filter(Boolean))];
export const validSets=(s?:string)=>setCodes(s).length<=8&&setCodes(s).every(s=>/^[A-Z0-9]{2,8}$/.test(s));
export const artGroups=(s?:string)=>(s??"").split(",").map(group=>group.split("+").map(t=>t.trim().toLowerCase().replace(/\s+/g,"-")));
export function validArt(s:string){
  const groups=artGroups(s);
  return groups.length<=6&&groups.every(g=>g.length<=4&&g.every(t=>t.length<=45&&/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(t)));
}
export function readArtReview(value:unknown){
  const r=value as {tags?:string;level?:"subject"|"detail"|"absent"}|null;
  if(!r||typeof r.tags!=="string"||r.tags.length>200||!validArt(r.tags)||!r.level||
    !["subject","detail","absent"].includes(r.level))return undefined;
  return {tags:r.tags,level:r.level};
}
export function parseBrief(raw:string|null):Brief|null{
  if(!raw||raw.length>2048)return null;
  try{
    const v=JSON.parse(raw);
    if(!["type","text","plan","edition","art","artist","engine","performance","palette","style"].includes(v?.mode))return null;
    for(const k of ["style","title","terms","sets","art","related"]){
      if(v[k]!=null&&(typeof v[k]!=="string"||v[k].length>(k==="art"?200:120)||/[\u0000-\u001f]/.test(v[k])))return null;
    }
    const sets=setCodes(v.sets).join(", ");
    const art=v.art?.trim()||"";
    if(!validSets(sets)||(art&&!validArt(art)))return null;
    const terms=["type","text","artist","engine","palette","style"].includes(v.mode)?v.terms?.trim()||"":"";
    if(v.table!=null&&![1,2,3,4,5].includes(v.table))return null;
    if(v.mode==="style"||v.mode==="palette"){
      if(!/^[a-z -]{2,55}$/.test(terms))return null;
      return {mode:v.mode,terms,title:v.mode==="style"?terms:terms+" palette",...(v.table?{table:v.table}:{}),...(v.selectedOnly===true?{selectedOnly:true}:{})};
    }
    if(v.mode==="performance")return {mode:"performance",title:"Play to win",terms:"",...(v.table?{table:v.table}:{})};
    if(v.mode==="artist"&&!/^[\p{L}\p{M}\d .’'&–,()-]{2,95}$/u.test(terms))return null;
    if(v.mode==="engine"&&!engineNames.includes(terms))return null;
    if(v.mode==="engine"||v.mode==="artist")return {mode:v.mode,terms,title:terms,...(v.table?{table:v.table}:{}),...(v.mode==="artist"&&v.selectedOnly===true?{selectedOnly:true}:{})};
    if(!terms&&["type","text"].includes(v.mode)||terms&&!/[\p{L}\p{N}]/u.test(terms))return null;
    if(v.mode==="edition"&&!sets||v.mode==="art"&&!art)return null;
    return {mode:v.mode,terms,...(v.style?.trim()?{style:v.style.trim()}:{}),...(v.table?{table:v.table}:{}),...(v.selectedOnly===true&&(art||sets||v.mode==="artist")?{selectedOnly:true}:{}),...(sets?{sets}:{}),...(v.title?.trim()?{title:v.title.trim()}:{}),
      ...(art?{art:artGroups(art).map(g=>g.join(" + ")).join(", ")}:{}),
      ...(v.related?.trim()?{related:v.related.trim()}:{})};
  }catch{return null}
}
export type ArtReading={id:string;face:"front"|"back";illustration:string;palette:string;motif?:string;style?:string};
export type VisualReport={model:string;requested:number;missing:string[];checked:number;faces:number;illustrations:number;
  read:(ArtReading & {name:string;set:string;number:string;back?:ArtReading})[];
  hits:FitPrint[];echoes:{from:FitPrint;to:FitPrint;gain:number}[]};
export type FitPrint = {
  vision?:ArtReading;visualMatch?:boolean;tagged?:boolean;
  name:string; id:string; oracleId:string; set:string; number:string; setName:string;
  language:string; image:string; art:boolean; edition:boolean; artist?:string; illustration?:string; usd?:number;
};
export type PrintIndex = { hits:FitPrint[]; partial:boolean; noArtHits?:boolean };
export function printQuery(brief?:Brief|null){
  return JSON.stringify([brief?.art||"",brief?.sets||"",brief?.mode==="artist"?brief.terms:""]);
}
