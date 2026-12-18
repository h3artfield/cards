import type { EditableDeckV1 } from "./types-v1";
import { normalizeOracleName } from "../deck-builder/golden-catalog/normalize-name";
import { scryfallFetch } from "../processing/scryfall-client";
import { inferInventoryFinish } from "../inventory/inventory-finish-v1";
import { collectionCardQuantity } from "../collection/owned-index";
import { editionList, personalPrints, storePrints } from "./coach-editions";

export const asksPrinting =
  /\b(?:printings?|prints?|reprints?|editions?|versions?|variants?|foil(?:s|ed)?|non[ -]?foil|etched|borderless|showcase|extended art|alternate art|full art|collector (?:number|no)|set code|what set|which sets?|different (?:copies|sets|arts?)|original art)\b|\b[A-Za-z0-9]{2,6}\s+#\d+/i;

type Ref = { name: string; oracleId?: string | null };
type Copy = {
  id?: string;
  set?: string;
  number?: string;
  setName?: string;
  quantity: number;
  finish: string;
  price?: number | null;
};
type Print = {
  oracle_id: string;
  set: string;
  collector_number: string;
  name: string;
  id: string;
  finishes?: string[];
  prices?: Record<string, string | null>;
  border_color?: string;
  frame_effects?: string[];
  full_art?: boolean;
};
const key = (name: string) => normalizeOracleName(name.split(" // ")[0]);
const code = (s?: string) => s?.trim().toUpperCase();
const stamp = (p: Copy) => (p.set && p.number ? code(p.set) + " #" + p.number.trim() : undefined);
const dollars = (n: number) => "$" + n.toFixed(2);
const plural = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
function summarize(label: string, copies: Copy[], chosen?: string) {
  if (!copies.length)
    return label === "Store"
      ? "Store · No available copies confirmed."
      : "Binder · No confirmed owned copies at this store.";
  const known = new Set<string>(),
    sets = new Set<string>();
  const rows = new Map<string, number>();
  let n = 0,
    unknown = 0;
  for (const p of copies) {
    n += p.quantity;
    const edition = stamp(p);
    if (edition || p.id) known.add(edition ?? p.id!);
    else unknown += p.quantity;
    if (p.set || p.setName) sets.add(code(p.set ?? p.setName)!);
    const title = [
      edition ??
        ([p.setName ?? p.set, p.number ? "#" + p.number : ""].filter(Boolean).join(" ") ||
          "printing unknown"),
      p.finish,
      p.id && p.id === chosen ? "matches selected printing" : "",
      p.price && p.price > 0 ? dollars(p.price) + " each" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    rows.set(title, (rows.get(title) ?? 0) + p.quantity);
  }
  const summary =
    n +
    (n === 1 ? " copy" : " copies") +
    ", " +
    plural(known.size, "identified printing") +
    " in " +
    plural(sets.size, "known set");
  return (
    label +
    " · " +
    summary +
    (unknown ? ". " + unknown + " without a verified printing ID or set and collector number" : "") +
    ". " +
    [...rows]
      .slice(0, 6)
      .map(([name, k]) => name + " ×" + k)
      .join(". ") +
    (rows.size > 6 ? " and " + (rows.size - 6) + " more listings." : ".")
  );
}

async function binder(deck: EditableDeckV1) {
  const { dataStore } = await import("../storage/data-store");
  const rows = await dataStore.getCollectionCards(deck.storeId, deck.customerId);
  return (c: Ref) =>
    rows
      .filter(
        (r) =>
          r.storeId === deck.storeId &&
          r.customerId === deck.customerId &&
          r.status === "owned" &&
          !r.needsReview &&
          (r.oracleId && c.oracleId ? r.oracleId === c.oracleId : key(r.displayName) === key(c.name)),
      )
      .map((r): Copy => ({
        id: r.scryfallId,
        setName: r.setName,
        number: r.cardNumber,
        quantity: collectionCardQuantity(r),
        finish: r.detailsChosen && r.finish ? r.finish : "finish unconfirmed",
      }));
}
async function shelf(deck: EditableDeckV1, cards: Ref[]) {
  const { matchProfessorDeckCardsInStoreInventory } =
    await import("../deck-synthesis/professor-brew-inventory-match-v4-3-v1");
  const { inventoryByName } = await matchProfessorDeckCardsInStoreInventory({
    storeSlug: deck.storeSlug,
    cardNames: cards.map((c) => c.name),
  });
  const { getCachedStoreInventory } = await import("../deck-builder/store-inventory-cache");
  const items = await getCachedStoreInventory(deck.storeId).catch(() => []);
  const local = new Map(items.filter((i) => i.storeId === deck.storeId).map((i) => [i.id, i]));
  return (c: Ref) => {
    const entry = inventoryByName[c.name];
    if (!entry) return [];
    const result: Copy[] = [];
    for (const copy of entry.shelfCopies ?? [entry]) {
      if (!copy.inventoryItemId || !(copy.quantity > 0)) continue;
      const row = local.get(copy.inventoryItemId);
      if (!row || (row.catalogOracleId && c.oracleId && row.catalogOracleId !== c.oracleId)) continue;
      const finish = inferInventoryFinish(row);
      const explicitNonfoil = /\bnon[ -]?foil\b/i.test(
        [row.productName, row.title, row.displayName, row.tcgplayerCondition].join(" "),
      );
      if (
        row.catalogLinkOutcome &&
        !["confirmed_oracle_only", "confirmed_printing"].includes(row.catalogLinkOutcome)
      )
        continue;
      const uncertain =
        row.catalogLinkOutcome === "confirmed_oracle_only" || row.catalogMatchMethod === "name_fuzzy";
      result.push({
        id: uncertain ? undefined : copy.scryfallId,
        set: uncertain ? undefined : copy.setCode,
        setName: copy.setName,
        number: copy.collectorNumber,
        quantity: copy.quantity,
        price: copy.listPrice,
        finish:
          finish === "nonfoil" && !explicitNonfoil
            ? "finish unconfirmed"
            : "listed " + finish.replaceAll("_", " "),
      });
    }
    return result;
  };
}

export async function deckPrintingAnswer(deck: EditableDeckV1, cards: Ref[], q: string) {
  try {
    const [inventory, owned] = await Promise.all([
      shelf(deck, cards),
      personalPrints.test(q) ? binder(deck) : undefined,
    ]);
    const multiple = /\b(?:multiple|several|more than one|different|two|2)\b/i.test(q);
    return editionList(
      cards.map((c) => ({ name: c.name, stock: inventory(c), owned: owned?.(c) })),
      multiple,
    );
  } catch {
    return "I couldn’t verify the store’s printings or your requested binder comparison right now.";
  }
}

function describePrint(p: Print) {
  const finishes = (p.finishes ?? [])
    .filter((f) => ["nonfoil", "foil", "etched"].includes(f))
    .map((f) => {
      const amount = Number(p.prices?.[f === "nonfoil" ? "usd" : "usd_" + f]);
      return f + (Number.isFinite(amount) && amount > 0 ? " " + dollars(amount) : " (no USD price)");
    });
  const variant = [
    p.border_color === "borderless" ? "borderless" : "",
    p.full_art ? "full art" : "",
    ...(p.frame_effects ?? []).filter((x) => ["showcase", "extendedart"].includes(x)),
  ].filter(Boolean);
  return [code(p.set) + " #" + p.collector_number, ...variant, finishes.join(", ") || "finish unknown"].join(
    " · ",
  );
}

export async function printingAnswer(deck: EditableDeckV1, card: Ref, q: string) {
  const library = deck.cards.find(
    (x) =>
      x.board === "mainboard" &&
      (x.oracleId && card.oracleId ? x.oracleId === card.oracleId : key(x.name) === key(card.name)),
  );
  const selected = library?.printing;
  const store = storePrints.test(q);
  const own = personalPrints.test(q);
  const showDeck = /\b(?:deck|list|selected|chosen|playing|running|using|mainboard|my copy)\b/i.test(q);
  const money = /\b(?:price|worth|cost|expensive|cheapest|value|how much)\b/i.test(q);
  const global =
    (!store && !own && !showDeck) ||
    /\b(?:exist|scryfall|published|released|ever printed|worldwide)\b/i.test(q);
  const lines: string[] = [card.name];
  const sources: { url: string; label: string }[] = [];
  const chosen = selected?.scryfallId;
  if (showDeck) {
    const inCommandZone = [deck.commander, deck.partner].some((c) => c && key(c.name) === key(card.name));
    lines.push(
      selected
        ? "Deck · " +
            code(selected.setCode) +
            " #" +
            selected.collectorNumber +
            " (" +
            selected.language.toUpperCase() +
            "), ×" +
            (library?.copies ?? 1) +
            ". Finish isn’t saved."
        : library || inCommandZone
          ? "Deck · No printing selected. Default artwork doesn’t identify a physical copy."
          : "Deck · Not in this mainboard or command zone.",
    );
  }
  const [owned, stock] = await Promise.all([
    own
      ? binder(deck)
          .then((read) => read(card))
          .catch(() => null)
      : undefined,
    store
      ? shelf(deck, [card])
          .then((read) => read(card))
          .catch(() => null)
      : undefined,
  ]);
  const exact = q.match(/\b([a-z0-9]{2,6})\s+#(\d+[a-z]?)\b/i);
  const search = '!"' + card.name.replace(/["\\]/g, "") + '" game:paper';
  const url = "https://scryfall.com/search?unique=prints&q=" + encodeURIComponent(search);
  const prints: Print[] = [];
  const signal = AbortSignal.timeout(5000);
  if (global || exact || (money && showDeck && selected)) {
    sources.push({ label: "Scryfall · " + card.name + " printings", url });
    try {
      const id =
        money && showDeck && selected && !exact && /^[a-f0-9-]{36}$/i.test(selected.scryfallId)
          ? selected.scryfallId
          : null;
      const path = exact
        ? "cards/" + exact[1].toLowerCase() + "/" + exact[2]
        : id
          ? "cards/" + id
          : "cards/search?unique=prints&order=released&dir=desc&q=" + encodeURIComponent(search);
      const res = await scryfallFetch("https://api.scryfall.com/" + path, {
        attempts: 1,
        signal,
        background: true,
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      const found: Print[] = exact || id ? [data] : data.data;
      for (const p of found) {
        if (
          !p.name ||
          !p.set ||
          !p.collector_number ||
          key(p.name) !== key(card.name) ||
          p.oracle_id !== card.oracleId
        )
          continue;
        if (id && id !== p.id) continue;
        if (exact && (code(exact[1]) !== code(p.set) || code(exact[2]) !== code(p.collector_number)))
          continue;
        prints.push(p);
      }
      if (!prints.length) throw Error();
      const total =
        Number.isSafeInteger(data.total_cards) &&
        data.total_cards >= prints.length &&
        found.length === prints.length
          ? data.total_cards
          : null;
      const prefix = total ? plural(total, "paper printing") : "Verified printing details";
      lines.push(
        "Scryfall · " +
          prefix +
          ". " +
          prints.slice(0, 4).map(describePrint).join(". ") +
          (prints.length > 4 || data.has_more ? ". Showing a sample." : ".") +
          " USD references vary by condition and aren’t store offers.",
      );
    } catch {
      lines.push("Scryfall · Couldn’t verify that printing or its price right now.");
    }
  }
  const lookup = new Map<string, { set: string; number: string }>();
  for (const p of prints) if (p.id) lookup.set(p.id, { set: p.set, number: p.collector_number });
  if (chosen && selected) lookup.set(chosen, { set: selected.setCode, number: selected.collectorNumber });
  for (const s of stock ?? [])
    if (s.id && s.set && s.number) lookup.set(s.id, { set: s.set, number: s.number });
  for (const copies of [owned, stock]) {
    for (const p of copies ?? []) {
      const verified = p.id ? lookup.get(p.id) : undefined;
      if (verified) Object.assign(p, verified);
    }
  }
  if (owned !== undefined)
    lines.push(owned ? summarize("Binder", owned, chosen) : "Binder · Couldn’t verify your collection.");
  if (stock !== undefined)
    lines.push(stock ? summarize("Store", stock, chosen) : "Store · Couldn’t check availability.");
  if (owned && stock) {
    const binderIds = new Set(owned.flatMap((x) => x.id ?? []));
    const extras = new Set(
      stock
        .filter((x) => x.id && !binderIds.has(x.id))
        .map(stamp)
        .filter(Boolean),
    );
    if (owned.every((x) => x.id) && stock.every((x) => x.id && stamp(x)) && stock.length)
      lines.push(
        "Store printings without a matching binder ID: " +
          ([...extras].join(", ") || "none") +
          ". Finishes are separate.",
      );
    else lines.push("Missing printing IDs or availability prevent an exact comparison.");
  }
  return { reply: lines.join("\n"), sources };
}
