"use client";
import {useEffect,useState} from "react";
import type {EventOrder} from "@/lib/professor-deck-editor/conversation-memory";
import type {Tool} from "@/lib/professor-deck-editor/assistant-tools";
import type {CustomerDeckListEntryV1 as Deck} from "@/lib/professor-deck-editor/deck-list-v1";
import {upcomingEvents} from "@/lib/professor-deck-editor/shop-events";
import {topdeckEvent} from "@/lib/professor-deck-editor/topdeck-export";
import {calendarLocalInput} from "@/lib/store-calendar/date-utils";
import {eventRequiredBracketV1} from "@/lib/store-calendar/event-required-bracket-v1";
import {eventWantsDeckRegistrationV1} from "@/lib/store-calendar/event-wants-deck-registration-v1";
import type {StoreEventPublic} from "@/lib/store-calendar/types";
import { VerifiedDeck } from "./TopDeckEntry";
import "./professor-events.css";

type Matches={rows:StoreEventPublic[];zone:string;published:boolean;source?:string};
export function ProfessorEvents({slug,tool,current,order,remember}:{slug:string;tool:Tool;current?:string;order?:EventOrder;remember?:(key:string,ids:string[])=>void}){
  const [result,show]=useState<Matches>();
  const [decks,load]=useState<Deck[]>();
  const [problem,warn]=useState("");
  const [failure,fail]=useState("");
  const [attempt,retry]=useState(0);
  const [filter,change]=useState(tool);
  const [choice,choose]=useState<{event:string;deck:string}>();
  const [limit,more]=useState(4);
  function refine(patch:Partial<Tool>){
    change({...filter,...patch,name:undefined});
    choose(undefined);
    more(4);
  }
  const store="/s/"+encodeURIComponent(slug);
  useEffect(()=>{
    const ctrl=new AbortController();
    async function read(resource:string){
      const response=await fetch("/api/store/"+encodeURIComponent(slug)+"/"+resource,{signal:ctrl.signal,cache:"no-store"});
      if(!response.ok)throw Error();
      return response.json();
    }
    read("events").then(data=>{
      const zone=data.calendarSettings?.timezone||"America/Chicago";
      if(!Array.isArray(data.events))throw Error();
      new Intl.DateTimeFormat("en-US",{timeZone:zone});
      const rows=data.events;
      if(!ctrl.signal.aborted)show({rows,zone,published:data.published!==false,source:data.topDeckStatus});
    }).catch(()=>{if(!ctrl.signal.aborted)fail("Couldn’t check the shop calendar.")});
    if(tool.from!=="all")read("decks").then(data=>{
      if(!Array.isArray(data.decks)||data.partialFailure)throw Error();
      if(!ctrl.signal.aborted)load(data.decks);
    }).catch(()=>{if(!ctrl.signal.aborted)warn("Couldn’t compare all your saved decks. Check the bracket in the event.")});
    return ()=>ctrl.abort();
  },[slug,tool,attempt]);
  const orderKey=JSON.stringify([filter.from,filter.to,filter.quantity??null]);
  const position=Number(filter.name)||0;
  useEffect(()=>{
    if(!result?.published||!remember||result.source==="unavailable"||result.source==="unconfigured")return;
    if(position&&order?.filter===orderKey)return;
    const matches=upcomingEvents(result.rows,result.zone,filter);
    remember(orderKey,matches.map(event=>event.id));
  },[filter,result,remember,position,orderKey,order?.filter]);
  if(failure)return <p role="alert">{failure} <button type="button" onClick={()=>{fail("");warn("");retry(a=>a+1)}}>Retry</button></p>;
  if(!result)return <p role="status">Checking the shop calendar…</p>;
  const {zone,published}=result;
  const all=upcomingEvents(result.rows,zone,filter);
  const anchored=position>0&&order?.filter===orderKey;
  const rows=!position?all:anchored?all.filter(e=>e.id===order.ids[position-1]):all.slice(position-1,position);
  const when=new Intl.DateTimeFormat("en-US",{timeZone:zone,weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
  const active=current?decks?.find(d=>d.deckId===current):undefined;
  return <section className="prof-events" aria-label="Shop events">
    <strong>{filter.from==="topdeck"?"TopDeck.gg on the shop calendar":filter.from==="commander"?"Commander at the shop":filter.from==="magic"?"Magic at the shop":"Shop calendar"}</strong>
    {result.source&&<small>{result.source==="current"?"Tournament data from ":"Live event lookup unavailable. Check "}<a href="https://topdeck.gg/thegamelodge" target="_blank" rel="noopener noreferrer">TopDeck.gg ↗</a></small>}
    {position>0&&<button type="button" onClick={()=>refine({})}>{rows.length?"Event #"+position:anchored?"The earlier event #"+position+" is unavailable. No replacement selected.":"No event at #"+position+" in the current results"} · Show all dates</button>}
    {published&&<div className="prof-event-filters">
      {filter.from==="topdeck"&&<button type="button" onClick={()=>refine({from:"commander"})}>Include local Commander nights</button>}
      {filter.from==="commander"&&<button type="button" onClick={()=>refine({from:"topdeck"})}>TopDeck.gg links</button>}
      {filter.to!=="upcoming"&&<button type="button" onClick={()=>refine({to:"upcoming"})}>{filter.to} ×</button>}
      <select aria-label="Event bracket" value={filter.quantity??""} onChange={e=>refine({quantity:Number(e.target.value)||undefined})}>
        <option value="">All brackets</option>
        {[1,2,3,4,5].map(n=><option key={n} value={n}>Bracket {n}</option>)}
      </select>
    </div>}
    {!published?<p>This store’s calendar isn’t published.</p>:!rows.length?<p>{filter.from==="topdeck"?"No matching TopDeck.gg links on this calendar.":filter.quantity?"No upcoming matches with this bracket listed.":"No upcoming matches for this search."}</p>:<>
      {problem&&<p>{problem}</p>}
      {rows.slice(0,limit).map((event,i)=>{
        const month=calendarLocalInput(new Date(event.startAt),zone).slice(0,7);
        const link=store+"/calendar?"+new URLSearchParams({event:event.id,month});
        const required=eventRequiredBracketV1(event);
        const td=topdeckEvent(event.topDeck?.url??event.signupUrl);
        const wants=eventWantsDeckRegistrationV1(event);
        const fit=required&&decks?.filter(d=>d.registrationBracket===required&&!d.registrationBracketStale);
        const selected=choice?.event===event.id?decks?.find(d=>d.deckId===choice.deck):
          (position||rows.length===1)?active:undefined;
        return <article key={event.id}>
          <time dateTime={event.startAt}>{event.allDay?calendarLocalInput(new Date(event.startAt),zone).slice(0,10)+" · All day":when.format(new Date(event.startAt))}{event.cost!=null&&(event.cost===0?" · Free":" · $"+event.cost.toFixed(2))}</time>
          <b><span aria-hidden="true">{position||i+1}. </span><span>{event.title}</span></b>
          <span>{td?"TopDeck.gg":event.signupUrl?"Shop calendar · External link available":"Shop calendar"}
            {required?" · Bracket "+required:wants?" · No bracket listed":""}
            {event.spotsRemaining===0?" · Full":event.spotsRemaining!=null?" · "+event.spotsRemaining+" spots left":""}</span>
          {required&&active&&<span>{active.registrationBracketStale||!active.registrationBracket?"Recheck this deck’s bracket.":active.registrationBracket===required?"This deck matches the listed bracket.":"This deck is bracket "+active.registrationBracket+" and does not match."}</span>}
          {fit&&<details><summary>{fit.length} saved {fit.length===1?"deck matches":"decks match"} this bracket</summary>
            {fit.map(d=><p key={d.deckId}>{d.deckName||d.commanderName}</p>)}
            <small>Bracket only. The event may have other requirements.</small>
          </details>}
          {td&&event.topDeck?.commander!==false&&!!decks?.length&&<>
            <label className="prof-event-review">Check a saved deck
              <select aria-label={"Deck for "+event.title} value={selected?.deckId??""}
                onChange={e=>choose({event:event.id,deck:e.target.value})}>
                <option value="">Choose a deck…</option>
                {decks.map(deck=><option value={deck.deckId} key={deck.deckId}>
                  {deck.deckName||deck.commanderName}{deck.registrationBracket&&!deck.registrationBracketStale?" · B"+deck.registrationBracket:" · Unchecked"}
                </option>)}
              </select>
            </label>
            {selected&&<div className="td-panel td-inline">
              {!required&&<p>No specific bracket is listed. Confirm the organizer’s rules before registering.</p>}
              <VerifiedDeck key={event.id+"|"+selected.deckId} slug={slug} deck={selected} event={{...event,signupUrl:td}}/>
            </div>}
          </>}
          <a href={link}>{td&&event.topDeck?.commander!==false?"Prepare list for TopDeck.gg":wants?"View event and choose a deck":"View event details"} →</a>
        </article>;
      })}
      {rows.length>limit&&<button type="button" onClick={()=>more(n=>n+4)}>Show more dates</button>}
    </>}
    {filter.from==="topdeck"&&!result.source&&<a target="_blank" rel="noreferrer noopener" href={slug==="the-game-lodge"?"https://topdeck.gg/thegamelodge":"https://topdeck.gg/"}>{slug==="the-game-lodge"?"The Game Lodge on TopDeck.gg":"Check TopDeck.gg"} ↗</a>}
    <a href={store+"/calendar"}>Full calendar →</a>
  </section>
}
