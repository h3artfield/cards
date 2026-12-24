import type {ThemeCard} from "./retheme";
import type {Tool} from "./assistant-tools";

export type DiscussionCard=Pick<ThemeCard,"name"|"cost"|"types"|"text"|"power"|"toughness"|"ci">;
const normalize=(name:string)=>name.replace(/’/g,"'").toLowerCase().trim();

// Only the paper catalog may supply rules. Never let a model or a client
// attach an image URL, ability, price or identity to an otherwise real name.
export function discussionCards(pool:ThemeCard[], tools:Tool[], reply:string, active:string[]) {
  const titles=new Map(pool.map(c=>[normalize(c.name),c]));
  const ordered=new Set<ThemeCard>();
  const include=(name:string)=>{
    const card=titles.get(normalize(name));
    if(card)ordered.add(card);
  };
  for(const tool of tools)if(tool.type==="reference")tool.cards.forEach(include);
  for(const tool of tools)if(["swap","add","leader","protect","bench","cut","printing"].includes(tool.type))tool.cards.forEach(include);
  if(!ordered.size){
    const text=normalize(reply);
    const matches:{name:string;at:number}[]=[];
    const names=new Set(active);
    for(const c of pool){
      const name=normalize(c.name);
      if(name.length<4||!text.includes(name)||(!names.has(c.name)&&!name.includes(" ")&&!reply.includes("**"+c.name+"**")))continue;
      const at=text.indexOf(name);
      if(/[\p{L}\d]/u.test(text[at-1]??"")||/[\p{L}\d]/u.test(text[at+name.length]??""))continue;
      if(!name.includes(" ")&&!reply.includes(c.name))continue;
      matches.push({name:c.name,at});
    }
    let end=0;
    for(const match of matches.sort((a,b)=>a.at-b.at||b.name.length-a.name.length)){
      if(match.at<end)continue;
      include(match.name);
      end=match.at+match.name.length;
    }
  }
  return [...ordered].slice(0,8).map(({name,cost,types,text,power,toughness,ci})=>({name,cost,types,text,power,toughness,ci}));
}

export function resolveDisplayed(pool:ThemeCard[], names?:string[]){
  if(!names?.length)return;
  const byName=new Map(pool.map(c=>[c.name,c]));
  const cards=names.map(n=>byName.get(n));
  if(cards.some(c=>!c))return;
  return cards.map((c,i)=>({position:i+1,name:c!.name,cost:c!.cost,type:c!.types,text:c!.text.slice(0,750)}));
}
