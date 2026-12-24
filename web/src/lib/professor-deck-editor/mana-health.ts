// Deck planning uses a fast, deliberately approximate ranking. The separate
// turn rehearsal below actually sequences the cards and checks mana payments.
export type ManaCard = {
  name:string; typeLine:string; oracleText:string; manaCost?:string; mv:number|null;
  produces?:readonly string[]; quantity:number; land:boolean; isCommander:boolean;
  flexLand?:boolean; unknown?:boolean; colorIdentity?:readonly string[];
  landText?:string; landType?:string;
};
const colors="WUBRGC";
const basic=["Plains","Island","Swamp","Mountain","Forest","Wastes"];
const bit=(s:string)=>colors.includes(s)&&s.length===1?1<<colors.indexOf(s):0;
const mask=(xs:readonly string[]=[])=>xs.reduce((m,s)=>m|bit(s),0);
const types=(s:string)=>basic.reduce((m,n,i)=>new RegExp("\\b"+n+"\\b","i").test(s)?m|(1<<i):m,0);
const pop=Array.from({length:64},(_,i)=>i.toString(2).replace(/0/g,"").length);
const front=(text:string)=>text.split("//")[0].trim();
const round=(n:number)=>Math.round(n*100)/100;
function price(text:string){
  const pips:number[]=[];
  let generic=0;
  if(!text)return null;
  for(const [,sym] of front(text).matchAll(/\{([^}]+)\}/g)){
    if(/^\d+$/.test(sym))generic+=Number(sym);
    else if(/^[WUBRGC](?:\/[WUBRGC])?$/.test(sym))pips.push(mask(sym.split("/")));
    else return null;
  }
  pips.sort((a,b)=>pop[a]-pop[b]);
  return {pips,mv:pips.length+generic};
}
type Price=NonNullable<ReturnType<typeof price>>;
type Search={types:number;basic:boolean;tapped:boolean;cost:number;count:number;extra:boolean;unlock:boolean;shared:boolean;different:boolean};
function searchFor(text:string,land:boolean):Search|undefined{
  const hit=text.match(/(?:^|\n)([^\n]*?)search your library for ([^.\n]*?) cards?\b([^.\n]*battlefield[^.\n]*)/i);
  if(!hit || !/\b(?:basic|land|plains|island|swamp|mountain|forest)\b/i.test(hit[2]))return;
  if(land&&(!/sacrifice/i.test(hit[1])||/destroy target|opponent|each player|if you control|activate only|target player/i.test(hit[1])))return;
  if(!land&&/remove .*counter|landfall|each player|as an additional cost.*sacrifice/i.test(text))return;
  if(!land&&/sacrifice (?:a|two|any number of) lands?|an opponent|destroy target|exile target|whenever|at the beginning|kicked|unless|if you control/i.test(hit[1]))return;
  if(land&&/\{[WUBRGCX]\}|activate only/i.test(hit[1]))return;
  return {types:types(hit[2]+(/Forest card and a Plains card/i.test(text)?" Plains":"")),basic:/\bbasic\b/i.test(hit[2]),tapped:/battlefield tapped/i.test(hit[3]),
    cost:land?Number(hit[1].match(/\{(\d+)\}/)?.[1]??0):0,
    unlock:/if you control four or more lands, untap/i.test(text),
    shared:/share a land type/i.test(text),
    different:/Forest card and a Plains card/i.test(text),
    count:(/two/i.test(hit[2])||/Forest card and a Plains card/i.test(text))&&!/other into your hand/i.test(hit[3])?2:1,
    extra:/other into your hand/i.test(hit[3])};
}
function parse(c:ManaCard){
  const land=!c.isCommander&&(c.land||!!c.flexLand);
  const text=(land&&!c.land?c.landText:undefined)??front(c.oracleText||"");
  const line=(land&&!c.land?c.landType:undefined)??front(c.typeLine||"");
  const basicIndex=basic.indexOf(c.name.replace(/^Snow-Covered /,""));
  const kind=types(line)|(basicIndex>=0?1<<basicIndex:0);
  const isBasic=basicIndex>=0||/\bBasic\b/.test(line);
  const cost=price(c.manaCost??"");
  const search=searchFor(text,land);
  const tapped=!!(c.flexLand&&!c.land&&!c.landText)||/enters (?:the battlefield )?tapped/i.test(text)&&!/pay [23] life|two or more opponents/i.test(text);
  const check=types(text.match(/tapped unless you control (.*?)(?:\.|$)/i)?.[1]??"");
  const slow=/tapped unless you control two or more other lands/i.test(text);
  const fast=/tapped unless you control two or fewer other lands/i.test(text);
  const bounce=/return a land you control/i.test(text);
  // Analyze mana abilities separately. A channel ability, a later sacrifice
  // or a conditional second mode does not invalidate a plain tap.
  const lines=text.split("\n");
  const pool=/a land you control could produce/i.test(text);
  const conditional=/opponent controls could produce|spend this mana only|activate only|spend this mana to|only to cast|for each|devotion|any combination of colors|sacrifice a (?!land)/i.test(text);
  const signet=text.match(/\{1\}, \{T\}: Add \{([WUBRG])\}\{([WUBRG])\}/);
  const direct=mask(c.produces)||kind;
  const dork=/Creature/.test(line)&&!/\bHaste\b/.test(text);
  const permanent=/Creature|Artifact|Enchantment/.test(line);
  let output=land?kind:0,multi=1,repeat=false;
  for(const ability of lines){
    const tap=ability.match(/^\(?\{T\}(?:, Pay \d+ life)?: Add ([^.\n]*)/i)?.[1];
    if(!tap||/opponent controls|spend this mana|activate only|for each|that a land|only to cast|only if|among |of a color|of that|where X|devotion|of any type|imprinted|unless |during your|chosen color|that color/i.test(ability))continue;
    if(/gains control|deals [3-9] damage to you|sacrifice .* at the beginning/i.test(ability))continue;
    const symbols=Array.from(tap.matchAll(/\{([WUBRGC])\}/g),m=>m[1]);
    const mode=mask(symbols)||(/any color/i.test(tap)?31:0);
    if(!mode)continue;
    output|=mode;
    repeat=true;
    if(/^(?:\{[WUBRGC]\}){2,3}$/.test(tap)&&pop[mode]===1)multi=symbols.length;
  }
  // Missing text is not proof of a conditional ability. On DFCs use the
  // playable land face, never the output of the spell or transformed side.
  if(land&&!text&&!c.flexLand)output|=direct;
  if(land&&/choose a basic land type/i.test(text))output|=31;
  const pathway=land&&c.land&&c.flexLand&&pop[direct]===2;
  if(pathway)output=direct;
  const grant=types(text.match(/each land is (?:an? )?([a-z]+) in addition/i)?.[1]??"");
  if(land)output|=grant;
  if(pool)output=0;
  const sign=signet&&!conditional?[bit(signet[1]),bit(signet[2])]:null;
  const setup=/doesn.t untap|does not untap|discard a land card|imprint|exile a .*card from your hand|remove .*counter.*sacrifice|sacrifice .* unless|sacrifice .* or sacrifice/i.test(text);
  const extraLand=/you may play (?:an|one|two) additional lands? on each of your turns/i.test(text)?(/two additional/i.test(text)?2:1):0;
  const landfall=/whenever a land you control enters, (?:add one mana of any color|create (?:a Food token or )?a Treasure token)/i.test(text);
  const colorFix=/lands you control are every basic land type|lands you control have ["“]\{T\}: Add one mana of any color/i.test(text);
  const tax=Number(text.match(/sacrifice it unless you pay \{(\d+)\}/i)?.[1]??0);
  const aura=text.match(/whenever enchanted land is tapped for mana, its controller adds an additional (\{[WUBRGC]\}|one mana of any color)/i)?.[1];
  if(aura)output=aura.startsWith("{")?bit(aura[1]):31;
  const pair=bounce?text.match(/\{T\}: Add \{([WUBRGC])\}\{([WUBRGC])\}/):null;
  const duo=pair?[bit(pair[1]),bit(pair[2])]:null;
  const activate=search&&!land?Number(text.match(/\{(\d+)\}, \{T\}, Sacrifice this artifact: Search your library/i)?.[1]??0):0;
  const ramp=!!(!land&&!c.isCommander&&cost&&cost.mv<=4&&!setup&&
    (activate||(search&&!/^(?:.*\{[1-9]\},|.*sacrifice (?:a|an) )/im.test(text))||
    (permanent&&(aura||extraLand||landfall||sign||repeat&&output))));
  return {extraLand,landfall,colorFix,tax,aura,duo,activate,c,land,text,kind,isBasic,cost,search,tapped,check,slow,fast,bounce,pool,conditional,
    output,dork,sign,multi,ramp,direct,grant,pathway,identity:/commander.s color identity/i.test(text)};
}
type Source=ReturnType<typeof parse>;
const cache=new WeakMap<ManaCard,Source>();
function facts(c:ManaCard){
  const known=cache.get(c);
  if(known)return known;
  const value=parse(c);
  cache.set(c,value);
  return value;
}
function eligible(s:Search,target:Source){
  return target.land&&!target.c.flexLand&&(!s.basic||target.isBasic)&&(!s.types||!!(target.kind&s.types));
}
function model(cards:readonly ManaCard[]){
  const pieces=cards.filter(c=>c.quantity>0).map(facts);
  const leaders=pieces.filter(p=>p.c.isCommander);
  const lands=pieces.filter(p=>p.land);
  const n=pieces.reduce((sum,p)=>sum+(p.c.isCommander?0:p.c.quantity),0);
  const valid=leaders.flatMap(p=>p.c.colorIdentity??[]);
  const identity=valid.length?mask(valid):leaders.reduce((m,p)=>m|mask((p.c.manaCost??"").match(/[WUBRG]/g)??[]),0);
  const targets=new Map<Source,Source[]>();
  for(const p of pieces)if(p.search)targets.set(p,lands.filter(l=>eligible(p.search!,l)));
  const mana=(p:Source)=>p.identity?p.output&identity:p.output;
  return {pieces,lands,leaders,n,targets,mana};
}

export function manaTargets(cards:readonly ManaCard[],card:ManaCard){
  const source=facts(card);
  if(!source.search)return null;
  return model(cards).targets.get(source)?.map(p=>p.c.name)??[];
}

export function manaHealth(cards:readonly ManaCard[]){
  const m=model(cards);
  const rows=[...colors].map(color=>({color,direct:0,fetch:0,untapped:0,effective:0,demand:0,pressure:0}));
  let lands=0,tapped=0,fetches=0,deadFetches=0,ramp=0,early=0,tempo=0,acceleration=0;
  let reliable=m.n>=7&&m.leaders.length>0;
  const demand:number[][]=[];
  for(const p of m.pieces){
    const q=p.c.quantity;
    if(p.c.unknown||(!p.land&&!p.c.manaCost&&p.c.mv!==0)||p.land&&!p.direct&&!p.search&&!p.text)reliable=false;
    if(!p.c.land&&p.cost) {
      const turn=Math.max(1,p.cost.mv);
      const weight=q*(p.c.isCommander?6:1)*(turn<=2?1.6:1);
      for(let i=0;i<6;i++){
        const need=p.cost.pips.filter(k=>k===1<<i).length;
        if(!need)continue;
        rows[i].demand+=q*need;
        demand.push([i,need,turn,weight]);
      }
    }
    if(!p.land&&!p.ramp)continue;
    const pool=m.targets.get(p)??[];
    const fetch=pool.reduce((v,l)=>v|m.mana(l),0);
    const ready=pool.reduce((v,l)=>l.tapped?v:v|m.mana(l),0);
    const direct=m.mana(p);
    if(p.land){
      lands+=q;
      if(p.search){fetches+=q;if(!pool.length)deadFetches+=q}
      const delay=p.tapped||(!direct&&p.search&&(p.search.tapped||!ready));
      if(delay)tapped+=q;
      tempo+=q*(p.bounce?.55:delay?p.fast?.03:p.check||p.slow?.16:.35:0);
    }else if(!p.search||pool.length){
      ramp+=q;
      const extra=p.search?Math.min(p.search.count,pool.reduce((n,l)=>n+l.c.quantity,0)):p.multi;
      acceleration+=q*extra*(p.cost!.mv<=2?1:.75);
      early+=q*extra*(p.cost!.mv+p.activate<=2?1:.35)*(p.extraLand?.5:1);
    }
    for(let i=0;i<6;i++){
      const k=1<<i,r=rows[i];
      const hit=!!(direct&k);
      const via=!!(fetch&k);
      if(p.land){
        if(hit)r.direct+=q;
        else if(via)r.fetch+=q;
        const now=!p.tapped||p.fast;
        if(now&&(hit||(via&&!p.search?.tapped&&!p.search?.cost&&!!(ready&k))))r.untapped+=q;
        const targetDelay=via&&!hit&&(p.search?.tapped||p.search?.cost||!(ready&k));
        const delay=p.tapped||targetDelay;
        if(hit||via)r.effective+=q*(delay?p.fast?.98:p.check||p.slow?.88:.74:1);
        else if((p.pool||p.conditional)&&(p.direct&k))r.effective+=q*.25;
      }else if(hit||via||p.sign?.includes(k)||((p.landfall||p.colorFix)&&k!==32))r.effective+=q*(p.cost!.mv+p.activate<=2?.43:.14);
    }
  }
  // Relative planning utility, not a reported percentage. Repeated pips,
  // early plays and the command zone exert more pressure than late singles.
  let weight=0,penalty=0;
  for(const [i,need,turn,w] of demand){
    const r=rows[i];
    const target=(need*8+11)*10/(7+Math.min(turn,8))*m.n/99;
    const deficit=Math.max(0,1-r.effective/target);
    r.pressure+=deficit*w;
    penalty+=w*(.6*deficit+.4*deficit*deficit);
    weight+=w;
  }
  for(const r of rows){
    r.effective=round(r.effective);
    r.pressure=round(r.pressure);
  }
  const score=round(Math.max(0,100-85*penalty/Math.max(1,weight)-tempo*.56-deadFetches*3-
    Math.max(0,m.n*.405-lands-.53*early)*1.4));
  return {score,reliable,lands,tapped,fetches,deadFetches,ramp,acceleration,rows:rows.filter(r=>r.demand>0)};
}


// A swap is measured against the current revision. A precomputed plan or a
// high theme score cannot bypass the lost-source and dead-fetch checks.
export function manaChange(before:ReturnType<typeof manaHealth>, after:ReturnType<typeof manaHealth>){
  const unsupported=after.rows.find(row=>{
    const old=before.rows.find(r=>r.color===row.color);
    return row.effective<1 && (!old || old.effective>=1 || row.demand>old.demand);
  });
  const lost=after.rows.find(row=>{
    const old=before.rows.find(r=>r.color===row.color);
    return old && old.effective-row.effective>.65 && row.effective<10 && row.pressure>old.pressure;
  });
  const risk=unsupported?"No dependable "+unsupported.color+" source for the new cost.":
    after.deadFetches>before.deadFetches?"A fetch land loses its last legal target.":
    lost?"Loses scarce "+lost.color+" mana.":
    before.acceleration-after.acceleration>=.75&&after.lands<=before.lands&&after.ramp<=before.ramp
      ?"Gives up reliable acceleration. Check the replacement’s setup cost.":
    !before.reliable||!after.reliable?"":after.score<before.score-1.35?"Makes early mana less reliable.":"";
  return {risk,delta:before.reliable&&after.reliable?round(after.score-before.score):0};
}


// Rehearse only proposals which can change the available mana. Keeping the
// replacement in the exact same draw slot removes unrelated draw-order noise.
export function manaScreen(cards:readonly ManaCard[]){
  let original:ReturnType<typeof manaTrial>|undefined;
  return (out:ManaCard,add:ManaCard)=>{
    if(![out,add].some(c=>facts(c).land||facts(c).ramp))return true;
    original??=manaTrial(cards,384,6371);
    if(original.commander==null)return true;
    const next=cards.map(c=>c===out?add:c);
    const preview=manaTrial(next,384,6371);
    if(preview.commander==null||preview.commander>=original.commander-1.5)return true;
    // Confirm a possible loss with a second independent set of hands.
    const a=manaTrial(cards,1024,8317), b=manaTrial(next,1024,8317);
    return a.commander==null||b.commander==null||b.commander>=a.commander-1.5;
  };
}

// Spend one unit per symbol. Trying the narrowest sources first preserves
// flexibility but we still backtrack when a hybrid or dual needs another assignment.
function spend(units:number[],cost:Price){
  if(units.length<cost.mv)return null;
  const pool=units.slice().sort((a,b)=>pop[a]-pop[b]);
  function assign(i:number):boolean{
    if(i===cost.pips.length)return true;
    let last=0;
    for(let j=0;j<pool.length;j++){
      const unit=pool[j];
      if(unit===last||!(unit&cost.pips[i]))continue;
      last=unit;
      pool.splice(j,1);
      if(assign(i+1))return true;
      pool.splice(j,0,unit);
    }
    return false;
  }
  return assign(0)?pool.slice(cost.mv-cost.pips.length):null;
}

function entersTapped(p:Source,board:Source[]){
  if(!p.tapped)return false;
  if(p.fast)return board.length>2;
  if(p.slow)return board.length<2;
  return !p.check||!board.some(l=>l.kind&p.check);
}

// One reproducible multiplayer opener. Only cards already drawn inform play.
// Fetch targets must remain in the library and leave it when fetched.
function rehearse(m:ReturnType<typeof model>, library:Source[], target:Price, turn:number, random:()=>number,opening:number){
  const hand:Source[]=[],board:Source[]=[],engines:Source[]=[];
  const draw=()=>{
    if(!library.length)return;
    const i=Math.floor(random()*library.length);
    hand.push(library[i]);library[i]=library[library.length-1];library.pop();
  };
  for(let i=0;i<opening;i++)draw();
  const useful=(units:number[],out:number)=>{
    let points=0;
    for(const k of target.pips)if(out&k){
      const need=target.pips.filter(x=>x===k).length;
      points+=units.filter(x=>x&k).length<need?3:.1;
    }
    return points+pop[out]*.12;
  };
  const fetch=(p:Source,units:number[],last:boolean,prior?:Source)=>{
    let best:Source|undefined,score=-1;
    for(const land of m.targets.get(p)??[]){
      if(!library.includes(land)||land.bounce||!m.mana(land))continue;
      if(prior&&p.search?.shared&&!(prior.kind&land.kind))continue;
      if(prior&&p.search?.different&&!(prior.kind&16&&land.kind&1||prior.kind&1&&land.kind&16))continue;
      const tap=entersTapped(land,board)||p.search!.tapped&&!(p.search!.unlock&&board.length>=3);
      const rank=useful(units,m.mana(land))-(tap?(last?100:.4):0);
      if(rank>score){score=rank;best=land}
    }
    return best;
  };
  const remove=(p:Source)=>library.splice(library.indexOf(p),1);
  for(let t=1;t<=turn;t++){
    draw();
    const last=t===turn;
    const units:number[]=[];
    const grants=()=>board.reduce((b,l)=>b|l.grant,engines.some(e=>e.colorFix)?31:0);
    function triggerLandfall(){for(const e of engines)if(e.landfall)units.push(31)}
    const addLand=(p:Source)=>{
      const k=m.mana(p)|grants();
      if(p.duo)units.push(...p.duo);
      else if(k)for(let i=0;i<p.multi;i++)units.push(k);
    };
    const delayed=new Set<Source>();
    for(const p of board.slice()){
      if(!p.search||p.search.cost||!p.tapped)continue;
      const to=fetch(p,units,last);
      if(to){remove(to);board.splice(board.indexOf(p),1);board.push(to);if(entersTapped(to,board)||p.search.tapped)delayed.add(to)}
    }
    for(const p of board)if(!delayed.has(p))addLand(p);
    const reflected=units.reduce((x,y)=>x|y,0);
    for(const p of board)if(p.pool&&reflected)units.push(reflected);
    for(const p of engines)if(!p.sign&&m.mana(p))for(let i=0;i<p.multi;i++)units.push(m.mana(p));
    const played=new Set<Source>();
    function drop(){
    let pick=-1,score=-Infinity,actual:Source|undefined;
    for(let i=0;i<hand.length;i++){
      const p=hand[i];
      if(!p.land||p.tax>units.length||p.bounce&&(!board.length||last))continue;
      const found=p.search&&!p.search.cost&&!p.tapped?fetch(p,units,last):undefined;
      const land=found??p;
      const k=land.pool?reflected:m.mana(land)|grants()|(land.tapped&&land.search&&!land.search.cost&&!last?m.mana(fetch(p,units,false)??land):0);
      if(!k)continue;
      const tap=entersTapped(land,board)||!!(found&&p.search!.tapped&&!(p.search!.unlock&&board.length>=3));
      let value=useful(units,k)+(land.multi-1)*2-(tap?(last?100:-.4):0);
      if(!last)for(const r of hand)if(r.ramp&&r.cost?.mv===t&&spend([...units,k],r.cost)&&!tap)value+=4;
      if(value>score){pick=i;actual=land;score=value}
    }
    if(pick>=0&&actual){
      const p=hand.splice(pick,1)[0];
      if(p.tax)units.splice(0,p.tax);
      played.add(actual);
      if(p!==actual){remove(actual);triggerLandfall()}
      triggerLandfall();
      const tap=entersTapped(actual,board)||!!(actual!==p&&p.search!.tapped&&!(p.search!.unlock&&board.length>=3));
      // A Pathway chooses one face and keeps that color until it leaves play.
      if(actual.pathway){
        const one=actual.output&-actual.output,two=actual.output^one;
        const quality=(k:number)=>useful(units,k)+hand.filter(h=>h.ramp&&h.cost&&h.cost.pips.some(s=>s&k)).length*.4;
        actual={...actual,output:quality(one)>=quality(two)?one:two};
      }
      if(actual.grant)for(let i=0;i<units.length&&i<board.filter(l=>m.mana(l)).length;i++)units[i]|=actual.grant;
      if(!tap){
        if(actual.pool){if(reflected)units.push(reflected)}
        else addLand(actual);
      }
      if(actual.bounce)hand.push(board.pop()!);
      board.push(actual);
    }
    }
    const drops=1+engines.reduce((n,p)=>n+p.extraLand,0);
    for(let i=0;i<drops;i++)drop();
    // A guild signet needs a real input. Do not consume the only required color.
    for(const e of engines)if(e.sign&&units.length){
      if(last&&spend(units,target))return true;
      let index=0;
      for(let i=1;i<units.length;i++)if(useful([],units[i])<useful([],units[index]))index=i;
      units.splice(index,1,...e.sign);
    }
    if(last&&spend(units,target))return true;
    // Spend only available mana. Creatures wait a turn, rocks may tap now.
    for(let i=0;i<hand.length;){
      const p=hand[i];
      if(!p.ramp||!p.cost||last&&(p.dork||p.tapped||p.sign||p.multi<=p.cost.mv)){i++;continue}
      if(p.aura&&!board.length){i++;continue}
      const left=spend(units,p.activate?{...p.cost,mv:p.cost.mv+p.activate}:p.cost);
      if(!left){i++;continue}
      if(p.search&&!fetch(p,left,last)){i++;continue}
      hand.splice(i,1);
      units.splice(0,units.length,...left);
      if(p.search){
        for(let j=0;j<p.search.count;j++){
          const land=fetch(p,units,last);
          if(!land)break;
          remove(land);
          if(!p.search.tapped&&!entersTapped(land,board))addLand(land);
          board.push(land);triggerLandfall();
        }
        if(p.search.extra){
          const land=fetch(p,units,false);
          if(land){remove(land);hand.push(land)}
        }
      }else{
        engines.push(p);
        if(!p.dork&&!p.tapped&&!p.sign&&!p.aura&&m.mana(p))for(let j=0;j<p.multi;j++)units.push(m.mana(p));
        for(let j=0;j<p.extraLand;j++)drop();
      }
      if(last&&spend(units,target))return true;
    }
    if(!last)for(const p of board.slice()){
      if(played.has(p)||!p.search?.cost||p.search.cost>units.length||p.search.cost>3)continue;
      const to=fetch(p,units,false);
      if(!to)continue;
      const paid=units.slice();
      const own=paid.indexOf(m.mana(p));
      if(own>=0)paid.splice(own,1);
      if(paid.length<p.search.cost)continue;
      units.length=0;
      board.splice(board.indexOf(p),1);
      remove(to);board.push(to);
      if(p.search.count===2){
        const next=fetch(p,units,false,to);
        if(next){remove(next);board.push(next)}
      }
    }
  }
  return false;
}

export function manaTrial(cards:readonly ManaCard[],trials=240,seed=42,forCard?:ManaCard){
  const health=manaHealth(cards);
  const m=model(cards);
  const target=forCard?facts(forCard):m.leaders[0];
  const cost=target?.cost;
  const turn=cost?Math.max(1,cost.mv):0;
  const failed={...health,commander:null,tested:0,turn};
  if(!health.reliable||!cost||!cost.mv||turn>10||trials<1)return failed;
  const library=m.pieces.filter(p=>!p.c.isCommander).flatMap(p=>Array<Source>(p.c.quantity).fill(p));
  // When asking about a spell, test the mana assuming it is already held.
  if(!target.c.isCommander){
    const index=library.findIndex(p=>p.c.name===target.c.name);
    if(index===-1)return failed;
    library.splice(index,1);
  }
  const opening=target.c.isCommander?7:6;
  if(library.length<opening+turn)return failed;
  let hits=0;
  for(let i=0;i<trials;i++){
    let state=(seed+Math.imul(i+1,0x9e3779b1))>>>0;
    const random=()=>{
      state=(state+0x6d2b79f5)>>>0;
      let z=Math.imul(state^(state>>>15),state|1);
      z^=z+Math.imul(z^(z>>>7),z|61);
      return ((z^(z>>>14))>>>0)/4294967296;
    };
    if(rehearse(m,library.slice(),cost,turn,random,opening))hits++;
  }
  return {...health,commander:Math.round(1000*hits/trials)/10,tested:trials,turn};
}
