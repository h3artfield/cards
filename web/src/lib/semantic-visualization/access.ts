import {matchup,finish,lanes} from "../professor-deck-editor/matchup";
import {observed} from "./observed";
import { profile } from "./compositions";
import type { DeckMapCard } from "./deck-links";
type Item = DeckMapCard & { quantity?: number; isCommander?: boolean };
type Face = { name: string; oracleText?: string | null; typeLine?: string | null; manaValue?: number | null };
const pct = (x: number) => Math.round(x * 1000) / 10;
// P(draws contain two distinct representatives). Inclusion/exclusion alone
// overcounts hands with a single card in the overlap and no other enabler/payoff.
export function pairedAccess(
  n: number,
  k: number,
  a: number,
  b: number,
  both: number,
  leadA = false,
  leadB = false,
) {
  if (
    ![n, k, a, b, both].every(Number.isInteger) ||
    Math.min(n, k, a, b, both) < 0 ||
    k > n ||
    both > Math.min(a, b) ||
    a + b - both > n
  )
    throw RangeError("Invalid role counts");
  const miss = (m: number, draw = k, total = n) => {
    let p = 1;
    for (let i = 0; i < draw; i++) p *= Math.max(0, total - m - i) / (total - i);
    return p;
  };
  if (leadA && leadB) return 1 - miss(a + b - both);
  if (leadA) return 1 - miss(b);
  if (leadB) return 1 - miss(a);
  const union = a + b - both;
  const collision = k && both ? ((both * k) / n) * miss(union - 1, k - 1, n - 1) : 0;
  return Math.max(0, Math.min(1, 1 - miss(a) - miss(b) + miss(union) - collision));
}
export function accessReport(cards: Item[], librarySize: number) {
  if (!Number.isInteger(librarySize) || librarySize < 10 || librarySize > 100) return [];
  const rows = cards.map((c) => ({ c, p: profile(c), q: c.quantity ?? 1 }));
  if (rows.filter((r) => !r.c.isCommander).reduce((s, r) => s + r.q, 0) > librarySize) return [];
  const signals = new Set(rows.flatMap((r) => [...r.p.uses]));
  return [...signals]
    .flatMap((signal) => {
      const a = rows.filter((r) => r.p.makes.has(signal)),
        b = rows.filter((r) => r.p.uses.has(signal));
      if (!a.length || !b.length) return [];
      const sum = (list: typeof a) => list.reduce((s, r) => s + (r.c.isCommander ? 0 : r.q), 0);
      const x = sum(a),
        y = sum(b),
        z = sum(a.filter((r) => b.includes(r))),
        ca = a.some((r) => r.c.isCommander),
        cb = b.some((r) => r.c.isCommander);
      const odds = (l = x, r = y, k = 10) => pairedAccess(librarySize, k, l, r, z, ca, cb);
      const p = odds();
      if (!p) return [];
      const room = x + y - z < librarySize;
      const left = room ? odds(x + 1) - p : 0,
        right = room ? odds(x, y + 1) - p : 0;
      const gain = Math.max(left, right);
      return [
        {
          signal,
          producers: x,
          payoffs: y,
          overlap: z,
          commander: ca && cb ? "either" : ca ? "producer" : cb ? "payoff" : null,
          ten: pct(p),
          thirteen: librarySize >= 13 ? pct(odds(x, y, 13)) : null,
          add: gain > 0.0005 ? (left > right ? "producer" : "payoff") : null,
          gain: pct(gain),
          from: a.slice(0, 3).map((r) => r.c.name),
          to: b.slice(0, 3).map((r) => r.c.name),
        },
      ];
    })
    .sort((a, b) => b.gain - a.gain || b.ten - a.ten);
}
export function toMapCard(c: Face): DeckMapCard {
  return { name: c.name, typeLine: c.typeLine ?? "", oracleText: c.oracleText ?? "", mv: c.manaValue };
}
// Three natural land drops plus any bonus plays on turn three in multiplayer.
export function landSupply(text:string, lands:number){
 const m=text.match(/play (an|one|two) additional lands? on each of your turns/i);
 if(!m||!Number.isInteger(lands)||lands<0||lands>99)return;
 function choose(n:number,k:number){if(n<k)return 0;let value=1;for(let i=1;i<=k;i++)value=value*(n+1-i)/i;return value}
 const need=m[1]==="two"?5:4;
 const tail=(n:number)=>{let value=0;for(let j=need;j<=10;j++)value+=choose(n,j)*choose(99-n,10-j)/choose(99,10);return pct(value)};
 return {lands,need,ten:tail(lands),plusTwo:tail(Math.min(99,lands+2)),check:"Natural land count by card ten, before mulligans. Compare extra plays against actual access to lands in hand, on top or in the graveyard. A ramp spell putting a land directly into play does not supply an extra land play."}
}
export function packageAudit(leader: Face, library: Face[], options: Face[] = [],landSlots?:number) {
  const cards = [{ ...toMapCard(leader), isCommander: true }, ...library.map(toMapCard)];
  if (library.length > 99)
    return { packages: [], interpretation: "Check deck size before comparing access." };
  const inDeck = new Set(cards.map((c) => c.name));
  const spare = options.filter((c) => !inDeck.has(c.name)).map((c) => profile(toMapCard(c)));
  const multiplier = cards.filter((c) =>
    /entering (?:the battlefield )?causes a triggered ability|triggers an additional time/i.test(
      c.oracleText,
    ),
  );
  const report=accessReport(cards,99);
  const blink = report.find((r) => r.signal === "blink");
  const roleTradeoffs =
    blink && blink.payoffs >= 5 && multiplier.length
      ? {
          cards: multiplier.map((c) => c.name),
          entryPayoffs: blink.payoffs,
          blinkSources: blink.producers,
          check:
            "An entry multiplier is not a blink spell. Check which of these entries it actually doubles. Compare the marginal value of another blink spell against losing that multiplier. Keep the multiplier in a supported payoff or flex slot when possible, and name the alternative cut.",
        }
      : undefined;
  const removed=accessReport(cards.slice(1),99);
  const packages = report
    .filter((r) => r.signal !== "landfall")
    .slice(0, 5)
    .map((r) => ({
      ...r,
      withoutCommander:(removed.find(x=>x.signal===r.signal)?.ten??0),
      examplesToCheck: r.add
        ? spare
            .filter((p) => (r.add === "producer" ? p.makes : p.uses).has(r.signal))
            .slice(0, 3)
            .map((p) => p.name)
        : [],
    }));
  const rows=cards.map((c,i)=>({...c,isCommander:i===0,land:false,quantity:1,roles:[],key:c.name,oracleId:"",mv:c.mv??null}));
  const bench=[...rows,{...rows[0],name:"",isCommander:false,land:true,oracleText:"",quantity:99-library.length}];
  return {
    podTest:{
      assumptions:"Four players, 40 life, 11 cards seen by turn four. Heuristic text matches, not guaranteed responses or wins. Land abilities excluded. Verify each against Oracle. Identify a concrete counterplay window, then assess the deck after commander removal.",
      matchups:lanes.map(l=>{const m=matchup(bench,l,4);return {threat:l,access:m.prob,possible:m.hits.slice(0,3).map(c=>c.name),conditional:m.restricted.slice(0,2).map(c=>c.name)}}),
      arithmetic:finish(rows,40,3),
      observedInOtherGames:observed.filter(s=>s.names.every(n=>inDeck.has(n))).slice(0,2)
    },
    packages,
    roleTradeoffs,
    extraLandSupply:landSlots==null?undefined:landSupply(leader.oracleText??"",landSlots),
    interpretation:
      "Inferred event pairs. Percent to see two distinct roles in 10 or 13 cards, counting the commander as available. No castability, timing, target or trigger guarantees. Gain is percentage points for replacing a neutral card with one pure missing role. Verify each example against Oracle text, budget, role and the actual cut. Do not maximize incidental events. Prefer a repeatable engine or a second route to the player's finish.",
  };
}
