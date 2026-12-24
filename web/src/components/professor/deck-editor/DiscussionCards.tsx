import {useState} from "react";
import {scryfallNamedImageUrl} from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import type {DiscussionCard} from "@/lib/professor-deck-editor/discussion-cards";
import "./discussion-cards.css";

export function DiscussionCards({cards,main,draft}:{cards:DiscussionCard[];main:string[];draft:(q:string)=>void}){
  const [selected,set]=useState(0);
  const card=cards[selected]??cards[0];
  if(!card)return null;
  const inDeck=main.includes(card.name);
  return <section className="pc-discussion" aria-label="Cards in this answer">
    <div className="pc-picks">
      {cards.map((c,i)=><button type="button" key={c.name} aria-pressed={card===c} onClick={()=>set(i)}>
        <span>{i+1}</span>{c.name}
      </button>)}
    </div>
    <div className="pc-reading">
      <a href={"https://scryfall.com/search?q="+encodeURIComponent('!"'+card.name+'" game:paper')} target="_blank" rel="noopener noreferrer" aria-label={"See paper printings of "+card.name}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={card.name} alt={card.name} src={scryfallNamedImageUrl(card.name)} loading="lazy" referrerPolicy="no-referrer"/>
      </a>
      <div aria-live="polite">
        <span>{inDeck?"In this deck":"Outside the deck"}{card.cost?"  ·  "+card.cost:""}</span>
        <h4>{card.name}</h4>
        <strong>{card.types}{card.power!=null&&card.toughness!=null?" · "+card.power+"/"+card.toughness:""}</strong>
        <div className="pc-oracle">{card.text||"No printed rules text."}</div>
      </div>
    </div>
    <div className="pc-picks">
      <button type="button" onClick={()=>draft("How does "+card.name+" interact with my commander and the other cards in this list?")}>Explain interactions</button>
      <button type="button" onClick={()=>draft(inDeck?"What would I lose by replacing "+card.name+"? Preview a better alternative for my current plan.":"What would you cut for "+card.name+"? Preview the swap and check my mana.")}>{inDeck?"Find a replacement":"Find a cut"}</button>
      <button type="button" onClick={()=>draft("Which printings of "+card.name+" do I own and which does my store have?")}>Check printings</button>
    </div>
  </section>
}
