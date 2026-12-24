import { createHash } from "node:crypto";
import { getAdminFirestore } from "./firebase/admin";
import { emptyWorkspace, type PlayerSnapshot, type Field } from "./player-workspace";
import { readRules } from "./professor-deck-editor/coach-goals";
import { parseStoredCart } from "./store-inventory/cart";
import { parseStoredPile } from "./store-inventory/pile";

const account = ["theme","around","setup","start","order","folders","shelf","binder","display","copies","group","sort","sale","cart","pile"];
const deck = ["plan","style","pins","games","watch"];
type Owner = {customerId:string; storeId:string; deckId:string};
const memory = new Map<string, PlayerSnapshot>();
const id = (o:Owner) => createHash("sha256").update(JSON.stringify([o.storeId,o.customerId,o.deckId])).digest("hex");
const records = "customerPlayerWorkspaces";
const object = (v:unknown): v is Record<string,unknown> => !!v && typeof v==="object" && !Array.isArray(v);
const text = (x:unknown):x is string => typeof x==="string" && x.length<=512;
const list = (v:unknown,max=2000) => Array.isArray(v) && v.length<=max && v.every(text);
const integer = (v:unknown,min:number,max:number) => typeof v==="number" && Number.isSafeInteger(v) && v>=min && v<=max;

export function validField(isDeck:boolean, key:string, v:unknown): key is Field {
  if (!(isDeck?deck:account).includes(key) || v===undefined) return false;
  const json = JSON.stringify(v);
  if (Buffer.byteLength(json)>384000) return false;
  switch(key) {
    case "theme":return v==="light"||v==="dark";
    case "around": case "start": case "setup": {
      if(v===null)return true;
      if(!object(v)||json.length>100000)return false;
      if(v.commander!==null && (!object(v.commander)|| !text(v.commander.slug)||!text(v.commander.name)))return false;
      if(key==="around")return integer(v.target,1,5)&&Array.isArray(v.seeds)&&v.seeds.length<=30&&
        v.seeds.every(s=>object(s)&&text(s.name)&&text(s.oracleId)&&list(s.colorIdentity,6));
      if(key==="start")return text(v.mode)&&["manual","import","professor","cards"].includes(v.mode)&&
        [v.deckName,v.decklist,v.question].every(x=>typeof x==="string");
      const budget=v.budget;
      return integer(v.bracket,1,5)&&text(v.playstyleId)&&text(v.commanderStyleId)&&text(v.winPreferenceId)&&
        text(v.fitPriority)&&["theme","performance",""].includes(v.fitPriority)&&typeof v.professorChoosesThemes==="boolean"&&
        (v.builder==="professor"||v.builder==="table")&&(v.setupMode==="build"||v.setupMode==="optimize")&&
        [v.customTheme,v.deckPreferencesText,v.importText].every(x=>typeof x==="string")&&
        list(v.selectedThemeIds,100)&&list(v.preferSemanticIds,100)&&list(v.avoidSemanticIds,100)&&
        object(budget)&&typeof budget.missing==="boolean"&&typeof budget.premium==="boolean"&&
        ["Lands","Nonlands","Total"].every(k=>{const row=budget[k];return object(row)&&text(row.min)&&text(row.max)});
    }
    case "display": return text(v) && ["Grid","Fans","List","Stacks"].includes(v);
    case "copies": return v==="expanded" || v==="collapsed";
    case "group": return text(v) && ["Type","Type and Tag","All cards","Artist","Subtype","Mana value"].includes(v);
    case "sort": return text(v) && ["name","mana","artist","type","color"].includes(v);
    case "binder": return text(v) && ["artist","type","newest","name","set","quantity","color","cmc","rarity"].includes(v);
    case "shelf": return object(v) && text(v.sort) && ["manual","bracket","structure","fit","owned"].includes(v.sort) && typeof v.ascending==="boolean";
    case "sale": case "order": return list(v,5000);
    case "folders": return object(v) && Array.isArray(v.folders) && v.folders.length<=500 &&
      v.folders.every(f=>object(f)&&text(f.name)&&text(f.id)) && object(v.membership) &&
      Object.entries(v.membership).every(([k,val])=>text(k)&&text(val));
    case "cart": case "pile": {
      if(!Array.isArray(v) || v.length>1000 || (key==="cart"?parseStoredCart(json):parseStoredPile(json)).length!==v.length) return false;
      return v.every(item=>object(item) && text(item.name) && text(item.inventoryItemId) &&
        (key==="cart"?integer(item.quantity,1,99)&&integer(item.maxQuantity,1,10000000)&&Number.isFinite(item.unitPrice)&&Number(item.unitPrice)>=0:
          integer(item.qty,1,100000)&&list(item.colorIdentity,6)) &&
        Object.entries(item).every(([k,x])=> k==="colorIdentity"?list(x,6):
          typeof x==="string"?x.length<=4096 && (!/url$/i.test(k)||!x||/^(https:\/\/|\/[^/])/i.test(x)):
          x===null||typeof x==="boolean"||Number.isFinite(x)));
    }
    case "plan": {
      if(v===null)return true;
      if(!object(v)||!readRules(v))return false;
      const c=v.comparison;
      if(c===undefined)return true;
      const pairs=(rows:unknown,n:number)=>Array.isArray(rows)&&rows.length<=n&&
        rows.every(row=>object(row)&&text(row.add)&&text(row.out));
      return object(c)&&integer(c.revision,0,Number.MAX_SAFE_INTEGER)&&pairs(c.refs,3)&&
        (c.history===undefined||pairs(c.history,100))&&(c.previous===undefined||pairs(c.previous,3))&&
        (c.focus===undefined||integer(c.focus,0,100))&&
        (c.topic===undefined||["supply","holdings","oracle","explain"].includes(String(c.topic)));
    }
    case "style": return v===null || (object(v) && text(v.budget) && list(v.locked,300) &&
      !!readRules({goal:v.goal,lane:v.lane,turn:4,owned:false,cap:null,target:3,protect:[],reject:[],locks:[]}) && v.lane!==null);
    case "pins": return object(v)&&list(v.ids,500)&&integer(v.until,0,Number.MAX_SAFE_INTEGER);
    case "games": return Array.isArray(v)&&v.length<=150&&v.every(g=>object(g)&&text(g.at)&&text(g.version)&&text(g.lesson)&&typeof g.won==="boolean"&&integer(g.turn,1,99)&&integer(g.players,2,6));
    case "watch": return object(v)&&text(v.at)&&text(v.version)&&Number.isFinite(v.floor)&&Array.isArray(v.notices)&&
      v.notices.every(x=>typeof x==="string"&&x.length<=8192)&&object(v.prices)&&Object.values(v.prices).every(Number.isFinite);
    default: return false;
  }
}

export function mergeField(prev:PlayerSnapshot,key:Field,value:unknown,version:number) {
  if ((prev.versions[key]??0)!==version) return null;
  return {versions:{...prev.versions,[key]:version+1},values:{...prev.values,[key]:value}} as PlayerSnapshot;
}

// Serialize the allowlisted preferences as JSON. User labels are never database field paths.
function decode(json:unknown):PlayerSnapshot {
  return typeof json==="string"?JSON.parse(json):emptyWorkspace();
}
export async function playerWorkspace(owner:Owner, edit?:{key:Field;value:unknown;version:number}) {
  const db=getAdminFirestore(), key=id(owner);
  function run(prev:PlayerSnapshot, save:(next:PlayerSnapshot)=>void) {
    if(!edit)return {status:200,snapshot:prev};
    const next=mergeField(prev,edit.key,edit.value,edit.version);
    if(!next)return {status:409,snapshot:prev};
    if(Buffer.byteLength(JSON.stringify(next))>900000)return {status:413,snapshot:prev};
    save(next);
    return {status:200,snapshot:next};
  }
  if(!db && process.env.NODE_ENV==="production")throw new Error("Account storage unavailable");
  if(!db)return run(memory.get(key)??emptyWorkspace(),next=>memory.set(key,next));
  const ref=db.collection(records).doc(key);
  if(!edit)return run(decode((await ref.get()).data()?.json),()=>{});
  return db.runTransaction(async tx=>run(decode((await tx.get(ref)).data()?.json),
    next=>{tx.set(ref,{...owner,json:JSON.stringify(next)})}));
}
