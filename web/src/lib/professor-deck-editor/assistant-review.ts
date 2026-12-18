import type { Tool } from "./assistant-tools";
import { swapProblem } from "./coach-lookup";
import { planMissingCart } from "./deck-bridge";
import { deckColorIdentityV1, deckLibrarySizeV1, mainboardLibraryCountV1, type EditableDeckV1 } from "./types-v1";
import type { Rules } from "./coach-goals";
import type { ThemeCard } from "./retheme";
import { normalizeCardName, playableCopy } from "../collection/owned-index";

type Context = { locked: string[]; rules: Rules };
type Pair = { in: string; out: string };

// Keep the ordinal of each visible option. Never feed user-authored "reasons"
// to the model as evidence, or silently renumber an unavailable option.
export function reviewOptions(deck: EditableDeckV1, context: Context, pool: ThemeCard[], proposals: Pair[]) {
  if (!proposals.length) return;
  const byName = new Map(pool.map(c => [normalizeCardName(c.name), c]));
  const colors = deckColorIdentityV1(deck);
  return proposals.slice(0,5).map((p,i) => {
    const option = i + 1;
    const card = byName.get(normalizeCardName(p.in));
    const cut = deck.cards.find(c => c.board === "mainboard" && c.name === p.out);
    if (!card || (!cut && p.out !== "Open slot") || !card.ci.every(c => colors.includes(c)))
      return {option, unavailable:true};
    const pair = {in:card.name, out:p.out};
    const problem = swapProblem(deck, {activePlan:context.rules, locked:context.locked, messages:[], proposals:[]}, pair);
    return problem ? {option, unavailable:true} : {option,...pair};
  });
}

// The model proposes a change. Independently verify the entire batch on the
// current saved list, using private inventory only on the server.
export async function editProblem(deck: EditableDeckV1, context: Context, pool: ThemeCard[], tools: Tool[]) {
  const edits = tools.filter(t => t.type==="swap" || t.type==="add");
  if(!edits.length) return;
  const {rules,locked} = context;
  const cuts = new Set<string>();
  const added = new Map<string,ThemeCard>();
  for(const t of edits) {
    const pair = {in:t.cards.at(-1)!, out:t.type==="swap"?t.cards[0]:"Open slot"};
    const issue = swapProblem(deck,{activePlan:rules,locked,messages:[],proposals:[]},pair);
    if(issue) return issue;
    const card = pool.find(c=>c.name===pair.in);
    if(!card || added.has(card.id) || cuts.has(pair.out))
      return "Choose a different card for each cut and each addition.";
    if(t.type==="swap") cuts.add(pair.out);
    added.set(card.id,card);
  }
  if(mainboardLibraryCountV1(deck)+added.size-cuts.size>deckLibrarySizeV1(deck))
    return "There aren’t enough open slots. Choose a cut for each extra card.";
  const cap = Math.min(rules.cap ?? Infinity,...edits.map(t=>Math.round((t.maxSubtotal??Infinity)*100)));
  if(!rules.owned && !Number.isFinite(cap)) return;
  try {
    const {dataStore}=await import("../storage/data-store");
    const cards=(await dataStore.getCollectionCards(deck.storeId,deck.customerId))
      .filter(c=>c.storeId===deck.storeId&&c.customerId===deck.customerId&&playableCopy(c));
    const missing=[...added.values()].filter(c=>!cards.some(b=>b.oracleId ? b.oracleId===c.id :
        normalizeCardName(b.displayName)===normalizeCardName(c.name)));
    if(!missing.length) return;
    if(rules.owned) return "I couldn’t verify "+missing.map(c=>c.name).join(", ")+" in your binder. I kept your binder-only limit.";
    const {matchProfessorDeckCardsInStoreInventory}=await import("../deck-synthesis/professor-brew-inventory-match-v4-3-v1");
    const {inventoryByName}=await matchProfessorDeckCardsInStoreInventory({storeSlug:deck.storeSlug,cardNames:missing.map(c=>c.name)});
    const quote=planMissingCart(missing.map(c=>({name:c.name,copies:1})),inventoryByName,[]);
    if(quote.unavailable || quote.count!==missing.length) return "I can’t verify a purchasable copy of every addition within your budget.";
    if(Math.round(quote.price*100)>cap)
      return "The missing additions together cost $"+quote.price.toFixed(2)+", above your $"+(cap/100).toFixed(2)+" limit.";
  } catch {
    return "I couldn’t check your binder or current prices. Try again before changing this deck.";
  }
}
