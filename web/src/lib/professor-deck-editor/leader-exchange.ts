import {deckCardKeyV1,type EditableDeckV1} from "./types-v1";
import type {DeckEditOpV1} from "./ops-v1";
import type {Tool} from "./assistant-tools";

// One explicit, undoable command-zone change. Never delete the old leader.
export function leaderExchange(deck:EditableDeckV1,t:Tool,locked:string[]) {
  const picked=t.leader, name=t.cards[0], old=deck.commander;
  if(!picked||deck.partner||!name||!old.oracleId||locked.includes(name)||locked.includes(old.name))return;
  const row=deck.cards.find(c=>c.oracleId===picked.id);
  if(!!row!==picked.inDeck||row&&(row.board!=="mainboard"||row.copies!==1||row.markerIds?.length))return;
  const ops:DeckEditOpV1[]=[{op:"setCommander",name,oracleId:picked.id,colorIdentity:picked.ci}];
  const undo:DeckEditOpV1[]=[{op:"setCommander",name:old.name,oracleId:old.oracleId,colorIdentity:old.colorIdentity}];
  if(!picked.inDeck){
    ops.push({op:"moveCard",cardKey:deckCardKeyV1(old),board:"considering"});
    undo.push({op:"removeCard",cardKey:deckCardKeyV1({name,oracleId:picked.id})});
  }
  return {ops,undo,message:name+" leads the deck. "+old.name+(picked.inDeck?" moved to the main deck.":" is on the bench.")};
}
