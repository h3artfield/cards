/* The Professor's brain.
 *
 * Professor.interpret(text, ctx) -> Promise<Plan>
 *
 * A Plan is plain JSON, so a language model can produce it instead of the rules below:
 *   { say:   ["one or two short sentences"],
 *     title: "All the Dragons",            // shown on the what-if bar
 *     whatIf: true,                         // true = preview the player can keep or put back
 *     replace: true,                        // true = each added card takes the place of the weakest card in the same rank
 *   A card may be a name, or {name, rank, mv, type, colors:"G"|"W"|"GW"|"", why} when it is not in the pool.
 *     ops:  [ {op:"add",    cards:["Card Name", ...]},
 *             {op:"remove", cards:[...]}, {op:"pause", cards:[...]}, {op:"resume", cards:[...]},
 *             {op:"swap",   out:"Card A", in:"Card B"},
 *             {op:"search", query:"t:dragon t:creature", limit:10, then:"add", filter:{...}},
 *             {op:"alternatives", card:"Card Name"},
 *             {op:"focus",  rank:"Archivists"}, {op:"test", which:"hand"|"wipe"|"commander"},
 *             {op:"auto",   rank:null|"Archivists"}, {op:"undo"} ] }
 *
 * To use a model, set window.WAR_TABLE_CONFIG = { professorUrl: "/api/professor" } (POST, returns a Plan)
 * or window.WAR_TABLE_CONFIG = { brain: async (payload) => plan }. The local rules stay as the fallback.
 * The table (table.js) validates every card: real, Commander-legal, inside the commander's colours.
 */
window.Professor=(function(){
  const RANKS=[
    ["well",/\b(ramp|mana rocks?|rocks|mana dorks?|dorks|acceleration|wellkeepers?)\b/],
    ["make",/\b(engine|theme cards?|synergy cards?|millwrights?)\b/],
    ["pay",/\b(payoffs?|anthems?|gleaners?)\b/],
    ["draw",/\b(card draw|draw spells?|draw|card advantage|cantrips?|archivists?)\b/],
    ["bell",/\b(board wipes?|wipes?|wraths?|sweepers?|bellringers?)\b/],
    ["guard",/\b(protection|shields?|parasol guards?)\b/],
    ["hush",/\b(counterspells?|counters|hushmonks?)\b/],
    ["key",/\b(tutors?|keyhounds?)\b/],
    ["sexton",/\b(recursion|reanimation|reanimate|sextons?)\b/],
    ["fin",/\b(finishers?|closers?|win ?cons?|win conditions?)\b/],
    ["kill",/\b(removal|kill spells?|answers|interaction|snuffers?)\b/]
  ];
  const TYPES=["creature","artifact","enchantment","instant","sorcery","planeswalker","legendary"];
  const KEYWORDS=["flying","trample","lifelink","deathtouch","haste","vigilance","reach","flash","hexproof","indestructible","menace","ward"];
  const NUM={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,a:1,an:1,couple:2,few:3,several:4};
  const STOP=new Set("a an the of to in on at for with and or all every each any some more my our your this that these those deck table board army cards card spells spell things it them we i you if would what look like added add adding put include bring had were was is are be been do does did can could should will please just only really very into from out about how many much there here let lets see show me us up down so then than as by not no yes too also now new one ones kind sort type types thing every everything tribal theme themed based around focused".split(" "));
  const VERBS=/\b(add|adds|added|adding|include|included|bring|put|muster|play|run|ran|use|had|have|with|more|give|want|need|show|see|try|cut|cuts|remove|removed|removing|drop|dropped|lose|lost|without|take|took|ditch|delete|pause|paused|bench|benched|sit|set|aside|resume|unpause|unbench|back|swap|replace|trade|instead|keep|kept|make|made|turn|turned|go|went|build|built|look|looks|looked|imagine|suppose|happen|happens|happened|change|changed|get|got|rid)\b/g;

  const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
  const plural=(n,w)=>n+" "+w+(n===1?"":"s");
  function singular(w){
    if(w==="elves")return"elf";if(w==="wolves")return"wolf";if(w==="dwarves")return"dwarf";if(w==="fungi")return"fungus";
    if(/ies$/.test(w))return w.slice(0,-3)+"y";
    if(/(ches|shes|xes|sses)$/.test(w))return w.slice(0,-2);
    if(/s$/.test(w)&&!/(ss|us|is)$/.test(w))return w.slice(0,-1);
    return w;
  }
  function pluralWord(w){if(w==="elf")return"Elves";if(w==="wolf")return"Wolves";if(/y$/.test(w)&&!/[aeiou]y$/.test(w))return cap(w.slice(0,-1))+"ies";if(/(ch|sh|x|s)$/.test(w))return cap(w)+"es";return cap(w)+"s";}
  function num(tok){if(tok==null)return null;if(/^\d+$/.test(tok))return +tok;return tok in NUM?NUM[tok]:null;}

  /* Find card names mentioned in the text. Full names first, then a distinctive single word. */
  function cardsIn(t,ctx){
    const found=[];let rest=t;
    const byLen=ctx.C.slice().sort((a,b)=>b.name.length-a.name.length);
    byLen.forEach(c=>{const n=c.name.toLowerCase().replace(/[,']/g,"");const r=rest.replace(/[,']/g,"");const k=r.indexOf(n);
      if(k>=0){found.push(c);rest=r.slice(0,k)+" ".repeat(n.length)+r.slice(k+n.length);}});
    const words=rest.split(/[^a-z-]+/).filter(w=>w.length>=5&&!STOP.has(w));
    words.forEach(w=>{const hits=ctx.C.filter(c=>!found.includes(c)&&c.name.toLowerCase().replace(/[,']/g,"").split(/[\s-]+/).includes(w));
      if(hits.length===1){found.push(hits[0]);rest=rest.replace(w," ");}});
    return {found,rest};
  }

  /* Turn a phrase into a filter the table can run on its own cards, plus a catalogue query. */
  function describe(t){
    const f={ranks:[],types:[],colors:[],kw:[],sub:null,mvMin:null,mvMax:null,all:false,n:null};
    let s=" "+t+" ";
    RANKS.forEach(r=>{if(r[1].test(s)){f.ranks.push(r[0]);s=s.replace(new RegExp(r[1].source,"g")," ");}});
    let m;
    if(m=s.match(/\b(?:over|above|more than|greater than|costing more than)\s+(\w+)(?: mana)?\b/)){const n=num(m[1]);if(n!=null){f.mvMin=n+1;s=s.replace(m[0]," ");}}
    if(m=s.match(/\b(?:under|below|less than|cheaper than)\s+(\w+)(?: mana)?\b/)){const n=num(m[1]);if(n!=null){f.mvMax=n-1;s=s.replace(m[0]," ");}}
    if(m=s.match(/\b(\w+)\s+(?:mana\s+)?or (?:more|higher|above)\b/)){const n=num(m[1]);if(n!=null){f.mvMin=n;s=s.replace(m[0]," ");}}
    if(m=s.match(/\b(\w+)\s+(?:mana\s+)?or (?:less|lower|fewer|under)\b/)){const n=num(m[1]);if(n!=null){f.mvMax=n;s=s.replace(m[0]," ");}}
    if(m=s.match(/\b(\w+)[- ](?:drops?|mana cards?|mana spells?|cost)\b/)){const n=num(m[1]);if(n!=null){f.mvMin=f.mvMax=n;s=s.replace(m[0]," ");}}
    if(/\b(expensive|costly|big|huge|top.?end)\b/.test(s)&&f.mvMin==null){f.mvMin=6;s=s.replace(/\b(expensive|costly|big|huge|top.?end)\b/g," ");}
    if(/\b(cheap|low.?cost|small)\b/.test(s)&&f.mvMax==null){f.mvMax=2;s=s.replace(/\b(cheap|low.?cost|small)\b/g," ");}
    [["green","G"],["white","W"],["blue","U"],["black","B"],["red","R"],["colou?rless","A"],["multicolou?r(?:ed)?|gold","M"]].forEach(p=>{const re=new RegExp("\\b(?:"+p[0]+")\\b");if(re.test(s)){f.colors.push(p[1]);s=s.replace(re," ");}});
    TYPES.forEach(ty=>{const re=new RegExp("\\b"+ty+"(?:s|ies)?\\b");if(re.test(s)||(ty==="sorcery"&&/\bsorceries\b/.test(s))){f.types.push(ty);s=s.replace(re," ").replace(/\bsorceries\b/," ");}});
    KEYWORDS.forEach(k=>{const re=new RegExp("\\b"+k+"\\b");if(re.test(s)){f.kw.push(k);s=s.replace(re," ");}});
    if(/\b(all|every|each|everything|whole)\b/.test(s))f.all=true;
    if(m=s.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|a couple|a few|several)\b(?! mana)/)){const n=num(m[1].replace("a ",""));if(n!=null&&n>0){f.n=n;s=s.replace(m[0]," ");}}
    const left=s.replace(VERBS," ").split(/[^a-z-]+/).filter(w=>w.length>2&&!STOP.has(w));
    if(left.length){f.sub=singular(left[left.length-1]);f.phrase=left.join(" ");}
    return f;
  }
  const empty=f=>!f.ranks.length&&!f.types.length&&!f.colors.length&&!f.kw.length&&!f.sub&&f.mvMin==null&&f.mvMax==null;
  function matches(c,f,ctx){
    if(f.ranks.length&&!f.ranks.includes(ctx.R[c.r].kind))return false;
    const line=(c.line||c.type||"").toLowerCase(),text=(c.text||"").toLowerCase();
    if(f.types.some(ty=>!line.includes(ty)))return false;
    if(f.colors.length&&!f.colors.includes(c.col))return false;
    if(f.mvMin!=null&&c.mv<f.mvMin)return false;
    if(f.mvMax!=null&&c.mv>f.mvMax)return false;
    if(f.kw.some(k=>!text.includes(k)))return false;
    if(f.sub){const w=f.sub;if(!(new RegExp("\\b"+w+"\\b").test(line)||c.name.toLowerCase().split(/[\s,'-]+/).includes(w)))return false;}
    return true;
  }
  function queryFor(f){
    const q=[];if(f.sub)q.push("t:"+f.sub);f.types.forEach(ty=>q.push("t:"+ty));f.kw.forEach(k=>q.push("kw:"+k));
    if(f.mvMin!=null)q.push("mv>="+f.mvMin);if(f.mvMax!=null)q.push("mv<="+f.mvMax);
    f.colors.forEach(c=>{if("WUBRG".includes(c))q.push("c:"+c.toLowerCase());if(c==="A")q.push("c:c");if(c==="M")q.push("c:m");});
    return q.join(" ");
  }
  function label(f,ctx){
    const bits=[];
    if(f.mvMax!=null&&f.mvMin!=null&&f.mvMin===f.mvMax)bits.push(f.mvMin+"-mana");
    f.colors.forEach(c=>bits.push({G:"green",W:"white",U:"blue",B:"black",R:"red",A:"colourless",M:"gold"}[c]));
    f.kw.forEach(k=>bits.push(k));
    let noun=f.sub?pluralWord(f.sub):f.types.length?pluralWord(f.types[f.types.length-1]).toLowerCase():f.ranks.length?ctx.R.find(g=>g.kind===f.ranks[0]).d.toLowerCase():"cards";
    let out=(bits.length?bits.join(" ")+" ":"")+noun;
    if(f.mvMin!=null&&f.mvMin!==f.mvMax)out+=" costing "+f.mvMin+" or more";
    if(f.mvMax!=null&&f.mvMin!==f.mvMax)out+=" costing "+f.mvMax+" or less";
    return out;
  }

  function analyze(ctx){
    const gaps=ctx.R.map((g,i)=>({g,i,n:ctx.count(i),gap:g.t-ctx.count(i)})).filter(x=>x.gap>0).sort((a,b)=>b.gap/b.g.t-a.gap/a.g.t);
    const st=ctx.stats,say=[];
    if(!st.L.length)return {say:["Nothing is mustered yet, so everything is missing. Start with "+ctx.R[0].n.toLowerCase()+": those cards carry "+ctx.commander.split(",")[0]+"'s plan."],ops:[{op:"focus",rank:ctx.R[0].n}]};
    const weak=ctx.R.map((g,i)=>({g,note:ctx.rankNote?ctx.rankNote(i):""})).filter(x=>x.note);
    if(!gaps.length&&weak.length)say.push("Every area is at its count, but "+weak[0].g.n.toLowerCase()+" is thin: "+weak[0].note+".");
    else if(!gaps.length)say.push("Every area is at strength. Try the war games, or ask me for a what-if.");
    else{const a=gaps[0];say.push("You are shortest on "+a.g.n.toLowerCase()+": "+a.n+" of "+a.g.t+"."+(gaps[1]?" After that, "+gaps[1].g.n.toLowerCase()+" ("+gaps[1].n+" of "+gaps[1].g.t+").":""));}
    if(st.L.length>=8&&st.avg>3.8)say.push("The curve is top-heavy at "+st.avg.toFixed(1)+" average. I would trade a big spell for a cheap one.");
    else if(ctx.shields<1&&st.L.length>=10)say.push("One board wipe would undo all of this. You have nothing that saves the army.");
    return {say,ops:gaps.length?[{op:"focus",rank:gaps[0].g.n}]:[]};
  }

  function local(text,ctx){
    const t=" "+text.toLowerCase().replace(/[?!.;:"]+/g," ").replace(/[’‘]/g,"'").replace(/\s+/g," ")+" ";
    const whatIf=/\b(what if|what would|what does|what happens|imagine|suppose|show me what|how would|let'?s see|try out|pretend)\b/.test(t);
    const inDeck=c=>ctx.deckHas(c.i);

    if(/\b(undo|go back|revert|put (it|them|that) back|never ?mind|as it was)\b/.test(t))return {say:[],ops:[{op:"undo"}]};
    if(/\b(opening hand|deal (me )?(a|an|another)? ?hand|mulligan|starting hand)\b/.test(t))return {say:[],ops:[{op:"test",which:"hand"}]};
    const cmdWord=ctx.commander.split(/[ ,]/)[0].toLowerCase().replace(/[^a-z]/g,"");
    if(new RegExp("\\b(without "+cmdWord+"|remove "+cmdWord+"|"+cmdWord+" (dies|is gone|gets removed)|lose (my|the) commander|commander (dies|is gone|is removed)|without (my|the) commander)\\b").test(t))return {say:[],ops:[{op:"test",which:"commander"}]};
    if(/\b(board ?wipe|wrath|sweep)\b/.test(t)&&/\b(survive|happens|test|sweep the board|hit by|against|if)\b/.test(t)&&!/\b(add|more|cut|remove)\b/.test(t))return {say:[],ops:[{op:"test",which:"wipe"}]};
    if(/\b(finish|complete) (the |my )?(deck|core|rest|army)\b|\bbuild it for me\b|\bfill (everything|the rest|it all)\b/.test(t))return {say:["I will muster the rest one at a time. Stop me whenever you like."],ops:[{op:"auto",rank:null}]};

    const {found,rest}=cardsIn(t,ctx);

    if(/\bwhy\b|\bwhat does\b.*\bdo\b|\btell me about\b|\bexplain\b/.test(t)&&found.length){
      const c=found[0],links=ctx.linksOf(c);
      return {say:[c.name+": "+c.why,links?"Right now it links to "+plural(links,"piece")+" on the table.":(c.gc?"It is on the Game Changers list, so it raises the deck's bracket.":null)].filter(Boolean),ops:[{op:"select",card:c.name}]};
    }
    if(/\b(missing|lack|lacking|short on|weak|weakness|what (should|do) i (add|need)|what next|how (is|does) (the|my|this) deck|review|rate (it|my|the|this))\b/.test(t)&&!found.length)return analyze(ctx);

    let m;
    if((m=t.match(/\b(?:swap|replace|trade|switch)\b(.+?)\b(?:for|with)\b(.+)/))&&found.length>=2){
      const a=cardsIn(m[1],ctx).found[0],b=cardsIn(m[2],ctx).found[0];
      if(a&&b)return {say:[a.name+" out, "+b.name+" in."],title:b.name+" for "+a.name,whatIf,ops:[{op:"swap",out:a.name,in:b.name}]};
    }
    if(/\b(swap|replace|alternatives?|something (else|other|better)|other options?|instead of)\b/.test(t)&&found.length===1&&inDeck(found[0]))
      return {say:["Three that could do "+found[0].name+"'s job."],ops:[{op:"alternatives",card:found[0].name}]};

    if(/\b(cheaper|lower (the|my) curve|curve (is )?too high|too (expensive|slow|top.?heavy)|faster|speed (it|this|things) up|lighter)\b/.test(t)){
      const heavy=ctx.C.filter(c=>ctx.active(c.i)).sort((a,b)=>b.mv-a.mv),ops=[],used=new Set();
      heavy.forEach(c=>{if(ops.length>=3||c.mv<4)return;const alt=ctx.C.filter(o=>o.r===c.r&&!ctx.deckHas(o.i)&&!used.has(o.i)&&o.mv<=c.mv-2).sort((a,b)=>a.mv-b.mv)[0];
        if(alt){used.add(alt.i);ops.push({op:"swap",out:c.name,in:alt.name});}});
      if(!ops.length)return {say:["I cannot find a cheaper card that does the same job as anything here. The curve is already lean."],ops:[]};
      return {say:["I traded your "+plural(ops.length,"heaviest spell")+" for cheaper cards that do the same job."],title:"A leaner curve",whatIf:true,ops};
    }
    if(/\b(milder|friendlier|tone (it|this) down|less (salty|mean|powerful)|casual|cool (it|this) down)\b/.test(t)){
      const hot=ctx.C.filter(c=>ctx.active(c.i)&&c.gc).map(c=>c.name);
      if(!hot.length)return {say:["Nothing here would upset a casual table. It is already mild."],ops:[]};
      return {say:["I benched the "+plural(hot.length,"card")+" most likely to draw groans. They are greyed out, not gone."],title:"A friendlier table",whatIf:true,ops:[{op:"pause",cards:hot}]};
    }

    const wantsRemove=/\b(cut|remove|drop|lose|ditch|delete|take out|get rid of|without|no more)\b/.test(t);
    const wantsPause=/\b(pause|bench|set aside|sit out|grey out|gray out|park)\b/.test(t);
    const wantsResume=/\b(resume|unpause|unbench|bring back|wake)\b/.test(t);
    const wantsAdd=/\b(add|added|adding|include|bring in|put in|muster|play|run|more|give me|with|had|have|show me|see|need|want)\b/.test(t);
    const wantsTheme=/\b(make|turn|build|convert|go|rebuild)\b.*\b(deck|tribal|theme|themed|into|all)\b|\btribal\b/.test(t);
    const f=describe(rest);

    if(/\bhow many\b/.test(t)&&(!empty(f)||found.length)){
      const L=ctx.C.filter(c=>ctx.active(c.i)&&matches(c,f,ctx));
      return {say:["You have "+plural(L.length,label(f,ctx).replace(/s$/,""))+" on the table"+(L.length?": "+L.slice(0,4).map(c=>c.name).join(", ")+(L.length>4?" and more.":"."):".")],ops:[]};
    }

    if(wantsResume){
      const L=found.length?found.filter(c=>ctx.paused(c.i)):ctx.C.filter(c=>ctx.paused(c.i)&&(empty(f)||matches(c,f,ctx)));
      if(!L.length)return {say:["Nothing matching that is benched."],ops:[]};
      return {say:[plural(L.length,"card")+" back in the ranks."],ops:[{op:"resume",cards:L.map(c=>c.name)}]};
    }
    if(wantsRemove||wantsPause){
      const L=found.length?found.filter(inDeck):empty(f)&&!f.all?[]:ctx.C.filter(c=>inDeck(c)&&matches(c,f,ctx));
      const what=found.length?found.map(c=>c.name).join(" and "):label(f,ctx);
      if(!L.length)return {say:["I do not see any "+what+" on the table to "+(wantsPause?"bench":"cut")+"."],ops:[]};
      const verb=wantsPause?"benched":"cut";
      return {say:["I "+verb+" "+(L.length===1?L[0].name:plural(L.length,"card")+": the "+what)+"."+(wantsPause?" Greyed out, not gone.":"")],
        title:(wantsPause?"Without the ":"No ")+what,whatIf:whatIf||L.length>3,ops:[{op:wantsPause?"pause":"remove",cards:L.map(c=>c.name)}]};
    }
    if(found.length&&(wantsAdd||whatIf)){
      const L=found.filter(c=>!inDeck(c));
      if(!L.length)return {say:[found[0].name+" is already on the table."],ops:[{op:"select",card:found[0].name}]};
      return {say:[L.length===1?L[0].why:"Mustering "+plural(L.length,"card")+"."],title:L.map(c=>c.name).join(" and "),whatIf,ops:[{op:"add",cards:L.map(c=>c.name)}]};
    }
    if((wantsAdd||whatIf||wantsTheme)&&!empty(f)){
      const what=label(f,ctx),q=queryFor(f);
      const pool=ctx.C.filter(c=>!inDeck(c)&&matches(c,f,ctx)).sort((a,b)=>"syw".indexOf(a.tag)-"syw".indexOf(b.tag));
      const want=f.n||(f.all?10:f.ranks.length&&!q?2:5);
      if(!q){ // a job the table already understands: answer from the cards on hand
        if(!pool.length)return {say:["I have no more "+what+" to offer from this pool."],ops:[]};
        const L=pool.slice(0,want);
        return {say:["Here are "+plural(L.length,"more card")+" for "+what+"."],title:"More "+what,whatIf:whatIf||L.length>2,ops:[{op:"add",cards:L.map(c=>c.name)}]};
      }
      return {say:[],title:(f.all?"All the ":"")+cap(what),whatIf:true,replace:true,
        ops:[{op:"search",query:q,limit:want,then:"add",what,phrase:f.sub&&!f.types.length&&!f.kw.length?f.phrase:"",local:pool.slice(0,want).map(c=>c.name)}]};
    }
    if(found.length===1)return {say:[found[0].name+": "+found[0].why],ops:[{op:"select",card:found[0].name}]};
    return {say:["I did not follow that. Try \"what if we added all the Dragons\", \"bench everything over 6 mana\", \"swap one card for another\" or \"what is this deck missing\"."],ops:[]};
  }

  function payload(text,ctx){
    return {text,commander:ctx.commander,identity:ctx.identity,
      ranks:ctx.R.map((g,i)=>({name:g.n,job:g.d,count:ctx.count(i),target:g.t,note:ctx.rankNote?ctx.rankNote(i):""})).filter(r=>r.target>0||r.count>0),
      bracket:ctx.bracket?{measured:ctx.bracket.assignedBracket,name:ctx.bracket.assignedBracketName}:null,
      playerAsked:{standing:ctx.memory||"",...(ctx.asked||{})},
      deck:ctx.C.filter(c=>ctx.deckHas(c.i)).map(c=>({name:c.name,rank:ctx.R[c.r].n,mv:c.mv,type:c.line||c.type,paused:ctx.paused(c.i),gameChanger:!!c.gc,inStock:!!c.stock})),
      pool:ctx.C.filter(c=>!ctx.deckHas(c.i)).slice(0,160).map(c=>({name:c.name,rank:ctx.R[c.r].n,mv:c.mv,type:c.line||c.type,inStock:!!c.stock})),
      stats:{score:ctx.stats.score,averageManaValue:+ctx.stats.avg.toFixed(2),heat:ctx.stats.heat}};
  }
  function clean(p){
    if(!p||typeof p!=="object")return null;
    const say=(Array.isArray(p.say)?p.say:[p.say]).filter(s=>typeof s==="string"&&s.trim()).slice(0,2).map(s=>s.trim().slice(0,220));
    const ops=(Array.isArray(p.ops)?p.ops:[]).filter(o=>o&&typeof o.op==="string").slice(0,16);
    return {say,ops,whatIf:!!p.whatIf,replace:!!p.replace,title:typeof p.title==="string"?p.title.slice(0,60):""};
  }
  async function interpret(text,ctx){
    const cfg=window.WAR_TABLE_CONFIG||{};
    try{
      if(typeof cfg.brain==="function"){const p=clean(await cfg.brain(payload(text,ctx)));if(p)return p;}
      else if(cfg.professorUrl){
        const r=await fetch(cfg.professorUrl,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload(text,ctx))});
        if(r.ok){const p=clean(await r.json());if(p)return p;}
      }
    }catch(e){/* fall through to the built-in rules */}
    return clean(local(text,ctx));
  }
  return {interpret,local,describe,payload,pluralWord};
})();
