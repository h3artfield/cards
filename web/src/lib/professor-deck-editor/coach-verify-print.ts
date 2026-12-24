import {scryfallFetch} from "../processing/scryfall-client";
import type {Tool} from "./assistant-tools";
import {deckCommandersV1,type EditableDeckV1} from "./types-v1";

// A user-provided summary is useful context, never a source of printing identity.
// Validate the selected UUID, edition, canonical title and Oracle identity together.
export async function verifyPrintingActions(deck:EditableDeckV1,tools:Tool[],request=scryfallFetch){
  const picks=tools.filter(t=>t.type==="printing");
  if(!picks.length)return;
  if(picks.length>1)return "Choose one printing to review at a time.";
  const pick=picks[0];
  const row=[...deckCommandersV1(deck),...deck.cards.filter(c=>c.board==="mainboard")].find(c=>c.name===pick.cards[0]);
  if(!row||!pick.to||!/^[a-f0-9-]{36}$/i.test(pick.to))return "Choose a printing from the current list.";
  try{
    const res=await request("https://api.scryfall.com/cards/"+pick.to,{attempts:1,signal:AbortSignal.timeout(6000)});
    if(res.ok){
      const info=await res.json();
      if(!info.digital&&info.games?.includes("paper")&&info.name===row.name&&info.id===pick.to&&
        (!row.oracleId||row.oracleId===info.oracle_id)&&
        info.set.toUpperCase()+" #"+info.collector_number===pick.name)return;
      return "That printing doesn’t match the card. Choose a new one in Fit Check.";
    }
  }catch{ /* Suppress the tool on lookup failure. */ }
  return "I couldn’t verify that printing with Scryfall. Try again in Fit Check.";
}
