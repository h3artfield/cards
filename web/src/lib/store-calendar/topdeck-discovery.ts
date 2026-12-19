import { calendarLocalInput } from "./date-utils";
import { isStoreClosure } from "./signup-utils";
import { topdeckEvent } from "../professor-deck-editor/topdeck-export";
import type { StoreEventPublic, TopDeckFeedStatus } from "./types";

// Public “Copy store ID” on https://topdeck.gg/thegamelodge. The API requires
// the organizer UID, not the site's handle or an approximate venue search.
export const LODGE_ORGANIZER = "cCQxphn9B0fEJskBy4heP7gsGhG2";
const PAGE_SIZE = 50;
const MAX_PAGES = 10;
const MAX_AGE = 5 * 60_000;
const RETRY = 60_000;
type Tournament = {
  tid: string; name: string; game: string; format: string;
  startDate: number; endDate?: number | null;
  registeredCount?: number | null; capacity?: number | null;
};
export type TournamentFeed = {status: TopDeckFeedStatus; tournaments: Tournament[]};
const unavailable: TournamentFeed = {status:"unavailable",tournaments:[]};

function valid(row: Tournament) {
  return row && typeof row.tid==="string" && /^[\w-]{1,250}$/.test(row.tid)
    && typeof row.name==="string" && row.name.trim() && typeof row.game==="string"
    && typeof row.format==="string" && Number.isSafeInteger(row.startDate)
    && row.startDate>0 && row.startDate<253402300800;
}

// Cache only the organizer's public projection, never players or staff records.
// Simultaneous deck cards, calendar and assistant lookups share one request.
export function createTopDeckReader(request:typeof fetch, clock=Date.now) {
  let cached: {until:number; value:TournamentFeed}|undefined;
  let pending: Promise<TournamentFeed>|undefined;
  async function refresh(key:string):Promise<TournamentFeed>{
    const seen = new Map<string,Tournament>();
    const signal = AbortSignal.timeout(5500);
    // A provider listing can begin before the actual session. Keep the same-day link available.
    const start = Math.floor(clock()/1000)-86400;
    let ttl = RETRY;
    try {
      for(let page=1;page<=MAX_PAGES;page++){
        const params = new URLSearchParams({organizer:LODGE_ORGANIZER, start:String(start),
          page:String(page),perPage:String(PAGE_SIZE),sort:"date"});
        const result=await request("https://topdeck.gg/api/v2/tournaments?"+params,{
          headers:{Authorization:key,Accept:"application/json"},signal,redirect:"error",cache:"no-store"
        });
        if(!result.ok){
          const retry=result.headers.get("Retry-After");
          if(retry)ttl=Math.max(RETRY,Number(retry)*1000 || Date.parse(retry)-clock() || 0);
          throw Error("TopDeck unavailable");
        }
        const data=await result.json();
        if(!Array.isArray(data.tournaments)||!Number.isSafeInteger(data.found)||data.found<0)
          throw Error("Bad tournament response");
        for(const item of data.tournaments){
          if(!valid(item))continue;
          const {tid,name,game,format,startDate,endDate,registeredCount,capacity}=item;
          seen.set(tid,{tid,name,game,format,startDate,endDate,registeredCount,capacity});
        }
        if(page*PAGE_SIZE>=data.found){
          const value:TournamentFeed={status:"current",tournaments:[...seen.values()]};
          cached={until:clock()+MAX_AGE,value};
          return value;
        }
        if(!data.tournaments.length)break;
      }
    } catch {
      // No stale registration links on outage. Local calendar still works.
    }
    cached={until:clock()+ttl,value:unavailable};
    return unavailable;
  }
  return async (storeId:string,key?:string):Promise<TournamentFeed|undefined>=>{
    if(storeId!=="the-game-lodge")return;
    if(!key?.trim())return {status:"unconfigured",tournaments:[]};
    if(cached&&clock()<cached.until)return cached.value;
    pending??=refresh(key.trim()).finally(()=>{pending=undefined});
    return pending;
  };
}

export const readTopDeck = createTopDeckReader((input,opts)=>fetch(input,opts));

function titleKey(title:string){
  return title.toLowerCase().replace(/friday night magic/g,"fnm").replace(/[^a-z0-9]+/g," ").trim();
}

export function withTopDeckEvents(
  local:StoreEventPublic[], feed:TournamentFeed|undefined, zone:string,
  range?:{from:string;to:string}|null, now=Date.now()
): StoreEventPublic[] {
  if(feed?.status!=="current")return local;
  const day=(iso:string)=>calendarLocalInput(new Date(iso),zone).slice(0,10);
  const closed=new Set(local.filter(isStoreClosure).map(e=>day(e.startAt)));
  const events=[...local];
  const linked=new Set(local.map(e=>topdeckEvent(e.signupUrl)));
  const stamp=new Date(now).toISOString();
  for(const row of feed.tournaments){
    if(!valid(row))continue;
    const url="https://topdeck.gg/event/"+row.tid;
    if(linked.has(url))continue;
    const startAt=new Date(row.startDate*1000).toISOString();
    if(range&&(startAt<range.from||startAt>=range.to))continue;
    const date=day(startAt);
    if(closed.has(date))continue;
    const end=row.endDate;
    const hasEnd=typeof end==="number"&&Number.isSafeInteger(end)&&end>row.startDate&&end<253402300800;
    const endAt=new Date(hasEnd?end*1000:row.startDate*1000+1).toISOString();
    const magic=row.game==="Magic: The Gathering";
    const commander=magic&&/\b(?:c?edh|commander)\b/i.test(row.format);
    const details={url,game:row.game,format:row.format,commander,externalOnly:true,startOnly:!hasEnd};
    // The published store schedule owns start/end, bracket, capacity and local signup.
    // Normalize the two names used for the same organized FNM. The separate
    // all-day prize-supported Commander entry must stay independent.
    const sessionKey=(title:string)=>titleKey(title).replace(/^fnm organized play commander$/, "fnm commander");
    const sameDay=local.filter(e=>!isStoreClosure(e)&&!topdeckEvent(e.signupUrl)&&
      e.storeId==="the-game-lodge"&&day(e.startAt)===date&&sessionKey(e.title)===sessionKey(row.name));
    const exact=sameDay.filter(e=>Date.parse(e.startAt)===Date.parse(startAt));
    const matches=exact.length?exact:sameDay;
    if(matches.length===1){
      const index=events.indexOf(matches[0]);
      if(index>=0){
        events[index]={...matches[0],topDeck:{...details,externalOnly:false,startOnly:false}};
        linked.add(url);
        continue;
      }
    }
    const started = row.startDate * 1000;
    const ends = hasEnd ? end * 1000 : started + 12 * 3600_000;
    if (ends <= now) continue;
    const signupCount=Number.isSafeInteger(row.registeredCount)&&row.registeredCount!>=0?row.registeredCount!:0;
    const capacity=Number.isSafeInteger(row.capacity)&&row.capacity!>0?row.capacity!:null;
    events.push({
      id:"topdeck-"+row.tid,storeId:"the-game-lodge",title:row.name.trim(),
      category:commander?"commander":magic?"magic":"other",startAt,endAt,signupUrl:url,
      published:true,createdAt:stamp,updatedAt:stamp,capacity,signupCount,
      spotsRemaining:capacity==null||row.registeredCount==null?null:Math.max(0,capacity-signupCount),
      topDeck:details
    });
    linked.add(url);
  }
  return events.sort((a,b)=>Date.parse(a.startAt)-Date.parse(b.startAt));
}
