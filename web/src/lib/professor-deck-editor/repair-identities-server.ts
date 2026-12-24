import {existsSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {gunzipSync} from "node:zlib";
import {quantityHeader,readQuantityRow,readExportPrinting} from "../deck-synthesis/professor-imported-decklist-v1-1-1";
import {editDistance} from "../inventory/fuzzy-card-name";
import {deckCardKeyV1,isBasicLandNameV1,type EditableDeckV1,type EditableDeckCardV1} from "./types-v1";
import {exportedPrinting} from "./visual-library";

type Identity={name:string;oracleId:string;colors:string;land:boolean};
type Snapshot={digitalNames:string[];digitalPrints:string[];paper:[string,[string,string,number]][];nonCards:[string,string][];digital:[string,string][]};
type Change={kind:"header"|"csv"|"commander"|"printing"|"noncard"|"digital"|"spelling";original:string;name?:string};
const normalize=(s:string)=>s.normalize("NFC").replaceAll("’","'").toLowerCase().trim().replace(/\s*\/\/\s*/g," // ");
function key(s:string){
  const parts=normalize(s).split(" // ");
  return parts.length===2&&parts[0]===parts[1]?parts[0]:parts.join(" // ");
}
function build(snapshot:Snapshot){
  const names=new Map<string,Identity|null>(), subtitles=new Map<string,Identity|null>();
  function record(map:Map<string,Identity|null>,n:string,row:Identity){
    map.set(n,map.has(n)&&map.get(n)?.oracleId!==row.oracleId?null:row);
  }
  for(const [oracleId,[name,colors,land]] of snapshot.paper){
    const row={name,oracleId,colors,land:!!land};
    const n=normalize(name);
    record(names,n,row);
    if(n.includes(" // "))record(names,n.split(" // ")[0],row);
    const comma=n.indexOf(", ");
    if(comma>=5&&n.length-comma>=13)record(subtitles,n.slice(comma),row);
  }
  return {names,subtitles,digitalNames:new Set(snapshot.digitalNames.map(key)),digitalPrints:new Set(snapshot.digitalPrints),nonCards:new Map(snapshot.nonCards),digital:new Map(snapshot.digital)};
}
let cache:ReturnType<typeof build>|undefined;
function library(){
  if(cache)return cache;
  // A missing paper filter must never silently re-enable online-only cards.
  const relative="data/scan-index/magic/paper-repairs-v1.json.gz";
  const path=existsSync(relative)?relative:join(process.cwd(),"web",relative);
  const snapshot:Snapshot=JSON.parse(gunzipSync(readFileSync(path)).toString("utf8"));
  if(!snapshot.digitalNames?.length||!snapshot.digitalPrints?.length||!snapshot.digital?.length)
    throw Error("Paper catalog unavailable. Refresh the card index before opening decks.");
  cache=build(snapshot);
  return cache;
}
export function isDigitalOnly(oracleId?:string|null){
  return typeof oracleId==="string"&&!!library()?.digital.has(oracleId.toLowerCase());
}
export function excludedCard(row:{oracleId?:string|null;name?:string}|null|undefined){
  if(!row)return false;
  if(isDigitalOnly(row.oracleId))return true;
  const name=typeof row.name==="string"?row.name.trim():"";
  if(!name)return false;
  const blocked=library()?.digitalNames;
  return !!blocked&&(blocked.has(key(name))||blocked.has(key(readExportPrinting(name)?.name??"")));
}
export function excludedPrint(print?:{scryfallId:string}|null){
  return typeof print?.scryfallId==="string"&&library().digitalPrints.has(print.scryfallId.toLowerCase());
}
export function excludedLeader(deck:EditableDeckV1){
  return excludedCard(deck.commander)||excludedCard(deck.partner);
}
export function uniquePaperMatch(name:string){
  return library()?.names.get(key(name));
}
// Only on a fresh import. Respect the parser's quantities and never infer
// one illustration for a stack exported with different collector numbers.
export function retainImportPrints(deck:EditableDeckV1,text?:string){
  if(!text)return deck;
  const entries=new Map<string,{set:string;number:string;copies:number}|null>();
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim();
    if(/^(?:~~?)?(?:sideboard|maybeboard|side)(?:~~?|:)?$/i.test(line))break;
    const match=line.match(/^(?:(\d+)x?\s+)?(.+)$/i);
    if(!match)continue;
    const tag=readExportPrinting(match[2]);
    if(!tag)continue;
    const card=uniquePaperMatch(tag.name);
    if(!card)continue;
    const id=card.oracleId,old=entries.get(id);
    entries.set(id,old===null||(old&&(old.number!==tag.number||old.set!==tag.set))?null:
      {set:tag.set,number:tag.number,copies:(old?.copies??0)+Number(match[1]??1)});
  }
  if(!entries.size)return deck;
  function attach<T extends EditableDeckCardV1|EditableDeckV1["commander"]>(row:T):T{
    const hint=row.oracleId&&entries.get(row.oracleId);
    if(!hint||!row.oracleId||row.printing||hint.copies!==("copies" in row?row.copies:1))return row;
    const printing=exportedPrinting(row.name,row.oracleId,hint.set,hint.number);
    return printing?{...row,printing}:row;
  }
  return {...deck,commander:attach(deck.commander),...(deck.partner?{partner:attach(deck.partner)}:{}),cards:deck.cards.map(attach)};
}
// Never writes to storage. A typed string can identify a non-card, but a wrong
// *playable* Oracle ID or an explicit conflicting printing must never be guessed.
// Spelling suggestions require player acceptance. Audit callers can preview them.
export function repairDeckIdentities(input:EditableDeckV1,previewSpelling=false){
  const changes:Change[]=[];
  const lib=library();
  if(!input.commander?.name||!Array.isArray(input.cards))return {deck:input,changes};
  if(excludedLeader(input))throw new Error("Choose a commander with a paper edition.");
  function paperPrint<T extends EditableDeckV1["commander"]|EditableDeckCardV1>(row:T):T{
    if(!excludedPrint(row.printing))return row;
    changes.push({kind:"printing",original:row.name,name:row.name});
    return {...row,printing:null};
  }
  function recover(row:{name:string;oracleId:string|null;printing?:unknown}){
    if(!row.oracleId||row.printing)return;
    const title=lib!.nonCards.get(row.oracleId);
    if(!title||key(title)!==key(row.name))return;
    return lib!.names.get(key(title));
  }
  function leader(row:EditableDeckV1["commander"]){
    const found=recover(row);
    if(!found)return row;
    changes.push({kind:"noncard",original:row.name,name:found.name});
    return {...row,name:found.name,oracleId:found.oracleId,colorIdentity:found.colors.split("")};
  }
  let commander=leader(paperPrint(input.commander)),partner=input.partner?leader(paperPrint(input.partner)):input.partner;
  const baselineCards=input.baselineCards?.filter(c=>!excludedCard(c)).map(paperPrint);
  const trimmed=baselineCards?.length!==input.baselineCards?.length;
  const cards:EditableDeckCardV1[]=[];
  const basics=new Map<string,EditableDeckCardV1[]>();
  const csv=input.cards.some(r=>!r.oracleId&&quantityHeader.test(r.name))&&input.cards.some(r=>!r.oracleId&&readQuantityRow(r.name));
  const ids=new Set(input.cards.map(c=>c.oracleId).filter(Boolean));
  for(const entry of input.cards){
    const original=entry.name;
    const raw=!entry.oracleId&&csv&&entry.copies===1?readQuantityRow(original):null;
    if(excludedCard(entry)||(raw&&excludedCard(raw))){
      changes.push({kind:"digital",original});continue;
    }
    const row=paperPrint(entry);
    if(!row.name||row.board!=="mainboard"||row.printing){cards.push(row);continue}
    if(csv&&!row.oracleId&&quantityHeader.test(original)){changes.push({kind:"header",original});continue}
    const tag=!row.oracleId?readExportPrinting(raw?.name??original):null;
    let found=tag||raw?lib.names.get(key(tag?.name??raw!.name)):recover(row);
    let kind:Change["kind"]=tag?"printing":raw?"csv":"noncard";
    if(!row.oracleId&&!raw&&!tag&&!found&&original.length<=100){
      const n=normalize(original),comma=n.indexOf(", ");
      const near=comma>=5&&!lib.names.has(n)?lib.subtitles.get(n.slice(comma)):null;
      if(near&&normalize(near.name)[0]===n[0]&&editDistance(n,normalize(near.name))<=2){
        kind="spelling";found=near;
      }
    }
    if(found&&ids.has(found.oracleId)&&kind==="noncard"&&isBasicLandNameV1(found.name)&&
       input.cards.some(c=>c.board==="mainboard"&&c.oracleId===found!.oracleId&&!c.printing)){
      basics.set(found.oracleId,[...(basics.get(found.oracleId)??[]),row]);
      changes.push({kind,original,name:found.name});continue;
    }
    if(!found||ids.has(found.oracleId)){cards.push(row);continue}
    const printing=tag?exportedPrinting(found.name,found.oracleId,tag.set,tag.number):undefined;
    if(tag&&!printing){cards.push(row);continue}
    const copies=raw?.copies??row.copies;
    const command=found.oracleId===commander.oracleId||found.oracleId===partner?.oracleId;
    if(command){
      if(copies!==1||!(tag?.commander||raw)){cards.push(row);continue}
      if(printing){
        if(commander.oracleId===found.oracleId&&!commander.printing)commander={...commander,printing};
        if(partner?.oracleId===found.oracleId&&!partner.printing)partner={...partner,printing};
      }
      changes.push({kind:"commander",original,name:found.name});continue;
    }
    changes.push({kind,original,name:found.name});
    if(kind==="spelling"&&!previewSpelling){cards.push(row);continue}
    ids.add(found.oracleId);
    cards.push({...row,name:found.name,oracleId:found.oracleId,cardKey:deckCardKeyV1(found),
      copies,isLand:found.land,isBasicLand:isBasicLandNameV1(found.name),...(printing?{printing}:{})});
  }
  for(const [id,entries] of basics){
    const i=cards.findIndex(c=>c.board==="mainboard"&&c.oracleId===id);
    if(i>=0){
      const all=[cards[i],...entries];
      cards[i]={...cards[i],copies:all.reduce((sum,c)=>sum+c.copies,0),
        markerIds:[...new Set(all.flatMap(c=>c.markerIds??[]))],
        primaryMarkerId:all.find(c=>c.primaryMarkerId)?.primaryMarkerId??null,
        professor:all.find(c=>c.professor)?.professor??null};
    }
  }
  if(!changes.length&&!trimmed)return {deck:input,changes};
  const deck={...input,...(baselineCards?{baselineCards}:{}),commander,...(partner?{partner}:{}),cards};
  // A bracket stamp or old review describes a different list after a removal.
  if(changes.some(c=>c.kind==="digital")){
    delete deck.measuredBracket;
    delete deck.professorReview;
  }
  return {deck,changes};
}
