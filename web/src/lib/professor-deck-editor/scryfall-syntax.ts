import {families} from "../semantic-visualization/creature-language";
// All advanced searches are read-only. Query contents are data, never a URL or API options.
export const scryfallInstructions = [
  'Only search physical paper printings. Use the scryfall tool to actually search Magic’s public catalog when asked to find/list/discover cards by properties, combine constraints, find specific versions, or run Scryfall syntax. Also use it to research candidates beyond the supplied deck when helpful. Use artwork ONLY for a single tag with no other filters. A named card plus art MUST use scryfall, e.g. !"Card Title" art:moon to=prints. Prefer ordinary search for simple local binder/shop filters. For complex local filters use scryfall with from set to binder/shop/deck. This overrides simpler search instructions. For actions on existing numbered results keep using result tools.',
  'Return one tool {"type":"scryfall","name":"<Scryfall expression>","from":"catalog","to":"cards","cards":[]}. Put ONLY the public card expression in name, never a question, account data, a URL or player instructions. from=catalog|shop|binder|deck. to=cards (distinct names), prints (exact versions), art (distinct illustrations). Optional maxSubtotal in dollars for a SHOP per-copy ceiling only. Do not invent results or combine with edits. Preserve all constraints on refinement, using recentResults.searchQuery. Ask for clarification if needed.',
  'Spaces mean AND. Group OR alternatives in parentheses. Negate with - including -(A or B). Quote phrases. !"Exact Name" is exact; name:/regex/ searches names. t:legendary t:artifact (t:vehicle or t:spacecraft) is:commander for leaders. is:commander tests ability to lead; f:commander checks legality. Use both for playable leaders. f:modern, banned:commander, restricted:vintage. Use @deck for playable additions to this deck (resolves Commander legality and subset identity), not universal searches. id<=gu for blue/green identity incl colorless, id=gu for exactly both, c: is card color, c>=rg contains both, c=2, id:c. Never assume a color for a depicted subject.',
  'o:"draw a card" Oracle excludes reminder text; fo: includes reminder; ~ is self; kw:flying actual keyword; o:/regex/ can match patterns. Escape JSON backslashes. otag:removal functional Tagger labels vs art:dog illustrated subject vs t:dog subtype. Multiple art tags intersect. a:"John Avon" illustrator, ft: flavor, wm: watermark. Use precise singular art tags. For a sea creature depicted in artwork use art:sea-creature. Use @sea for the full family of sea creature types, separate from the smaller set a specific commander counts. Distinguish triggered abilities from activation costs, costs from effects, text from rules. Use broad retrieval and inspect actual text for conditions Tagger cannot capture.',
  'm:{2}{U} mana symbols, mv<=3 mana value, produces:gu mana, devotion:{g}, is:hybrid, is:phyrexian, pow>tou, pt>=8, loy=3. is:permanent is:spell is:mdfc is:transform is:modal is:fetchland is:shockland. r:common vs in:common (ever printed); e:mh3 vs in:mh3; cn:123, st:masters, b:rav, year>=2020, date<2023-01-01, lang:ja, is:reprint, new:art, is:unique, paperprints=1, is:foil, is:nonfoil, is:etched, border:borderless, frame:1993, is:full, is:promo, is:universesbeyond. include:extras for tokens. Paper by default.',
  'usd<5 vs usd<=5, eur, tix are market estimates, never shop inventory. For store price use maxSubtotal and no usd filter. Use order:usd direction:asc prefer:usd-low for cheapest or order:released direction:desc prefer:newest; order:edhrec, order:power, order:artist, order:cmc. Distinct artwork uses to=art only, never is:unique (that means a single printing). An old border includes (frame:1993 or frame:1997). Never use an artist or artwork tag to claim strategic synergy.'
].join(" ");

export type SearchScope="catalog"|"deck"|"binder"|"shop";
export type CardSearch={query:string; unique:"art"|"prints"|"cards"; scope:SearchScope; marketOnly:boolean};
export function publicExpression(value:unknown){
  if(typeof value!=="string"||value.length>520)return;
  const q=value.trim().replace(/[“”]/g,'"').replace(/[’]/g,"'");
  if(!q||/[\u0000-\u001f\u007f]|@|https?:|www\.|(?:\d[(). -]*){9}|(?:customer|account|store|order|deck|user)[_-]?id\b|(?:api[_-]?key|bearer|password|secret)\b/i.test(q.replace(/(?:^|\s)@@(?=\s|$)/g,"")))return;
  return q;
}

export function searchSpec(value:unknown, scope:unknown, unique:unknown, identity?:string[], raw=false):CardSearch|undefined{
  if(typeof value!=="string"||value.length>520)return;
  if(/@deck\b/i.test(value)&&!identity)return;
  // Oracle categories such as "permanent" are not printed types. Fix aliases outside quotes and regexes only.
  const expression=raw?value:value.replace(/"(?:\\.|[^"\\])*"|\/(?:\\.|[^/\\])+\/|\b(?:t|type):(permanent|spell|commander|historic|party|outlaw|modal)\b/gi,
    (token,kind)=>kind?"is:"+kind.toLowerCase():token);
  const q=publicExpression(expression.replace(/@sea\b/gi,"("+families[0].types.map(t=>"t:"+t).join(" or ")+")").replace(/(^|[\s(])@deck\b/gi,(_,space)=>space+"(f:commander id<="+(identity?.join("")||"c")+")"));
  if(!q)return;
  // Ignore parentheses and display operators inside quoted Oracle text and regexes.
  const outer=q.replace(/"(?:\\.|[^"\\])*"|\/(?:\\.|[^/\\])+\//g,"X");
  if(!raw){
    const words=outer.replace(/[()]/g," ").split(/\s+/).filter(Boolean);
    if(!words.every(w=>/^(?:or|and|[+]{2}|@@|-?X|-?!\S+|-?[a-z][\w-]*(?::|[<>=!]=?).+|-?)$/i.test(w)))return;
  }
  if(!/(?:^|\s|\()[-!]?(?!(?:unique|display|order|prefer|direction|include):)[a-z][\w-]*[:=<>!]|!["\w]/i.test(outer)&&!raw)return;
  const mode=outer.match(/(?:^|\s)unique:(art|cards|prints)\b/i)?.[1].toLowerCase()??(/(?:^|\s)\+\+(?:\s|$)/.test(outer)?"prints":/(?:^|\s)@@(?:\s|$)/.test(outer)?"art":unique);
  const marketOnly=/(?:^|[\s(])(?:game:(?!paper\b)|is:(?:digital|alchemy)|-game:paper)/i.test(outer);
  const origin=marketOnly?"catalog":scope==="shop"||scope==="deck"||scope==="binder"?scope:"catalog";
  return {query:q,scope:origin,unique:origin!=="catalog"?"prints":mode==="art"||mode==="prints"?mode:"cards",marketOnly};
}

export function searchParams(spec:CardSearch){
  // Scryfall rejects display modifiers inside groups. Leave quoted strings and regular expressions intact.
  const modifiers:string[]=[];
  const filters=spec.query.replace(/"(?:\\.|[^"\\])*"|\/(?:\\.|[^/\\])+\/|(?:^|\s)(?:(?:display|order|direction|prefer|unique|include):[\w-]+|\+\+|@@)(?=$|\s)/gi,token=>{
    if(token.startsWith('"')||token.startsWith("/"))return token;
    if(!/^(?:unique:|\+\+|@@)/i.test(token.trim()))modifiers.push(token.trim());
    return "";
  }).trim();
  const q=["("+filters+") game:paper",...modifiers].join(" ");
  return new URLSearchParams({q,unique:spec.unique});
}
