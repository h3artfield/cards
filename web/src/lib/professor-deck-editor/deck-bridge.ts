import type { CollectionCard } from "../types";
import type { ProfessorDeckInventoryEntryV43 as Stock } from "../deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import type { CartLine } from "../store-inventory/cart";
import { normalizeCardName as norm, collectionCardQuantity, playableCopy } from "../collection/owned-index";
import type { Piece } from "./workshop";

export type BridgeType = "binder" | "removeBinder" | "cart" | "clone" | "select" | "bench" | "cut";
export type BridgeAction = {
  type: BridgeType;
  cards: string[];
  missing?: boolean;
  samePrinting?: boolean;
  matchingNames?: string[];
  maxSubtotal?: number;
  quantity?: number;
  /** Per-card targets for a combined, single-confirmation action. */
  quantities?: Record<string, number>;
  /** In a mixed request, only these rows should deduct owned copies. */
  missingNames?: string[];
  name?: string;
};
export type PrintChoice = { scryfallId?: string; setName?: string };
export type BridgeRow = {
  card: Piece;
  owned: number;
  held: CollectionCard[];
  preferred?: PrintChoice;
  offers: CartLine[];
  printing?: PrintChoice;
};
function cardOffers(
  name: string,
  entry: Stock | undefined,
  cart: CartLine[],
  used: Set<string>,
  printing?: PrintChoice,
) {
  const offers: CartLine[] = [];
  for (const item of entry ? [entry, ...(entry.shelfCopies ?? [])] : []) {
    const id = item.inventoryItemId;
    if (
      !id ||
      used.has(id) ||
      id.startsWith("catalog:") ||
      !item.cartEligible ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity <= 0 ||
      !Number.isFinite(item.listPrice) ||
      !item.listPrice ||
      item.listPrice <= 0 ||
      item.onlineQty == null
    )
      continue;
    if (printing?.scryfallId && printing.scryfallId !== item.scryfallId) continue;
    used.add(id);
    offers.push({
      inventoryItemId: id,
      ...(item.scryfallId?{scryfallId:item.scryfallId}:{}),
      name,
      unitPrice: item.listPrice,
      setName: item.setName,
      setCode: item.setCode,
      collectorNumber: item.collectorNumber,
      condition: item.condition,
      finish: item.finish,
      gameKey:"magic",
      maxQuantity: Math.min(99, item.quantity),
      onlineQty: item.onlineQty,
      quantity: cart.find((l) => l.inventoryItemId === id)?.quantity ?? 0,
    });
  }
  offers.sort((a, b) => a.unitPrice - b.unitPrice || b.onlineQty! - a.onlineQty!);
  return offers;
}

// The deck shelf counts owned copies across printings. The cart can fill
// each remaining slot from any eligible listing, cheapest first.
export function planMissingCart(
  missing: readonly { name: string; copies: number }[],
  inventory: Record<string, Stock>,
  cart: CartLine[],
) {
  const used = new Set<string>();
  return planCart(
    missing.map(({ name, copies }) => ({
      card: { quantity: copies },
      owned: 0,
      offers: cardOffers(name, inventory[name], cart, used),
    })),
  );
}

export function deckBridge(
  cards: Piece[],
  binder: CollectionCard[],
  inventory: Record<string, Stock>,
  prints: Record<string, PrintChoice>,
  faces: Record<string, PrintChoice>,
  cart: CartLine[],
): BridgeRow[] {
  const reserved = new Set<string>(),
    used = new Set<string>();
  return cards.map((card) => {
    const printing = prints[card.key],
      entry = inventory[card.name];
    const held = binder.filter((b) => {
      if (!playableCopy(b) || reserved.has(b.id))
        return false;
      if (card.oracleId && b.oracleId) return b.oracleId === card.oracleId;
      return (
        (!!printing?.scryfallId && printing.scryfallId === b.scryfallId) ||
        (!!norm(card.name) && norm(b.displayName) === norm(card.name))
      );
    });
    held.forEach((b) => reserved.add(b.id));
    const owned = held.reduce((n, b) => n + collectionCardQuantity(b), 0);
    const offers = cardOffers(card.name, entry, cart, used, printing);
    return {
      card,
      held,
      owned,
      offers,
      printing,
      preferred: printing ?? (entry?.scryfallId ? entry : faces[card.name]),
    };
  });
}

// A single listing is homogeneous. Across listings require a known printing
// identifier, finish and condition. Never fill a matching order partially.
export function matchingOffers(offers:CartLine[],need:number):CartLine[]{
  if(need<=1)return offers;
  const groups=new Map<string,CartLine[]>();
  for(const offer of offers){
    const key=offer.scryfallId&&offer.finish&&offer.condition
      ? JSON.stringify([offer.scryfallId,offer.finish,offer.condition])
      : "sku:"+offer.inventoryItemId;
    const group=groups.get(key)??[];
    group.push(offer);
    groups.set(key,group);
  }
  const eligible=[...groups.values()].flatMap(group=>{
    const plan=planCart([{card:{quantity:need},owned:0,offers:group}]);
    return plan.unavailable?[]:[{group,price:plan.price}];
  });
  return eligible.sort((a,b)=>a.price-b.price)[0]?.group??[];
}

export function scopeBridgeTargets(rows: BridgeRow[], action?: Pick<BridgeAction, "quantities" | "missingNames" | "matchingNames" | "samePrinting" | "quantity" | "missing"> | null) {
  if(!action?.quantities&&!action?.samePrinting) return rows;
  const shortfalls = action.missingNames ? new Set(action.missingNames) : null;
  return rows.map(row => {
    const owned=shortfalls&&!shortfalls.has(row.card.name)?0:row.owned;
    const quantity=action.quantities?.[row.card.name]??action.quantity??row.card.quantity;
    const need=quantity-(action.missing?owned:0);
    return {...row,owned,card:{...row.card,quantity},
      offers:action.samePrinting&&(!action.matchingNames||action.matchingNames.includes(row.card.name))?matchingOffers(row.offers,need):row.offers};
  });
}

export function planCart(
  rows: { card: { quantity: number }; owned: number; offers: CartLine[] }[],
  missing = false,
  limit?: number,
) {
  const items: CartLine[] = [];
  let unavailable = 0,
    covered = 0;
  for (const row of rows) {
    const need = limit ?? Math.max(0, row.card.quantity - (missing ? row.owned : 0));
    const inCart = row.offers.reduce((n, c) => n + Math.min(c.quantity, c.maxQuantity), 0);
    covered += Math.min(inCart, need);
    let left = Math.max(0, need - inCart);
    for (const item of row.offers) {
      const quantity = Math.min(left, item.maxQuantity - item.quantity);
      if (quantity > 0) {
        items.push({ ...item, quantity });
        left -= quantity;
      }
    }
    unavailable += left;
  }
  return {
    items,
    unavailable,
    covered,
    count: items.reduce((a, c) => a + c.quantity, 0),
    price: items.reduce((a, c) => a + Math.round(100 * c.unitPrice) * c.quantity, 0) / 100,
  };
}

export function namedCards(phrase: string, cards: Piece[]) {
  // Consume the entire phrase. A partial match must never expand to the whole list.
  let rest = phrase
    .trim()
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/[.!?]+$/, "");
  const options = cards
    .flatMap((c) =>
      [c.name, c.name.split(" //")[0]].map((s) => ({
        card: c.name,
        s: s.toLowerCase().replaceAll("’", "'"),
      })),
    )
    .filter((o) => o.s)
    .sort((a, b) => b.s.length - a.s.length);
  const found = new Set<string>();
  while (rest) {
    const m = options.find(
      (o) =>
        rest === o.s ||
        rest.startsWith(o.s + ",") ||
        rest.startsWith(o.s + " and ") ||
        rest.startsWith(o.s + " & "),
    );
    if (!m) return [];
    found.add(m.card);
    rest = rest.slice(m.s.length).replace(/^(?:,\s*(?:and )?| and | & )/, "");
  }
  return [...found];
}
export function readDeckCommand(
  prompt: string,
  cards: Piece[],
  selected: Piece[],
): BridgeAction | string | null {
  const q = prompt
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/^(?:(?:please|can you|could you|would you) )+/i, "");
  const clone = q.match(
    /^(?:clone|copy|duplicate)(?: (?:this|my|the))?(?: deck| list| it)?(?: (?:as|named|called|and (?:name|call) it) (.+))?$/i,
  );
  if (clone) return { type: "clone", cards: [], name: clone[1] };
  const add = q.match(/^(?:add|put|save|move) (.+?) (?:to|into|in) (?:the |my )?(collection|binder|cart)$/i);
  const remove = q.match(
    /^(?:remove|take|delete) (.+?) (?:from|out of) (?:my |the )?(?:binder|collection)$/i,
  );
  const buy = q.match(/^(?:buy|purchase|shop for|order) (.+)$/i);
  const select = q.match(/^(?:select|highlight) (.+)$/i);
  const move = q.match(/^(bench|cut) (?:the )?(?:selected cards|selection|selected)$/i);
  if (!add && !remove && !buy && !select && !move) return null;
  const type: BridgeType = move
    ? move[1].toLowerCase() === "cut"
      ? "cut"
      : "bench"
    : select
      ? "select"
      : remove
        ? "removeBinder"
        : buy || add?.[2].toLowerCase() === "cart"
          ? "cart"
          : "binder";
  let target = move ? "selected" : (add ?? remove ?? buy ?? select)![1].trim();
  const count = target.match(/^(\d+|one|two|three|four) (?:copies? of )?(.+)$/i);
  let quantity: number | undefined;
  if (count) {
    quantity = Number(count[1]) || ["", "one", "two", "three", "four"].indexOf(count[1].toLowerCase());
    target = count[2];
    if (quantity < 1 || quantity > 99) return "Choose a quantity from 1 to 99.";
  }
  const missing = /\bmissing\b|don't own|do not own|still need/i.test(target);
  const all =
    /^(?:(?:my|this|the|entire|whole|all|of|in|from) )*(?:deck|list|it|everything|all|cards?|missing|missing cards?|missing copies|cards? (?:i (?:don't own|do not own|still need)|in (?:my|this|the) deck)|in.stock cards?)$/i.test(
      target,
    );
  const group = /^(?:all )?(?:the )?(selected cards?|selected|selection|these cards|them)$/i.test(target);
  const category = target.match(
    /^(?:all )?(?:my |the )?(lands?|creatures?|artifacts?|enchantments?|instants?|sorceries|planeswalkers?|commanders?|nonlands?)$/i,
  );
  const names = group
    ? selected.map((c) => c.name)
    : category
      ? cards
          .filter((c) => {
            const kind = category[1].toLowerCase().replace("sorceries", "sorcery").replace(/s$/, "");
            return kind === "commander"
              ? c.isCommander
              : kind === "nonland"
                ? !c.land
                : kind === "land"
                  ? c.land
                  : c.typeLine.split("—")[0].toLowerCase().includes(kind);
          })
          .map((c) => c.name)
      : all
        ? []
        : namedCards(target, cards);
  if (!names.length && !all) return group || category ? "No cards match that selection." : null;
  if (!names.length && type === "removeBinder")
    return "Select the cards to remove or give their exact names. I’ll show the printings first.";
  if (quantity && names.length !== 1) return "Specify one card for that quantity.";
  return { type, cards: names, missing, quantity };
}
