import { compareArtists, searchCredit } from "../deck-builder/artist-credit";
import { isCollectionCommander } from "./collection-binder";
import type { CollectionCard } from "../types";
import type { CustomerDeckListEntryV1 } from "../professor-deck-editor/deck-list-v1";
import {
  rosterOwnership,
  buildOwnedCardIndex,
  collectionCardQuantity as qty,
  normalizeCardName as key,
} from "./owned-index";

// A reference is scoped to the current binder. Resolve IDs against live props so
// a sold card or deleted deck cannot reappear in a follow-up or selection.
export type BinderContext = { rowIds: string[] } | { deckKeys: string[]; focus: number };
type BinderAnswer = {
  message: string;
  matches: string[];
  links: { href: string; label: string; missing: string }[];
  context?: BinderContext;
  missing?: { name: string; copies: number }[];
};

function rankIn(question: string) {
  const ordinal = question.match(/\b(first|second|third|fourth|fifth|\d+(?:st|nd|rd|th))\b/)?.[1];
  if (ordinal) {
    const index = ["first", "second", "third", "fourth", "fifth"].indexOf(ordinal);
    return index >= 0 ? index : parseInt(ordinal, 10) - 1;
  }
  const number = question.match(/\b(?:deck|number|option|list) (\d+)\b/)?.[1];
  return number ? Number(number) - 1 : undefined;
}

export function answerBinder(
  prompt: string,
  cards: CollectionCard[],
  decks: CustomerDeckListEntryV1[],
  prices: Record<string, number> | null,
  selected: Set<string>,
  previous?: BinderContext,
): BinderAnswer {
  const q = key(prompt);
  const owned = cards.filter((c) => c.status === "owned" && !c.needsReview);
  const worth = (c: CollectionCard) => prices?.[c.id] ?? 0;
  const usd = (n: number) => "$" + n.toFixed(2);
  const count = (xs: CollectionCard[]) => xs.reduce((n, c) => n + qty(c), 0);
  const total = (xs: CollectionCard[]) => xs.reduce((n, c) => n + worth(c) * qty(c), 0);
  const row = (c: CollectionCard) =>
    c.displayName + " ×" + qty(c) + (worth(c) > 0 ? " · " + usd(worth(c)) + " each" : "");
  const named = owned.filter(
    (c) => key(c.displayName) && (" " + q + " ").includes(" " + key(c.displayName) + " "),
  );
  const deckScope = previous && "deckKeys" in previous ? previous : undefined;
  const priorRows = previous && "rowIds" in previous ? previous.rowIds : undefined;
  const refers = /\b(these|those|them|they|their|that|it|its|ones|this|of the above|of my results)\b/.test(q);
  const group = /\b(selected|selection|highlighted)\b/.test(q);
  const filtered =
    !group && priorRows && (refers || /^(?:and |what about |which are |how many are )/.test(q));
  const subset = filtered ? new Set(priorRows) : undefined;
  const source = group ? selected : subset;
  const scope = source ? owned.filter((c) => source.has(c.id)) : owned;
  const missing =
    /\b(missing|still need|don t have|short by|left to (?:buy|get|collect)|need to (?:buy|get|complete))\b/.test(
      q,
    );
  const rank = rankIn(q);
  const namedDecks = decks.filter((d) =>
    [d.deckName, d.commanderName].some((n) => key(n) && (" " + q + " ").includes(" " + key(n) + " ")),
  );
  const deckQuery = /\b(decks?|closest|nearest)\b/.test(q);
  const followDeck =
    deckScope &&
    (missing ||
      rank !== undefined ||
      /\b(?:next|that one|that deck|this deck|that list|this list)\b/.test(q));
  const clarify = (message: string): BinderAnswer => ({ message, links: [], matches: [], context: previous });
  if (missing && !deckQuery && !followDeck && !namedDecks.length)
    return clarify("Which saved deck? Ask for your closest deck or give me its name.");
  if (deckQuery || missing || (followDeck && !/\b(?:binder|collection)\b/.test(q))) {
    const index = buildOwnedCardIndex(owned);
    const cardsForDeck = source ? scope : named;
    const useCards = !namedDecks.length && !followDeck && (!!source || named.length > 0);
    const results = (namedDecks.length ? namedDecks : decks)
      .flatMap((d) => {
        if (
          useCards &&
          !d.roster?.some((r) =>
            cardsForDeck.some((c) =>
              c.oracleId && r.oracleId ? c.oracleId === r.oracleId : key(c.displayName) === key(r.name),
            ),
          )
        )
          return [];
        const r = rosterOwnership(d.roster, index);
        return r && (namedDecks.length || useCards || followDeck || r.total === 100) ? [{ d, r }] : [];
      })
      .sort((a, b) => b.r.percent - a.r.percent || a.r.total - a.r.owned - (b.r.total - b.r.owned));
    const keys = followDeck && !namedDecks.length ? deckScope.deckKeys : results.map(({ d }) => d.key);
    const focus = namedDecks.length
      ? 0
      : (rank ??
        (followDeck && /\bnext\b/.test(q)
          ? deckScope.focus + 1
          : followDeck && !/\bclosest\b/.test(q)
            ? deckScope.focus
            : 0));
    const focused = results.find(({ d }) => d.key === keys[focus]);
    if (!focused)
      return clarify(
        keys.length
          ? "I can’t find that position in the last list. Ask for the closest decks again or use a deck name."
          : "No matching list is available. Open a saved deck first to load its cards.",
      );
    if (missing && namedDecks.length > 1)
      return clarify("Several lists match. Give me the full deck name to check missing cards.");
    const single = missing || !!followDeck || rank !== undefined || namedDecks.length === 1;
    const { d, r } = focused;
    const left = r.total - r.owned;
    return {
      message: single
        ? d.deckName +
          (left ? " needs " + left + (left === 1 ? " more copy." : " more copies.") : " is fully owned.")
        : (useCards ? "Saved lists using those cards" : "Closest saved lists by owned copies") +
          ". Each list is compared separately. Ask what’s missing from the first or second deck.",
      matches: [],
      context: { deckKeys: keys, focus },
      missing: single ? r.missing : undefined,
      links: (single ? [focused] : results.slice(0, 4)).map(({ d, r }) => ({
        href: d.href,
        label: d.deckName + " · " + r.owned + " / " + r.total + " (" + r.percent + "%)",
        missing: r.missing
          .slice(0, 3)
          .map((c) => c.name + " ×" + c.copies)
          .join(", "),
      })),
    };
  }
  if (refers && !source && !named.length && !/\b(?:collection|binder|duplicates)\b/.test(q))
    return clarify("Which cards? Try showing duplicates or selecting binder rows first.");
  const sortByArtist = /\b(?:sort|group|order)(?: the| my| these| those| cards| binder| them)* by (?:artist|illustrator)\b/.test(q);
  const illustrator = sortByArtist ? undefined : prompt.match(/\b(?:art by|illustrated by|painted by|drawn by|artist:)\s*["“]?([^"”?!]{1,120})/i)?.[1].trim();
  const showCredits = !!illustrator || /\b(?:artists?|illustrators?|painted|drew|illustrated)\b/.test(q);
  const top = /\b(?:expensive|highest|priciest|most valuable|top)\b/.test(q);
  const duplicates = /\b(?:duplicates|extras|spares|duplicate|extra copies)\b/.test(q);
  const value = top || /\b(worth|value|price|prices|cost|pricing)\b/.test(q);
  const kind = q.match(
    /\b(creatures?|artifacts?|planeswalkers?|enchantments?|lands?|sorceries|instants?|commanders?|foils?)\b/,
  )?.[1];
  const identity = (c: CollectionCard) => c.oracleId || key(c.displayName);
  const totals = new Map<string, number>();
  for (const c of owned) totals.set(identity(c), (totals.get(identity(c)) ?? 0) + qty(c));
  let matches = (source ? scope : named.length ? named : owned).filter((c) => {
    if (illustrator && !searchCredit(c.artist, illustrator)) return false;
    if (duplicates && (totals.get(identity(c)) ?? 0) < 2) return false;
    if (!kind || (named.length && !source)) return true;
    if (kind.startsWith("foil")) return c.finish === "foil" || c.finish === "etched";
    if (kind.startsWith("commander")) return isCollectionCommander(c);
    return key(c.typeLine)
      .split(" ")
      .includes(kind.replace(/sorceries/, "sorcery").replace(/s$/, ""));
  });
  if (sortByArtist) matches.sort((a,b) => compareArtists(a.artist,b.artist) || a.displayName.localeCompare(b.displayName));
  if (top)
    matches = matches
      .filter((c) => worth(c) > 0)
      .sort((a, b) => worth(b) - worth(a))
      .slice(0, Number(q.match(/\btop (\d+)/)?.[1] ?? 5));
  if (
    !top &&
    !showCredits &&
    !source &&
    !kind &&
    !duplicates &&
    !named.length &&
    !/\b(binder|collection|cards|copies|total|summary)\b/.test(q)
  )
    return {
      message:
        "Try an owned card’s full name, a card type, duplicates, value or a saved deck. Open a deck to ask about strategy and rules.",
      matches: [],
      links: [],
    };
  const ids = matches.map((c) => c.id);
  const priced = matches.filter((c) => worth(c) > 0);
  return {
    message: [
      count(matches) + " copies across " + matches.length + " binder rows.",
      duplicates ? "All copies of repeated cards are shown, including the first." : "",
      value
        ? priced.length
          ? usd(total(priced)) + " estimated for " + count(priced) + " priced copies."
          : "No prices available for those cards yet."
        : "",
      matches.slice(0, 5).map(c=>row(c)+(showCredits?" · "+[c.setName,c.cardNumber&&"#"+c.cardNumber,c.artist||"Artist unavailable"].filter(Boolean).join(" · "):"")).join(" • "),
    ]
      .filter(Boolean)
      .join(" "),
    matches: ids,
    context: { rowIds: ids },
    links: [],
  };
}
