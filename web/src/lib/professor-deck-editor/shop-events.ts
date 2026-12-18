import { calendarLocalInput } from "../store-calendar/date-utils";
import { eventRequiredBracketV1 } from "../store-calendar/event-required-bracket-v1";
import { eventWantsDeckRegistrationV1 } from "../store-calendar/event-wants-deck-registration-v1";
import { isStoreClosure } from "../store-calendar/signup-utils";
import type { StoreEventPublic } from "../store-calendar/types";
import { topdeckEvent } from "./topdeck-export";
import type { Tool } from "./assistant-tools";

const weekdays = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
const channels = new Map([
  ["commander","Commander"], ["topdeck","TopDeck.gg"], ["magic","Magic"], ["all","All events"],
]);
const relativeDates = new Set([
  "today", "tomorrow", "weekend", "next weekend", "upcoming", ...weekdays, ...weekdays.map(d=>d+"s"),
]);
const validDay = (s:string) => relativeDates.has(s) ||
  (/^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0,10)===s);
const positions = ["first","second","third","fourth","fifth","sixth","seventh","eighth","ninth","tenth"];

export function eventReceipt(t:Tool,deck?:{total:number;bracket?:number|null}) {
  const filters = ["Event search", channels.get(t.from??"commander"), t.to??"upcoming",
    t.quantity?"Bracket "+t.quantity:"All brackets", t.name?"Event #"+t.name:""].filter(Boolean);
  const action=t.from==="topdeck"
    ?"Review the event and your deck first. Sign in on TopDeck.gg, register, then paste and confirm the list there."
    :"Open an event to check signup details and choose a deck if requested.";
  const review=deck
    ? "Your deck has "+deck.total+" cards including the command zone. "+(
        deck.total!==100?"Commander requires 100.":
        !deck.bracket?"Check the bracket on this revision.":
        t.quantity&&deck.bracket!==t.quantity
          ?"Its verified bracket "+deck.bracket+" differs from your bracket "+t.quantity+" filter."
          :"Its verified bracket is "+deck.bracket+"."
      )+"\n":"";
  return filters.join(" · ")+"\n"+review+action+" I haven’t signed you up or submitted a deck.";
}

// The prior search only supplies read-only filters. Never trust a past result as
// proof of availability, eligibility, or authorization to register.
const eventNoun=/\b(?:events?|tournaments?|fnm|friday night magic|top[ -]?deck(?:\.gg)?|commander nights?|league nights?)\b/i;
function lastSearch(history:readonly {role:string;content:string}[]|undefined,latest:string) {
  const returning=eventNoun.test(latest)&&
    /\b(?:return|back|earlier|previous|again|you (?:found|showed|listed)|same|that|those|original)\b/i.test(latest);
  // An unrelated positional reference still belongs to the latest topic.
  // Cross a topic boundary only when the player points back to an event.
  let previous:string|undefined;
  for(let i=(history?.length??0)-1;i>=0;i--){
    const message=history![i];
    if(message.role==="user"){
      if(/\b(?:forget|clear|drop|cancel) (?:the |that |this )?(?:event|tournament|fnm|calendar)\b/i.test(message.content))return;
      continue;
    }
    if(message.role!=="assistant")continue;
    if(!returning||message.content.startsWith("Event search · ")){
      previous=message.content.split("\n")[0];
      break;
    }
  }
  if(!previous?.startsWith("Event search · "))return;
  const [,label,day,bracket,position]=previous.split(" · ");
  const from=[...channels].find(([,v])=>v===label)?.[0];
  if(!from||!validDay(day)||!/^All brackets$|^Bracket [1-5]$/.test(bracket))return;
  return {from,day,quantity:Number(bracket.slice(-1))||undefined,
    name:position?.match(/^Event #(\d{1,3})$/)?.[1]};
}

function eventPosition(latest:string){
  // A weekday may identify a prior series ("the second Friday event").
  // Strip the modifier only before an event noun, never before a card.
  const withoutDay=latest.replace(/\b(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\s+(?=(?:event|tournament|commander night|league night|topdeck event)\b)/gi,"");
  const ordinal=withoutDay.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d{1,3}(?:st|nd|rd|th)) (?:one|event|option|result|tournament|date|listing|fnm|friday night magic|commander night|league night|topdeck event)\b/i)?.[1]?.toLowerCase();
  return ordinal?String(positions.includes(ordinal)?positions.indexOf(ordinal)+1:parseInt(ordinal,10)):
    latest.match(/\b(?:event|result|option|tournament|fnm)\s*#?\s*(\d{1,3})\b/i)?.[1];
}

// When OpenAI answered a direct reference in prose without requesting results,
// the preceding event search can still be replayed for a read-only preview.
export function eventReference(latest:string,history?:readonly {role:string;content:string}[]):Tool[] {
  const prior=lastSearch(history,latest);
  if(!prior)return [];
  const name=eventPosition(latest)??(eventNoun.test(latest)&&/\b(?:return|back|earlier|same|that)\b/i.test(latest)?prior.name:undefined);
  if(!name||/\b(?:cards?|printings?|versions?|swaps?|combos?|cart|price per copy)\b/i.test(latest))return [];
  return [eventQuery({from:prior.from,to:prior.day,quantity:prior.quantity,name},latest,history)];
}

export function eventQuery(
  x: Pick<Tool,"from"|"to"|"quantity"|"name">,
  latest="",
  history?:readonly {role:string;content:string}[],
): Tool {
  if ((x.from!=null&&typeof x.from!=="string")||(x.to!=null&&typeof x.to!=="string"))
    throw Error("Please specify a calendar and a day.");
  const prior=lastSearch(history,latest);
  const source=x.from?.trim().toLowerCase() || "commander";
  const linked=/\btop[ -]?deck\b/i.test(latest);
  const dropProvider=/\b(?:not|not just|no|forget|outside|besides|skip|ignore|goodbye|without|drop|except)[, ]+(?:the )?top[ -]?deck\b|\b(?:all|include|only|just) (?:the )?local\b/i.test(latest);
  const nextWeekend=/\bnext weekend\b/i.test(latest)&&!/\bnot next weekend\b/i.test(latest);
  const dayWord=latest.match(/\b(?:this |coming |upcoming )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)(s?)\b/i);
  const absolute=/\b\d{4}-\d{2}-\d{2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\s+\d/i.test(latest);
  const mentions=[...latest.matchAll(/\b(?:b|bracket)\s*([1-5])\b/gi)];
  const bracket=mentions.length===1 && !/\b(?:except|not|without) (?:b|bracket)\s*[1-5]\b/i.test(latest)?mentions[0]:undefined;
  const clearBracket=/\b(?:all|any|no|every|regardless of) brackets?\b|\b(?:remove|clear|ignore|drop|forget|skip|without) (?:the |that |my )?bracket\b/i.test(latest);
  const explicit=eventPosition(latest);
  const wholeList=/\b(?:all (?:of )?(?:(?:the|these|those) )?(?:events|tournaments|dates|results|options|matches|(?:sun|mon|tues|wednes|thurs|fri|satur)days|them)|(?:full|entire|whole) (?:list|schedule|calendar))\b/i.test(latest);
  const resume=!!prior&&eventNoun.test(latest)&&/\b(?:return|back|earlier|same|that|those)\b/i.test(latest);
  const suggested=typeof x.name==="string"?x.name.match(/^#?([1-9]\d{0,2})$/)?.[1]:undefined;
  // A bracket number is never evidence of a position in the result list.
  const index=wholeList?undefined:explicit??(resume?prior?.name:undefined)??
    (bracket&&suggested===bracket[1]&&!/#\d|\bnumber \d/i.test(latest)?undefined:suggested);
  // A single date label on an ordinal points into the original ordered series.
  // Selecting "the third Friday event" must not truncate that series to this week.
  const sameSeries=!!prior&&!!dayWord&&!!index&&!absolute&&
    dayWord[0].toLowerCase()===dayWord[1].toLowerCase()&&prior.day===dayWord[1].toLowerCase()+"s";
  const reference=!!prior&&!!index&&!absolute&&(!dayWord||sameSeries)&&!nextWeekend&&!/\b(?:today|tomorrow|weekend|upcoming)\b/i.test(latest);
  const retainDay=reference||(wholeList&&resume&&!absolute&&!dayWord&&!nextWeekend&&!/\b(?:today|tomorrow|weekend|upcoming)\b/i.test(latest))||/\b(?:same|keep (?:that|the)|that) (?:date|day|weekend|filters?)\b/i.test(latest);
  let from=source;
  if(dropProvider)from=source==="topdeck"?"commander":source;
  else if(linked)from="topdeck";
  else if(prior&&(reference||retainDay||clearBracket))from=prior.from;
  else if(source==="topdeck"&&latest&&prior?.from!=="topdeck")from="commander";
  let to=x.to?.trim().toLowerCase()||"upcoming";
  if(nextWeekend)to="next weekend";
  else if(sameSeries&&prior)to=prior.day;
  else if(dayWord&&!absolute&&!/\bnot (?:this )?(?:sun|mon|tues|wednes|thurs|fri|satur)day\b/i.test(latest))
    to=(dayWord[1]+dayWord[2]).toLowerCase();
  else if(prior&&retainDay)to=prior.day;
  // A model can encode a weekday index as quantity. An unrequested bracket
  // would hide the actual event. Only use a grounded bracket or prior filter.
  const spelled=latest.match(/\bbracket[ -](one|two|three|four|five)\b/i);
  const quantity=bracket?Number(bracket[1]):clearBracket?undefined:
    spelled?["one","two","three","four","five"].indexOf(spelled[1].toLowerCase())+1:
    reference||retainDay?prior?.quantity:!latest.trim()?x.quantity:
    prior?.quantity===x.quantity?prior?.quantity:undefined;
  if(!channels.has(from)||!validDay(to)||
    (quantity!=null&&(!Number.isSafeInteger(quantity)||quantity<1||quantity>5))||
    (index&&!/^[1-9]\d{0,2}$/.test(index)))
    throw Error("Choose a calendar day, a weekend or upcoming events and an optional bracket from 1 to 5.");
  return {type:"events",cards:[],from,to,...(quantity?{quantity}:{}),...(index?{name:index}:{})};
}

export function upcomingEvents(rows:StoreEventPublic[],zone:string,query:Tool,now=Date.now()){
  const today=calendarLocalInput(new Date(now),zone).slice(0,10);
  // Work in calendar days so a clock change cannot move a Sunday to Monday.
  const base=Date.parse(today);
  const day=new Date(base).getUTCDay();
  const throughSunday=(7-day)%7;
  return rows.filter(e=>{
    if(e.published===false||isStoreClosure(e)||!(Date.parse(e.startAt)>now))return false;
    const commander=e.topDeck?.commander??eventWantsDeckRegistrationV1(e);
    if(query.from==="topdeck"&&!topdeckEvent(e.topDeck?.url ?? e.signupUrl))return false;
    if(query.from==="commander"&&!commander)return false;
    if(query.from==="magic"&&!commander&&!["magic","standard","prerelease","set_release"].includes(e.category))return false;
    if(query.quantity&&eventRequiredBracketV1(e)!==query.quantity)return false;
    if(query.to==="upcoming")return true;
    const date=calendarLocalInput(new Date(e.startAt),zone).slice(0,10);
    const gap=(Date.parse(date)-base)/86400000;
    switch(query.to){
      case "today":return gap===0;
      case "tomorrow":return gap===1;
      case "weekend":return gap>=throughSunday-1&&gap<=throughSunday;
      case "next weekend":return gap>=throughSunday+6&&gap<=throughSunday+7;
      default:{
        const weekday=weekdays[new Date(date).getUTCDay()];
        return query.to===date||weekday+"s"===query.to||(gap<7&&weekday===query.to);
      }
    }
  }).sort((a,b)=>Date.parse(a.startAt)-Date.parse(b.startAt));
}
