import type { EditableDeckV1 } from "./types-v1";
import type { ThemeCard } from "./retheme";
import type { Tool } from "./assistant-tools";

function choose(n:number,k:number) {
  if(k>n||k<0)return 0;
  let r=1;
  for(let i=1;i<=k;i++)r=r*(n-i+1)/i;
  return r;
}

// Multivariate hypergeometric over land, one-mana rock, two-mana rock,
// and other cards. With >=2 lands among nine, at least one came by draw 8.
// This is a draw/land-count calculation, not a simulation of colored mana.
export function twoTurnMana(n:number,lands:number,one:number,two:number){
  if(![n,lands,one,two].every(v=>Number.isSafeInteger(v)&&v>=0)||n<9||lands+one+two>n)throw Error("Invalid library counts");
  const total=choose(n,9);
  let ways=0;
  for(let l=1;l<=Math.min(8,lands);l++){
    const miss=l===1?one:one+two;
    ways+=choose(lands,l)*(choose(n-lands,9-l)-choose(n-lands-miss,9-l));
  }
  return ways/total;
}

export function earlyMana(deck:EditableDeckV1,pool:ThemeCard[],tools:Tool[]){
  const rows=deck.cards.filter(c=>c.board==="mainboard").map(c=>({name:c.name,n:c.copies,land:c.isLand}));
  const cards=new Map(pool.map(c=>[c.name,c]));
  const n=rows.reduce((a,c)=>a+c.n,0);
  if(n<9)return;
  function tally(){
    let one=0,two=0,lands=0;
    const rocks:string[]=[];
    for(const row of rows){
      if(!row.n)continue;
      const c=cards.get(row.name);
      if(row.land){lands+=row.n;continue}
      if(!c||!/\bArtifact\b/.test(c.types)||!/\{T\}:\s*Add\b/i.test(c.text)||![1,2].includes(c.mv))continue;
      rocks.push(c.name);
      if(c.mv===1)one+=row.n;else two+=row.n;
    }
    return {lands,rocks,one,two,percent:Number((100*twoTurnMana(n,lands,one,two)).toFixed(2))};
  }
  const before=tally();
  const swaps=tools.filter(t=>t.type==="swap");
  for(const t of swaps){
    const [out,incoming]=t.cards,remove=rows.find(c=>c.name===out&&c.n>0),add=cards.get(incoming);
    if(!remove||!add)return;
    remove.n--;rows.push({name:incoming,n:1,land:/\bLand\b/.test(add.types)});
  }
  const after=swaps.length?tally():undefined;
  return {library:n,before,after,swaps:swaps.map(t=>t.cards),
    percentagePointChange:after?Number((after.percent-before.percent).toFixed(2)):undefined,
    event:"Draw at least one one- or two-mana artifact with a tap-for-mana ability AND enough lands for its mana value by turn two. Not every possible early play.",
    assumptions:"Nine cards seen in multiplayer, no mulligan, no extra draws, ignoring colors, tapped lands, conditional mana and other acceleration. This estimates access, not guaranteed castability."};
}
