import type {Piece} from "./workshop";
export type Zone="hand"|"battlefield"|"graveyard"|"exile"|"library"|"command";
export type Spot={x:number;y:number};
export type TableCard={
  id:string;piece:Piece;zone:Zone;tapped:boolean;faceDown:boolean;
  counters:number;note:string;token:boolean;x?:number;y?:number;
};
export type Table={cards:TableCard[];turn:number;life:number;lands:number;started:boolean;message:string};
export type TableHistory={now:Table;past:Table[]};
export function makeCard(piece:Piece,zone:Zone,id:string):TableCard{
  return {id,piece,zone,tapped:false,faceDown:false,counters:0,note:"",token:false};
}
export function startTable(hand:Piece[],library:Piece[],commanders:Piece[],kept=false):Table{
  const rows=(pieces:Piece[],zone:Zone)=>pieces.map((p,i)=>makeCard(p,zone,zone+i));
  return {turn:1,life:40,lands:0,started:kept,message:"",
    cards:[...rows(commanders,"command"),...rows(hand,"hand"),...rows(library,"library")]};
}
export function record(history:TableHistory,next:Table):TableHistory{
  if(next===history.now)return history;
  return {now:next,past:[...history.past,history.now].slice(-60)};
}
export function undo(history:TableHistory):TableHistory{
  const now=history.past.at(-1);
  return now?{now,past:history.past.slice(0,-1)}:history;
}
// The opening-hand planner puts mulligan selections at the END. Always draw from the front.
export function draw(table:Table,advance=false):Table{
  const top=table.cards.find(c=>c.zone==="library");
  if(!top&&!advance)return table;
  const cards=table.cards.filter(c=>c!==top).map(c=>
    advance&&c.zone==="battlefield"&&c.tapped?{...c,tapped:false}:c);
  if(top)cards.push(makeCard(top.piece,"hand",top.id));
  if(!advance)return {...table,cards,started:true,message:"Drew "+top!.piece.name};
  return {...table,cards,started:true,lands:0,turn:table.turn+1,
    message:"Untapped · "+(top?"Drew "+top.piece.name:"Library empty")};
}
export function shuffle(table:Table,random=Math.random):Table{
  const pile=table.cards.filter(c=>c.zone==="library");
  for(let i=pile.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [pile[i],pile[j]]=[pile[j],pile[i]];
  }
  return {...table,started:true,cards:[...table.cards.filter(c=>c.zone!=="library"),...pile],message:"Library shuffled"};
}
export function moveCard(table:Table,id:string,zone:Zone,spot?:Spot,bottom=false):Table{
  const card=table.cards.find(c=>c.id===id);
  if(!card || (card.zone===zone && !spot && zone!=="library"))return table;
  const rest=table.cards.filter(c=>c!==card);
  if(card.token && zone!=="battlefield")return {...table,cards:rest,message:"Token removed"};
  const same=zone===card.zone;
  const placed=same?{...card,...spot}:{...makeCard(card.piece,zone,id),...spot};
  const playedLand=zone==="battlefield"&&card.zone==="hand"&&card.piece.land;
  if(playedLand && /\benters (?:the battlefield )?tapped\./i.test(card.piece.oracleText))placed.tapped=true;
  const cards=zone==="library"&&!bottom?[placed,...rest]:[...rest,placed];
  return {...table,cards,started:true,lands:table.lands+Number(playedLand),
    message:zone==="library"?(bottom?"Placed on bottom":"Placed on top"):
      playedLand&&table.lands>0?"Extra land · check your land allowance":""};
}
export function reorderHand(table:Table,from:string,to:string):Table{
  const hand=table.cards.filter(c=>c.zone==="hand");
  const a=hand.findIndex(c=>c.id===from),b=hand.findIndex(c=>c.id===to);
  if(a<0||b<0||a===b)return table;
  hand.splice(b,0,...hand.splice(a,1));
  return {...table,cards:[...table.cards.filter(c=>c.zone!=="hand"),...hand]};
}
