import type { CollectionCard } from "../types";
import type { InterpretedPatch } from "../store-inventory/interpret-inventory-query";
import {
  normalizeCardName,
  buildOwnedCardIndex,
  ownedQuantityFor,
  playableCopy,
} from "../collection/owned-index";
import { cardMatchesSemanticFilter } from "../deck-builder/store-inventory-semantic";
import type { ResultMemory } from "./result-memory";
import type { Tool } from "./assistant-tools";
import { deckBridge, matchingOffers, planCart } from "./deck-bridge";
import { MAX_CHECKOUT_LINES } from "../store-inventory/validate-cart";
import { binderPriceGap } from "../collection/collection-finish";
import { filterBinderCards } from "../collection/collection-binder";
import type { CartLine } from "../store-inventory/cart";
import type { ProfessorDeckInventoryEntryV43 } from "../deck-synthesis/professor-brew-inventory-match-v4-3-v1";

export type AccountPlan = {
  items: { name: string; quantity: number; missing: boolean; samePrinting?: boolean }[];
  maxSubtotal?: number;
};

// Merge the validated steps for a single confirmation. A partial or ambiguous
// match must never silently turn into an order for every card in the binder.
export function planAccountCards(tools: Tool[], selected: string[] = []): AccountPlan {
  const result: AccountPlan = { items: [] };
  const seen = new Set<string>();
  const category = (t: Tool) => (t.type === "hold" ? "cart" : t.type);
  for (const step of tools) {
    if (
      !["cart", "binder", "removeBinder", "inspect"].includes(category(step)) ||
      category(step) !== category(tools[0])
    )
      throw Error("Review one kind of action at a time.");
    if (step.scope === "deck") throw Error("Open a saved deck to use the whole list.");
    if (step.scope === "selection" && step.cards.length)
      throw Error("Choose either named cards or a selection.");
    const names = step.scope === "selection" ? [...new Set(selected)] : step.cards;
    if (!names.length) throw Error("Choose the cards by name or select them first.");
    const quantity = step.quantity ?? 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99)
      throw Error("Use 1 to 99 copies per card.");
    if (step.maxSubtotal != null) {
      if (!Number.isFinite(step.maxSubtotal) || step.maxSubtotal < 0)
        throw Error("Confirm your spending limit.");
      result.maxSubtotal = Math.min(result.maxSubtotal ?? Infinity, step.maxSubtotal);
    }
    for (const name of names) {
      const key = normalizeCardName(name);
      if (!key || /[\r\n]/.test(name) || name.length > 220) throw Error("Use full card names.");
      if (seen.has(key)) throw Error("Please specify a single quantity for " + name + ".");
      seen.add(key);
      result.items.push({ name, quantity, missing: !!step.missing, ...(step.samePrinting?{samePrinting:true}:{}) });
    }
  }
  if (!result.items.length) throw Error("Choose at least one card first.");
  if (category(tools[0]) === "cart" && result.items.length > MAX_CHECKOUT_LINES)
    throw Error("Choose up to " + MAX_CHECKOUT_LINES + " different cards at a time.");
  return result;
}

export function binderResultSet(matches: CollectionCard[]): ResultMemory | undefined {
  if (!matches.length) return;
  return {
    source: "binder",
    shown: matches.length,
    rows: matches.map((c) => ({
      name: c.displayName,
      id: c.scryfallId ?? "",
      setName: c.setName,
      number: c.cardNumber,
      finish: c.detailsChosen ? c.finish : undefined,
    })),
  };
}

export function binderShortfalls(plan: AccountPlan, cards: CollectionCard[]) {
  const owned = buildOwnedCardIndex(cards);
  return plan.items
    .map((item) => ({
      ...item,
      quantity: item.missing ? Math.max(0, item.quantity - ownedQuantityFor(item, owned)) : item.quantity,
    }))
    .filter((item) => item.quantity > 0);
}

// A removal names a specific owned row. Never guess which printing to
// remove when the same card appears more than once.
export function planBinderRemoval(tools: Tool[], cards: CollectionCard[], selected?: Set<string>) {
  if (tools.some((t) => t.type !== "removeBinder" || t.missing))
    throw Error("Choose owned copies to remove.");
  const selection = tools.some((t) => t.scope === "selection");
  if (selection && tools.some((t) => t.scope !== "selection"))
    throw Error("Use a selection or named cards for a removal, separately.");
  const eligible = cards.filter((c) => playableCopy(c) && (!selection || selected?.has(c.id)));
  const plan = planAccountCards(
    tools,
    eligible.map((c) => c.displayName),
  );
  return plan.items.map(({ name, quantity }) => {
    const matches = eligible.filter((c) => normalizeCardName(c.displayName) === normalizeCardName(name));
    const available = matches.reduce((n, c) => n + (c.quantity ?? 1), 0);
    if (available < quantity)
      throw Error("I can verify " + available + " of " + name + " in your binder. Nothing will be removed.");
    return {
      name,
      quantity,
      rows: matches.map((c) => ({
        id: c.id,
        displayName: c.displayName,
        available: c.quantity ?? 1,
        scryfallId: c.scryfallId,
        setName: c.setName,
        number: c.cardNumber,
        finish: c.detailsChosen ? c.finish : undefined,
        condition: c.detailsChosen ? c.conditionEstimate : undefined,
        updatedAt: c.updatedAt,
        take: matches.length === 1 ? quantity : 0,
      })),
    };
  });
}
export type BinderRemoval = ReturnType<typeof planBinderRemoval>;
export function binderRemovalReady(groups: BinderRemoval) {
  return (
    groups.length > 0 &&
    groups.every(
      (group) =>
        group.rows.every((r) => Number.isSafeInteger(r.take) && r.take >= 0 && r.take <= r.available) &&
        group.rows.reduce((n, r) => n + r.take, 0) === group.quantity,
    )
  );
}
export function binderRemovalWrites(groups: BinderRemoval, latest: CollectionCard[]) {
  if (!binderRemovalReady(groups)) throw Error("Select the exact quantities by printing.");
  const changes = groups.flatMap((g) => g.rows.filter((r) => r.take > 0));
  if (new Set(changes.map((r) => r.id)).size !== changes.length)
    throw Error("Review these duplicate entries.");
  return changes.map((r) => {
    const card = latest.find((c) => c.id === r.id);
    if (
      !card ||
      !playableCopy(card) ||
      card.updatedAt !== r.updatedAt ||
      card.displayName !== r.displayName ||
      (card.quantity ?? 1) !== r.available ||
      card.scryfallId !== r.scryfallId ||
      card.setName !== r.setName ||
      card.cardNumber !== r.number ||
      (card.detailsChosen ? card.finish : undefined) !== r.finish ||
      (card.detailsChosen ? card.conditionEstimate : undefined) !== r.condition
    )
      throw Error("Your collection changed. Ask again for a fresh review.");
    return {
      id: r.id,
      take: r.take,
      body: { quantity: r.available - r.take, expectedQuantity: r.available, expectedUpdatedAt: r.updatedAt },
    };
  });
}

export function quoteAccountCards(
  plan: AccountPlan,
  inventory: Record<string, ProfessorDeckInventoryEntryV43>,
  owned: CollectionCard[],
  cart: CartLine[],
) {
  const rows = deckBridge(
    plan.items.map(({ name, quantity }) => ({
      name,
      key: name,
      quantity,
      isCommander: false,
      land: false,
      oracleText: "",
      oracleId: "",
      typeLine: "",
      roles: [],
      mv: null,
    })),
    owned,
    inventory,
    {},
    {},
    cart,
  );
  const unmatched:string[]=[];
  for(const [i,item] of plan.items.entries()){
    if(!item.samePrinting)continue;
    const row=rows[i];
    const need=item.quantity-(item.missing?row.owned:0);
    row.offers=matchingOffers(row.offers,need);
    if(need>1&&!row.offers.length)unmatched.push(item.name);
  }
  const net = rows.map((row, i) => ({ ...row, owned: plan.items[i].missing ? row.owned : 0 }));
  const basket = planCart(net, true);
  const unverified = rows
    .filter(({ card, offers }) => {
      const stock = inventory[card.name];
      return (
        !offers.length &&
        stock &&
        [stock, ...(stock.shelfCopies ?? [])].some(
          (i) => i.quantity > 0 && (i.cartEligible == null || i.onlineQty == null),
        )
      );
    })
    .map((r) => r.card.name);
  const stalePrices = rows
    .flatMap((r) => r.offers)
    .filter(
      (o) =>
        o.quantity &&
        cart.some((c) => c.inventoryItemId === o.inventoryItemId && c.unitPrice !== o.unitPrice),
    )
    .map((o) => o.name);
  return {
    basket,
    unmatched,
    rows,
    unverified,
    stalePrices,
    overLimit: plan.maxSubtotal != null && basket.price > plan.maxSubtotal,
  };
}

export const pickupInstructions =
  "Pickup holds last 7 days where supported. Review the full cart and choose Reserve — pay in store. A hold starts only after the store confirms it.";
export async function creditMessage(slug: string) {
  try {
    const res = await fetch("/api/store/" + encodeURIComponent(slug) + "/trade-credit", {
      cache: "no-store",
      credentials: "same-origin",
    });
    if (res.status === 401 || res.status === 403) return "Sign in at this store to check your credit.";
    if (!res.ok) throw Error();
    const amount = (await res.json()).balance?.balance;
    if (!Number.isFinite(amount)) throw Error();
    return "Your store credit is $" + amount.toFixed(2) + ".";
  } catch {
    return "I couldn’t verify the credit balance at this store. Try again from your account.";
  }
}
export async function recentPurchases(slug: string, names: string[]) {
  try {
    const res = await fetch("/api/store/" + encodeURIComponent(slug) + "/purchases", {
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!res.ok) throw Error();
    const body = (await res.json()) as {
      purchases: {
        completedAt: string;
        subtotal: number;
        tradeCreditApplied: number;
        lines: { displayName: string; quantity: number }[];
      }[];
    };
    const recent = body.purchases
      .filter(
        (p) =>
          !names.length ||
          p.lines.some((l) => names.some((n) => normalizeCardName(n) === normalizeCardName(l.displayName))),
      )
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
      .slice(0, 5);
    return recent.length
      ? "Recent completed counter purchases\n" +
          recent
            .map(
              (p) =>
                p.completedAt.slice(0, 10) +
                " · $" +
                p.subtotal.toFixed(2) +
                " · $" +
                p.tradeCreditApplied.toFixed(2) +
                " credit used\n" +
                p.lines
                  .filter(
                    (l) =>
                      !names.length ||
                      names.some((n) => normalizeCardName(n) === normalizeCardName(l.displayName)),
                  )
                  .slice(0, 8)
                  .map((l) => l.displayName + " × " + l.quantity)
                  .join(", ") +
                (!names.length && p.lines.length > 8 ? " …" : ""),
            )
            .join("\n")
      : "No matching purchases in recent counter history.";
  } catch {
    return "I couldn’t verify recent purchases for this store.";
  }
}
export function binderSearch(
  cards: CollectionCard[],
  p: InterpretedPatch,
  prices?: Record<string, number> | null,
) {
  const counts = { two: 2, three: 3, four: 4, five: 5 };
  const count = p.colorCount === "all" || p.colorCount === "multicolor" ? undefined : counts[p.colorCount];
  const price = (c: CollectionCard) => (binderPriceGap(c) ? undefined : prices?.[c.id]);
  const rows = filterBinderCards(cards, {
    game: "magic",
    query: p.q,
    sort: p.sortByArtist ? "artist" : p.sortBy === "name" ? "name" : p.sortBy === "cmc_asc" || p.sortBy === "cmc_desc" ? "cmc" : "newest",
    filter: p.cardType === "commander" ? "commanders" : "all",
    browse: {
      colors: p.selectedColors,
      artist: p.artist,
      colorMode: p.colorMode,
      typesAny: p.cardTypes,
      cmc: p.manaValuePreset,
      typeLine: p.typeLine,
      rarityAny: p.rarityAny,
      finish: p.finish,
      rulesText: p.rulesText,
      commanderColors: p.commanderColors,
      format: p.format,
    },
  }).filter((c) => {
    const identity = c.colorIdentity ?? c.colors;
    const n = new Set(identity?.filter((x) => "WUBRG".includes(x))).size;
    if (p.colorCount === "multicolor" && n < 2) return false;
    if (count && n !== count) return false;
    const amount = price(c);
    if (p.listPriceMin != null || p.listPriceMax != null) {
      if (amount == null || !Number.isFinite(amount) || amount <= 0) return false;
      if (p.listPriceMin != null && amount < p.listPriceMin) return false;
      if (p.listPriceMax != null && amount > p.listPriceMax) return false;
    }
    // Collection rows include Oracle text but no keyword index. Use complete terms,
    // so e.g. "ward" cannot match a card that merely says "toward".
    const text = c.oracleText ?? "";
    const keywords = p.baseSemantic?.keywordsAny?.filter((k) =>
      new RegExp("\\b" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i").test(text),
    );
    return cardMatchesSemanticFilter(
      {
        name: c.displayName,
        setName: c.setName,
        oracleId: c.oracleId,
        oracleText: text,
        typeLine: c.typeLine,
        rarity: c.rarity,
        cmc: c.cmc,
        colorIdentity: identity,
        colors: c.colors,
        keywords,
      },
      p.baseSemantic,
    );
  });
  if (p.sortByArtist) return rows;
  if (p.sortBy === "cmc_desc") rows.sort((a, b) => (b.cmc ?? -1) - (a.cmc ?? -1));
  if (p.sortBy === "price_asc" || p.sortBy === "price_desc") {
    const order = p.sortBy === "price_asc" ? 1 : -1;
    rows.sort((a, b) => {
      const x = price(a),
        y = price(b);
      return x && y ? order * (x - y) : Number(!!y) - Number(!!x);
    });
  }
  return rows;
}
