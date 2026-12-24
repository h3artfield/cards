import {deckLinks,type DeckMapCard} from "../semantic-visualization/deck-links";
import {mechanicFeatures} from "../semantic-visualization/mechanic-features";
import {deckCommandersV1,type EditableDeckV1} from "./types-v1";
import type {ThemeCard} from "./retheme";
import type {Tool} from "./assistant-tools";

// Compare the entire proposed revision. A card cut by a sibling swap cannot
// be cited as support for the new plan. Links remain hypotheses for review.
export function exchangeImpact(deck:EditableDeckV1,pool:ThemeCard[],tools:Tool[]){
  const pairs=tools.filter(t=>t.type==="swap");
  if(!pairs.length)return;
  const index=new Map(pool.map(c=>[c.name,c]));
  const commanders=deckCommandersV1(deck).map(c=>c.name);
  const cuts=new Set(pairs.map(t=>t.cards[0]));
  const additions=pairs.map(t=>t.cards[1]);
  const names=[...commanders,...deck.cards.filter(c=>c.board==="mainboard").map(c=>c.name)];
  const resolve=(name:string):DeckMapCard=>{
    const card=index.get(name);
    return {name,mv:card?.mv,isCommander:commanders.includes(name),oracleText:card?.text??"",typeLine:card?.types??""};
  };
  const before=names.map(resolve);
  const stacked=new Set(deck.cards.filter(c=>c.board==="mainboard"&&c.copies>1).map(c=>c.name));
  const after=[...before.filter(c=>!cuts.has(c.name)||stacked.has(c.name)),...additions.filter(n=>!names.includes(n)).map(resolve)];
  function describe(cards:DeckMapCard[],focus:string[]){
    const links=deckLinks(cards);
    const features=cards.map(card=>{
      const f=mechanicFeatures(card.oracleText);
      return {card,roles:new Set([...f.outcome,...f.engine,...(/\{T\}:\s*Add\b/i.test(card.oracleText)?["tap for mana"]:[])])};
    });
    return focus.map(name=>{
      const node=features.find(f=>f.card.name===name);
      const unique=[...(node?.roles??[])].filter(k=>!features.some(other=>other!==node&&other.roles.has(k)));
      const connected=links.filter(l=>l.from===name||l.to===name)
        .sort((a,b)=>b.strength-a.strength).slice(0,2)
        .map(l=>[l.from===name?l.to:l.from,l.reason]);
      return {name,mv:node?.card.mv,type:node?.card.typeLine,uniqueDetectedEffects:unique.slice(0,4),possibleLinks:connected};
    });
  }
  const copies=new Map(deck.cards.filter(c=>c.board==="mainboard").map(c=>[c.name,c.copies]));
  const counts=[...new Set([...copies.keys(),...additions])].map(name=>{
    const before=copies.get(name)??0;
    return {name,before,after:before-Number(cuts.has(name))+Number(additions.includes(name))};
  }).filter(r=>r.before>1||r.after>1);
  return {counts,out:describe(before,[...cuts]),incoming:describe(after,additions),
    instructions:"counts gives exact copy totals after applying this batch once to the saved deck. Do not repeat these counts, the app displays them. These are proposed edits. Explain the most important cost as well as the benefit. Check possibleLinks against Oracle before mentioning them; a unique detected effect is not proof there are no other ways to get that effect. Do not replace the proposed names or claim any edit was saved."};
}
