import type {DeckMapCard} from "./deck-links";
import {profile} from "./compositions";
import {tokenFacts} from "./token-facts";
type Pair = {a:string;b:string;seen:number;expected:number;repeated:number;testExpected:number};

// Predict candidate pairs independently of rendered arrows and curated lines.
// Never count a shared role or a popular combination as a rules interaction.
export function evidencePairs(cards:DeckMapCard[],archive:Pair[]=[]){
  const facts=cards.map(c=>({...profile(c),c,tokens:tokenFacts(c.oracleText)}));
  const out:{from:string;to:string;score:number;reason:string;observed:boolean}[]=[];
  const publicPairs=new Map(archive.filter(a=>a.repeated>=2 && a.repeated>a.testExpected&&a.seen>a.expected)
    .map(a=>[[a.a,a.b].sort().join("\n"),a]));
  for(const a of facts)for(const b of facts){
    if(a===b)continue;
    const signal=[...a.makes].find(s=>b.uses.has(s)&&(s!=="counter placement"||a.canTargetOther));
    const type=a.c.typeLine.split("//")[0];
    const tribe=type.split("—")[1]?.trim().split(/\s+/).find(t=>/^[a-z-]+$/i.test(t)&&
      new RegExp("\\b"+t+"(?:s you control| creatures you control| you control (?:enters|attacks|dies)| spells you cast)","i").test(b.c.oracleText));
    const token=a.tokens.find(t=>new RegExp("(?:another|a|an) "+t.type+" you control enters","i").test(b.c.oracleText));
    const reason=token?"Token entry · "+token.type:tribe?"Creature type · "+tribe:signal;
    if(!reason)continue;
    if(b.needsPositivePower&&a.tokens.length&&a.tokens.every(t=>t.power===0)&&!type.includes("Creature"))continue;
    const observed=publicPairs.has([a.name,b.name].sort().join("\n"));
    out.push({from:a.name,to:b.name,score:(observed?1:0)+(token?1.4:tribe?1.15:1),reason,observed});
  }
  return out;
}