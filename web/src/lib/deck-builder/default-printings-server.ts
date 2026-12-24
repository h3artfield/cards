import {readFileSync} from "node:fs";
import {join} from "node:path";
import {gunzipSync} from "node:zlib";
import type {ProfessorBrewDisplayedPrintingV1} from "../deck-synthesis/professor-brew-scryfall-images-v1";

type PaperFace = ProfessorBrewDisplayedPrintingV1 & {scryfallId:string;name:string};
type Row = [name:string,id:string,set:string,number:string,setName:string,credit:string,stamp:string];
const key=(name:string)=>name.normalize("NFC").trim().toLowerCase().replaceAll("’","'").replace(/\s*\/\/\s*/g," // ");
let rows:Map<string,Row|null>|undefined;

// Keep image, number and credit tied to a single English paper printing.
// Ambiguous names fall through to normal resolution. Never guess the reverse.
export function defaultPrinting(name:string):PaperFace|undefined{
  if(!name?.trim())return;
  if(!rows){
    rows=new Map();
    try{
      const file=join(process.cwd(),"data/scan-index/magic/default-printings-v1.json.gz");
      const records=JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as Row[];
      const fronts=new Map<string,Row|null>();
      for(const row of records){
        const full=key(row[0]);
        rows.set(full,rows.has(full)?null:row);
        if(!full.includes(" // "))continue;
        const front=full.split(" // ")[0];
        fronts.set(front,fronts.has(front)?null:row);
      }
      for(const [name,face] of fronts)if(!rows.has(name))rows.set(name,face);
    }catch{
      rows.clear();
      console.warn("Default printing index unavailable. Using individual card lookups.");
    }
  }
  const canonical=key(name);
  const parts=canonical.split(" // ");
  // Scryfall reversible print names repeat a single card title. These are
  // still distinct from actual transform cards with different face names.
  const row=rows.get(canonical)??(parts.length===2&&parts[0]===parts[1]?rows.get(parts[0]):undefined);
  if(!row)return;
  const [canonicalName,scryfallId,setCode,collectorNumber,setName,artist,stamp]=row;
  const imageNormal="https://cards.scryfall.io/normal/front/"+scryfallId[0]+"/"+scryfallId[1]+"/"+scryfallId+".jpg"+stamp;
  return {name:canonicalName,scryfallId,imageNormal,setCode,collectorNumber,setName,language:"en",...(artist?{artist}:{})};
}
