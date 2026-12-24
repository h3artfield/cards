import type { DeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import { normalizeOracleName } from "../deck-builder/golden-catalog/normalize-name";
import { isBasicLandNameV1, deckCommandersV1, deckLibrarySizeV1, mainboardLibraryCountV1, type EditableDeckV1 } from "./types-v1";
import type { Rules } from "./coach-goals";
import { buildOwnedCardIndex, ownedQuantityFor } from "../collection/owned-index";
import { scryfallFetch } from "../processing/scryfall-client";
import { resolveProfessorBrewCardTcgPriceMap } from "../deck-synthesis/professor-brew-scryfall-prices-v1";
import type { ScryCard } from "../war-table/scryfall";
import { asksPrinting, printingAnswer, deckPrintingAnswer } from "./coach-printings";
import { aggregatePrints, deckPrints, storePrints } from "./coach-editions";

type Source = { label: string; url: string };
type Card = { name: string; oracleId?: string | null; copies: number };
type Query = {
  messages: { role: string; content: string }[];
  activePlan?: Rules;
  limits?: CoachLimits;
  explainResult?: boolean;
  locked?: string[];
  proposals: { in: string; out: string }[];
};
type CoachAction = {
  type: "cart" | "clone" | "binder" | "removeBinder" | "select" | "swap";
  cards: string[];
  revision: number;
  proposalIndex?: number;
};
export type DirectAnswer = {
  reply: string;
  mode: "local";
  grounded: true;
  sources?: Source[];
  action?: CoachAction;
  proposalIndex?: number;
  interaction?: boolean;
};
const direct = (reply: string, extra: Partial<DirectAnswer> = {}): DirectAnswer => ({
  reply,
  mode: "local",
  grounded: true,
  ...extra,
});
const usd = (n: number) => "$" + n.toFixed(2);
const front = (s: string) => normalizeOracleName(s.split("//")[0]);

// This is request-local server evidence. Never deserialize it from the browser.
export type CoachLimits = { owned: boolean; cap: number | null; inBinder: Set<string>; preview: boolean };
export async function coachLimits(deck: EditableDeckV1, request: Query, limits: Pick<Rules, "owned" | "cap">) {
  const { owned, cap } = limits;
  if (!owned && cap === null) return;
  const inBinder = new Set<string>();
  if (request.proposals.length && (owned || !request.explainResult)) {
    const index = await binder(deck).catch(() => null);
    for (const p of request.proposals) {
      if (index && ownedQuantityFor({ name: p.in }, index) > 0) inBinder.add(front(p.in));
    }
  }
  return { owned, cap, inBinder, preview: !!request.activePlan && !owned };
}

export function previewLabel(request: Query, pair: { in: string; out: string }) {
  if (request.limits?.preview && !request.limits.inBinder.has(front(pair.in)))
    return "Preview only. " + pair.out + " → " + pair.in + ". I haven’t verified the price against your $" +
      ((request.limits.cap ?? 0) / 100).toFixed(2) + " limit. Refresh prices before buying.";
}

// Proposals are supplied by the browser. Numbered, named and model-selected
// previews all need the same check against the current saved revision.
export function swapProblem(deck: EditableDeckV1, request: Query, pair: { in: string; out: string }) {
  const cut = front(pair.out), add = front(pair.in);
  const leaders = deckCommandersV1(deck);
  const main = deck.cards.filter((c) => c.board === "mainboard");
  if (!add || !cut || add === cut) return "Choose two different cards for this swap.";
  if (leaders.some((c) => front(c.name) === cut))
    return "That card is in the command zone. Choose a main deck card to cut.";
  if (!isBasicLandNameV1(pair.in) && [...leaders, ...main].some((c) => front(c.name) === add))
    return pair.in + " is already in the deck. Choose a different addition.";
  if (request.activePlan?.reject.some((name) => front(name) === add))
    return "You previously ruled that card out. Choose a different option.";
  if (request.limits && !request.limits.inBinder.has(add) && !request.limits.preview)
    return request.limits.owned
      ? "I couldn’t verify that addition in your binder. I kept your binder-only limit."
      : "I couldn’t verify the price against your limit. Refresh the budget check in Experiments.";
  if (pair.out === "Open slot")
    return mainboardLibraryCountV1(deck) < deckLibrarySizeV1(deck) ? null : "The deck has no open slots.";
  const matches = main.filter((c) => front(c.name) === cut);
  if (matches.length !== 1 || matches[0].copies < 1 || (matches[0].copies > 1 && !isBasicLandNameV1(matches[0].name)))
    return "Choose one main deck card or a single copy from a basic land stack.";
  const card = matches[0];
  if (card.oracleId && [...leaders, ...main].some((c) => c !== card && c.oracleId === card.oracleId))
    return "That card has another copy in this list. Resolve the duplicate before swapping.";
  if (card.markerIds?.includes("build-around") || request.locked?.some((n) => front(n) === cut) ||
      request.activePlan?.locks.some((n) => front(n) === cut))
    return card.name + " is protected. Pick a different cut or release its pin.";
  return null;
}
const catalogCard = (cat: DeckResolutionCatalog | null, c: Card) =>
  (c.oracleId ? cat?.byOracleId.get(c.oracleId) : null) ??
  cat?.byNormalizedName.get(normalizeOracleName(c.name))?.[0];

// Match complete card names in user text. Only canonical catalog names may
// leave the server, never a message, customer identity or collection record.
function mentions(text: string, cat: DeckResolutionCatalog | null, deckCards: Card[]) {
  const matches: Card[] = [];
  // Quoting distinguishes a title like "Opt" or "Consider" from a command.
  const quoted = new Set(
    Array.from(text.matchAll(/["“]([^"”\n]{1,120})["”]/g), (m) => normalizeOracleName(m[1])),
  );
  const tokens =
    text
      .replace(/[’']/g, "")
      .match(/[\p{L}\p{N}]+/gu)
      ?.slice(0, 90) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    for (let len = Math.min(tokens.length - i, 14); len > 0; len--) {
      const part = tokens.slice(i, i + len).join(" ");
      if (
        len === 1 &&
        !quoted.has(normalizeOracleName(part)) &&
        /^(?:a|the|it|add|cut|remove|clone|purchase|buy|sell|select|draw|counter|copy|swap|order|cost|price|stock|land|rules|help|consider|value|change|answer|opt|control|search|trade|play|show|plan|command|turn|review|card|end|gift|target|choose|start|want|will|deck|binder|ramp|damage|red|white|green|blue|black|might|foil|balance|commanders?|judge|trigger|wait|move|power|attack|finish|now|compare|take|save|test|stop|return|need|open|ready|market|check|question|stats|list|give|both|missing|love|my|all|which|what|who|can|do|does|how|is|this|that|most|have|see)$/i.test(
          part,
        )
      )
        continue;
      const name = normalizeOracleName(part);
      if (!name) continue;
      const c = cat?.byNormalizedName.get(name);
      const found = deckCards.find(
        (x) =>
          front(x.name) === name ||
          (len === 1 && x.name.includes(",") && normalizeOracleName(x.name.split(",")[0]) === name),
      );
      const match =
        c?.length === 1 ? { name: c[0].canonicalName, oracleId: c[0].oracleId, copies: 1 } : found;
      if (!match) continue;
      if (!matches.some((x) => front(x.name) === front(match.name))) matches.push(match);
      i += len - 1;
      break;
    }
  }
  return matches;
}

async function oracle(c: Card, cat: DeckResolutionCatalog | null, rulings: boolean, signal: AbortSignal) {
  const row = catalogCard(cat, c);
  const options = { signal, attempts: 1, background: true };
  const search = "https://scryfall.com/search?q=" + encodeURIComponent('!"' + c.name + '"');
  const fallback = {
    price: undefined,
    source: { label: "Search Scryfall for " + c.name, url: search },
    text:
      c.name +
      " · Live Scryfall lookup unavailable." +
      (row
        ? " Saved catalog: " +
          row.typeLine +
          " " +
          (row.oracleText || row.cardFaces?.map((f) => f.oracleText).join(" // ") || "")
        : ""),
  };
  if (!row)
    return {
      price: undefined,
      text: "I couldn’t verify this card in the current catalog.",
      source: { label: "Scryfall", url: "https://scryfall.com/" },
    };
  try {
    const res = await scryfallFetch(
      "https://api.scryfall.com/cards/named?exact=" + encodeURIComponent(c.name),
      options,
    );
    if (!res.ok) return fallback;
    const card = (await res.json()) as ScryCard & {
      id: string;
      oracle_id: string;
      set: string;
      collector_number: string;
    };
    if (!card.name || front(card.name) !== front(c.name) || (c.oracleId && c.oracleId !== card.oracle_id))
      return fallback;
    const source = {
      label: "Scryfall · " + card.name,
      url:
        /^[a-z0-9]{2,8}$/i.test(card.set) && /^[a-z0-9-]+$/i.test(card.collector_number)
          ? "https://scryfall.com/card/" + card.set + "/" + card.collector_number
          : search,
    };
    const prices = [
      ["nonfoil", card.prices?.usd],
      ["foil", card.prices?.usd_foil],
      ["etched", card.prices?.usd_etched],
    ]
      .filter(([, amount]) => amount && Number.isFinite(Number(amount)) && Number(amount) > 0)
      .map(([finish, amount]) => finish + " " + usd(Number(amount)));
    const printed = [
      card.name,
      card.mana_cost,
      card.type_line,
      card.power != null ? card.power + "/" + card.toughness : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const lines = [
      printed,
      card.oracle_text || card.card_faces?.map((face) => face.oracle_text).join(" // "),
    ];
    if (rulings) {
      let summary = "Published rulings could not be checked.";
      try {
        if (/^[0-9a-f-]{36}$/i.test(card.id)) {
          const res = await scryfallFetch("https://api.scryfall.com/cards/" + card.id + "/rulings", options);
          if (res.ok) {
            const data = (await res.json()).data as { published_at: string; comment: string }[];
            if (Array.isArray(data))
              summary = data.length
                ? data
                    .slice(0, 3)
                    .map((r) => r.published_at + " · " + r.comment.slice(0, 450))
                    .join("\n")
                : "Scryfall lists no rulings for this card.";
          }
        }
      } catch {
        /* Keep verified text even if rulings time out. */
      }
      lines.push(summary);
    }
    return {
      text: lines.filter(Boolean).join("\n"),
      source,
      price: prices.length
        ? "Scryfall " +
          (card.set ?? "").toUpperCase() +
          " #" +
          card.collector_number +
          " · " +
          prices.join(", ") +
          " USD. Reference prices vary by printing and condition."
        : "Scryfall has no USD price for this printing.",
    };
  } catch {
    return fallback;
  }
}

async function binder(deck: EditableDeckV1) {
  const { dataStore } = await import("../storage/data-store");
  const cards = await dataStore.getCollectionCards(deck.storeId, deck.customerId);
  return buildOwnedCardIndex(
    cards.filter(
      (c) =>
        c.storeId === deck.storeId &&
        c.customerId === deck.customerId &&
        (c.category ?? "magic") === "magic" &&
        !c.needsReview,
    ),
  );
}
async function availability(deck: EditableDeckV1, cards: Card[]) {
  const { matchProfessorDeckCardsInStoreInventory } =
    await import("../deck-synthesis/professor-brew-inventory-match-v4-3-v1");
  const { inventoryByName } = await matchProfessorDeckCardsInStoreInventory({
    storeSlug: deck.storeSlug,
    cardNames: cards.map((x) => x.name),
  });
  const rows = cards.flatMap((c) => {
    const entry = inventoryByName[c.name];
    if (!entry) return [];
    const copies = entry.shelfCopies ?? [entry];
    const count = copies.reduce((n, x) => n + x.quantity, 0);
    const priced = copies.flatMap((x) => (x.listPrice != null && x.listPrice > 0 ? [x.listPrice] : []));
    return [c.name + " ×" + count + (priced.length ? " from " + usd(Math.min(...priced)) : "")];
  });
  return rows.length
    ? "Store shelf matches for " +
        rows.length +
        " of " +
        cards.length +
        " names. " +
        rows.slice(0, 6).join(", ") +
        ". Checkout checks availability again."
    : "I couldn’t confirm an available copy at this store.";
}

function command(q: string): CoachAction["type"] | undefined {
  if (
    /\b(?:don't|do not|avoid|never|not|without|instead|except|if|unless|or|why|what|should|could i|can i)\b/i.test(
      q,
    )
  )
    return;
  const action = q.replace(/^(?:(?:please|could you|can you|would you|i want to|go ahead and)\s+)+/i, "");
  if (/^(?:clone|duplicate|copy)\b.*\b(?:deck|list|it)\b/i.test(action)) return "clone";
  if (/^(?:remove|take|delete)\b.*\b(?:collection|binder)\b/i.test(action)) return "removeBinder";
  if (/^(?:save|put|add|send)\b.*\b(?:collection|binder)\b/i.test(action)) return "binder";
  if (/^(?:(?:place|put|add|send)\b.*\bcart\b|buy\b|purchase\b)/i.test(action)) return "cart";
  if (/^(?:select|highlight|mark)\b/i.test(action)) return "select";
  if (/^(?:apply|accept|make)\b.*\b(?:swap|proposal|suggestion)|^(?:swap|replace)\b/i.test(action))
    return "swap";
}

export async function lookupCoach(deck: EditableDeckV1, request: Query): Promise<DirectAnswer | null> {
  if (request.explainResult) return null;
  const q = request.messages.at(-1)!.content.trim().replaceAll("’", "'");
  if (/^what (?:was|is) my (?:budget|spending limit|limit)[?.!]*$/i.test(q)) {
    const cap = request.limits?.cap;
    return direct((cap == null ? "No spending limit is set." : "Your limit is " + usd(cap / 100) + " per swap.") +
      (request.limits?.owned ? " Only cards in your binder qualify." : ""));
  }
  const action = command(q);
  if (!action && /^(?:swap|replace)\b.*\b(?:not|except|unless|or)\b/i.test(q))
    return direct("Choose one exact swap before I prepare a preview.");
  const money =
    /\b(?:prices?|pricing|cheapest|expensive|worth|budget estimate|market value|value of|how much|costs? in (?:usd|dollars?)|cost to (?:build|buy|complete)|deck cost|what does .+ cost)\b/i.test(
      q,
    ) &&
    !/\b(?:damage|mana cost|how much mana|life|tax|discount|cost reduction|worth (?:adding|keeping|running|playing|cutting|swapping))\b/i.test(
      q,
    );
  const stock =
    /\b(?:in stock|stocked|available|availability|in store|at (?:the|this|my) (?:store|shop)|does (?:the|this|my) (?:shop|store) have)\b/i.test(
      q,
    );
  const owned =
    /\b(?:own|owned|binder|collection|already have|copies do i have|missing cards|missing from|still need to buy)\b/i.test(
      q,
    );
  const facts =
    /\b(?:rulings?|oracle|scryfall|look up|lookup|card text|rules (?:text|for|on)|tell me about|what (?:is|does)|how does|power and toughness|mana cost|legal in commander)\b/i.test(
      q,
    );
  const stats =
    /\b(?:stats|statistics|mana curve|average (?:mana value|cmc|mv)|how many|card counts?|breakdown)\b/i.test(
      q,
    );
  const interaction =
    !action &&
    !money &&
    !stock &&
    !owned &&
    /\b(?:interact(?:s|ion)? with|works? with|synergy with|combo with|triggers? (?:with|when)|stack with)\b/i.test(
      q,
    );
  const comboList =
    !action &&
    !money &&
    !stock &&
    !owned &&
    /\b(?:combos|infinite combos?|two.card combos?|complete combos?|combo lines?|infinite loops?)\b/i.test(
      q,
    ) &&
    /\b(?:deck|my|list|show|find|any|have|explain)\b/i.test(q);
  const printing = asksPrinting.test(q);
  if (!printing && !comboList && !action && !money && !stock && !owned && !facts && !stats && !interaction)
    return null;
  const main = deck.cards.filter((c) => c.board === "mainboard");
  const commanders = deckCommandersV1(deck).map((c) => ({ ...c, copies: 1 }));
  const all: Card[] = [...commanders, ...main];
  const cat = await import("../deck-synthesis/professor-brew-catalog-runtime-v1")
    .then((m) => m.getDeckResolutionCatalogRuntime())
    .catch(() => null);
  const catalogNames = all.map((c) => ({ ...c, name: catalogCard(cat, c)?.canonicalName ?? c.name }));
  let named = mentions(q, cat, catalogNames);
  if (
    printing &&
    !action &&
    deckPrints.test(q) &&
    storePrints.test(q) &&
    (aggregatePrints.test(q) || !named.length)
  ) {
    return direct(await deckPrintingAnswer(deck, catalogNames, q));
  }
  if (printing && !named.length && cat) {
    // A pluralized title like "Sol Rings" may still refer to a single card.
    const singular = q.replace(/\b([\p{L}]{3,})s\b/gu, "$1");
    named = mentions(singular, cat, catalogNames);
  }
  if (
    !named.length &&
    ((printing && !deckPrints.test(q)) || /\b(?:it|that card|its|that one|this card)\b/i.test(q))
  ) {
    const previous = request.messages
      .slice(0, -1)
      .reverse()
      .find((m) => m.role === "user");
    if (previous) {
      const refs = mentions(previous.content, cat, catalogNames);
      if (refs.length === 1) named = refs;
    }
  }
  if (!named.length && /\bmy commander\b/i.test(q)) named = catalogNames.slice(0, commanders.length);
  if (printing && (!action || ["binder", "removeBinder", "cart"].includes(action))) {
    if (action)
      return direct(
        "Choose the exact printing and finish in the card details first. No copies have been changed.",
      );
    if (
      !named.length &&
      /\b(?:my deck|my list|mainboard)\b/i.test(q) &&
      !/\b(?:binder|store|shop|stock|worth|price|cost)\b/i.test(q)
    ) {
      const selected = main.filter((c) => c.printing);
      const examples = selected
        .slice(0, 5)
        .map(
          (c) =>
            c.name +
            " · " +
            c.printing!.setCode.toUpperCase() +
            " #" +
            c.printing!.collectorNumber +
            " ×" +
            c.copies,
        );
      return direct(
        "You selected a printing for " +
          selected.length +
          " of " +
          main.length +
          " mainboard entries. " +
          (examples.length ? examples.join(", ") + ". " : "") +
          "The other entries use default artwork. Your deck doesn’t record finishes. Ask about a card by name to compare it with your binder or store.",
      );
    }
    if (named.length !== 1)
      return direct(
        "Which card should I check? Send one printed card name. You can specify a set code and collector number, like M21 #42.",
      );
    const card = catalogCard(cat, named[0]);
    if (!card)
      return direct("I couldn’t verify this card’s identity in the catalog. Please check its full name.");
    const details = await printingAnswer(deck, { name: card.canonicalName, oracleId: card.oracleId }, q);
    return direct(details.reply, { sources: details.sources });
  }
  if (action) {
    const cards = named.map((x) => x.name);
    const base = { type: action, cards, revision: deck.revision };
    if (action === "swap") {
      const n = q.match(/(?:#|swap |proposal |suggestion )(\d+)\b/i);
      const options = request.proposals
        .map((p, index) => ({ ...p, index }))
        .filter((p) =>
          n
            ? p.index === Number(n[1]) - 1
            : cards.length === 2 && front(p.out) === front(cards[0]) && front(p.in) === front(cards[1]),
        );
      if (options.length !== 1) {
        // An explicit but stale pair must not fall through to a different cut.
        if (n || cards.length === 2 || /\b(?:for|with)\b/i.test(q))
          return direct("I couldn’t match that swap to a single current proposal. Check the options again.");
        return null;
      }
      const { index, in: add, out: cut } = options[0];
      const problem = swapProblem(deck, request, options[0]);
      if (problem) return direct(problem);
      return direct(previewLabel(request, options[0]) ?? "Preview " + cut + " → " + add + ". Confirm the change in the editor.", {
        action: { ...base, cards: [cut, add], proposalIndex: index },
        proposalIndex: index,
      });
    }
    if (action === "clone")
      return direct("Review a separate copy of this deck. The original will stay intact.", {
        action: { ...base, cards: [] },
      });
    if (
      !cards.length &&
      !(action === "cart" && /\b(?:missing|deck|list|it)\b/i.test(q)) &&
      !(action === "binder" && /\b(?:deck|list)\b/i.test(q))
    )
      return direct("Which card do you mean? Give me its full printed name.");
    if (action === "select" && named.some((c) => !all.some((d) => front(c.name) === front(d.name))))
      return direct("Choose cards from this saved deck to select.");
    const verb = {
      cart: "cart additions",
      binder: "binder additions",
      removeBinder: "binder removals",
      select: "selection",
    }[action];
    return direct(
      "Review the " +
        verb +
        " for " +
        (cards.join(", ") || (action === "cart" ? "your missing cards" : "this deck")) +
        ". Nothing has changed yet.",
      { action: base },
    );
  }

  if (comboList) {
    try {
      const { comboSummaryForDeck } = await import("../commander-bracket-rubric/v1/combos-server");
      const cards = all.flatMap((card, i) => {
        const row = catalogCard(cat, card);
        const oracleId = row?.oracleId || card.oracleId;
        return oracleId
          ? [
              {
                name: row?.canonicalName ?? card.name,
                oracleId,
                isCommander: i < commanders.length,
                quantity: card.copies,
                typeLine: row?.typeLine ?? "",
                oracleText: row?.oracleText ?? "",
              },
            ]
          : [];
      });
      if (!cards.length) throw Error("No catalog");
      const result = await comboSummaryForDeck({ cards });
      const sets = (result.comboSets ?? [])
        .filter(
          (s) =>
            !s.requiresUnsatisfiedTemplate &&
            named.every((n) => s.cards.some((c) => front(c.name) === front(n.name))),
        )
        .sort((a, b) => Number(b.winsOnResolution) - Number(a.winsOnResolution) || a.cardCount - b.cardCount);
      const examples = sets
        .slice(0, 5)
        .map(
          (s) =>
            s.cards.map((c) => c.name).join(" + ") +
            " · " +
            (s.winsOnResolution ? "potential finish" : "engine"),
        );
      const matched = sets[0]?.cards[0]?.name;
      const matchCount =
        cards.length === all.length
          ? ""
          : " Partial coverage. " + (all.length - cards.length) + " names were unresolved.";
      return direct(
        (examples.length
          ? sets.length +
            " matching card sets in the local Commander Spellbook index. Check mana, game state and timing before relying on a finish.\n" +
            examples.join("\n")
          : "No complete match verified in the available combo index. The card map can still show synergistic sequences.") +
          matchCount,
        {
          sources: [{ label: "Commander Spellbook", url: "https://commanderspellbook.com/" }],
          interaction: !!matched && /\b(?:explain|teach|walk|how)\b/i.test(q),
        },
      );
    } catch {
      return direct(
        "The combo index is unavailable. Check the card map for connections or ask about two named cards.",
        { sources: [{ label: "Commander Spellbook", url: "https://commanderspellbook.com/" }] },
      );
    }
  }
  const whole = /\b(?:deck|list|library|mainboard|missing cards|my collection|my binder)\b/i.test(q);
  const target = named.length ? named : all;
  const lines: string[] = [],
    sources: Source[] = [];
  let pricing = target;
  if (owned || (/\bmissing\b/i.test(q) && (money || stock))) {
    try {
      const index = await binder(deck);
      if (named.length)
        lines.push(
          named
            .slice(0, 6)
            .map(
              (c) =>
                c.name +
                " · " +
                ownedQuantityFor(c, index) +
                " owned, " +
                (all.find((x) => front(x.name) === front(c.name))?.copies ?? 0) +
                " in this deck",
            )
            .join(". ") + ".",
        );
      else if (whole || /\bown\b/i.test(q)) {
        const missing = all
          .map((c) => ({ ...c, copies: Math.max(0, c.copies - ownedQuantityFor(c, index)) }))
          .filter((c) => c.copies);
        const total = all.reduce((n, c) => n + c.copies, 0),
          need = missing.reduce((n, c) => n + c.copies, 0);
        lines.push(
          "Your binder has " +
            index.count +
            " confirmed copies at this store. It covers " +
            (total - need) +
            " of " +
            total +
            " deck slots including commanders." +
            (need
              ? " Missing " +
                need +
                " copies, including " +
                missing
                  .slice(0, 6)
                  .map((c) => c.name + " ×" + c.copies)
                  .join(", ") +
                "."
              : ""),
        );
        if (/\b(?:missing|still need|complete)\b/i.test(q)) pricing = missing;
      } else return direct("Which card should I check in your binder?");
    } catch {
      return direct(
        "I can’t verify your binder at this store right now. No ownership or missing-card count is available.",
      );
    }
  }
  if (stock && pricing.length && (named.length || whole)) {
    try {
      lines.push(await availability(deck, pricing));
    } catch {
      lines.push("Store availability couldn’t be verified.");
    }
  }
  const signal = AbortSignal.timeout(5000);
  if ((facts || money || interaction) && named.length) {
    for (const card of named.slice(0, 2)) {
      const live = await oracle(card, cat, interaction || /\brulings?|rules text\b/i.test(q), signal);
      sources.push(live.source);
      lines.push(
        money && live.price && !/\b(?:oracle|rulings?|rules text)\b/i.test(q) ? card.name : live.text,
      );
      if (money && live.price) lines.push(live.price);
      if (/\blegal in commander\b/i.test(q)) {
        const row = catalogCard(cat, card);
        if (row) {
          const { isPlayableInCommanderFormat } =
            await import("../deck-builder/commander-format-legality-snapshot-v1");
          lines.push(
            isPlayableInCommanderFormat(row)
              ? "The local Commander snapshot allows it in the library. Check color identity separately."
              : "The local snapshot doesn’t confirm Commander legality.",
          );
        }
      }
    }
    if (named.length > 2) lines.push("I checked the first two cards. Ask about the next pair separately.");
  } else if (money && whole && pricing.length) {
    if (/\b(?:my binder|my collection)\b/i.test(q) && !/\bdeck\b/i.test(q))
      return direct(
        "For your collection’s printing-specific value, open the binder valuation. I can price this deck or a named card here.",
      );
    const verified = pricing.flatMap((c) => catalogCard(cat, c)?.canonicalName ?? []);
    const prices = await resolveProfessorBrewCardTcgPriceMap(verified, signal).catch(
      () => ({}) as Record<string, number>,
    );
    let sum = 0,
      covered = 0,
      total = 0;
    const ranked: [string, number][] = [];
    for (const c of pricing) {
      total += c.copies;
      const amount = prices[catalogCard(cat, c)?.canonicalName ?? ""];
      if (!Number.isFinite(amount) || amount <= 0) continue;
      sum += amount * c.copies;
      covered += c.copies;
      ranked.push([c.name, amount]);
    }
    if (!covered) lines.push("No verified USD prices are available right now.");
    else {
      const top = ranked
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([name, amount]) => name + " " + usd(amount))
        .join(", ");
      lines.push(
        "Scryfall " +
          (covered === total ? "estimate" : "partial subtotal") +
          " for " +
          (pricing === all ? "the deck including commanders" : "missing copies") +
          ": " +
          usd(sum) +
          " USD for " +
          covered +
          "/" +
          total +
          " copies. Highest unit prices: " +
          top +
          ". Printing and condition vary. Foil prices may fill gaps.",
      );
      sources.push({ label: "Scryfall", url: "https://scryfall.com/" });
    }
  }
  if (lines.length) return direct(lines.join("\n"), { sources, interaction });
  const howMany = q.match(
    /\bhow many ([a-z-]+)(?: cards?)?(?: do i (?:have|run)| am i running| (?:are )?in (?:my|this|the) (?:library|deck|list))?[?.!]*$/i,
  )?.[1];
  if (
    howMany &&
    cat &&
    !/^(?:cards?|copies|answers?|lands?|removals?|ramp|sources?|turns?)$/i.test(howMany)
  ) {
    const word = howMany.toLowerCase();
    const kind =
      (
        {
          elves: "elf",
          wolves: "wolf",
          allies: "ally",
          mice: "mouse",
          dwarves: "dwarf",
          sorceries: "sorcery",
        } as Record<string, string>
      )[word] ?? word.replace(/s$/, "");
    const has = (type: string) => type.split("//")[0].toLowerCase().split(/\s+/).includes(kind);
    if ([...cat.byOracleId.values()].some((c) => c.typeLine && has(c.typeLine))) {
      const matched = main.filter((c) => has(catalogCard(cat, c)?.typeLine ?? ""));
      const total = matched.reduce((n, c) => n + c.copies, 0);
      const extra = commanders.filter((c) => has(catalogCard(cat, c)?.typeLine ?? "")).length;
      return direct(
        "Printed " +
          kind +
          " count: " +
          total +
          " in the mainboard and " +
          extra +
          " in the command zone. Tokens and type-changing effects are excluded." +
          (matched.length
            ? " Examples: " +
              matched
                .slice(0, 4)
                .map((c) => c.name)
                .join(", ") +
              "."
            : ""),
      );
    }
  }
  if (
    stats &&
    /\b(?:stats|statistics|breakdown|average|creatures?|instants?|sorceries|enchantments?|artifacts?|planeswalkers?|mana curve)\b/i.test(
      q,
    )
  ) {
    let known = 0,
      total = 0;
    const byType = new Map<string, number>(),
      curve = [0, 0, 0, 0, 0, 0, 0];
    for (const card of main) {
      const row = catalogCard(cat, card);
      if (!row) continue;
      const type = row.typeLine.split(/—|\/\//)[0];
      for (const kind of type.match(
        /\b(?:Artifact|Battle|Creature|Enchantment|Instant|Land|Planeswalker|Sorcery)\b/g,
      ) ?? [])
        byType.set(kind, (byType.get(kind) ?? 0) + card.copies);
      if (!/\bLand\b/.test(type) && Number.isFinite(row.manaValue)) {
        total += row.manaValue * card.copies;
        known += card.copies;
        curve[Math.min(6, Math.max(0, Math.floor(row.manaValue)))] += card.copies;
      }
    }
    if (byType.size)
      return direct(
        "Mainboard only, counting copies. " +
          [...byType].map(([name, n]) => name + " " + n).join(", ") +
          ". Types may overlap." +
          (known
            ? " Average nonland mana value " +
              (total / known).toFixed(2) +
              " across " +
              known +
              " known spells. Curve (0, 1, 2, 3, 4, 5, 6+): " +
              curve.join(", ") +
              "."
            : ""),
      );
  }
  if (money || stock || /\b(?:rulings?|oracle|scryfall|look up)\b/i.test(q))
    return direct("I couldn’t verify the card name. Send the full printed name or ask about the whole deck.");
  return null;
}
