"use client";

import type { DeckOwnership } from "@/lib/collection/owned-index";
import { useEffect, useRef, useState } from "react";
import { useCart } from "@/hooks/useCart";
import { apiFetch } from "@/lib/api-client";
import { cardMatchesCollectionGame } from "@/lib/collection/collection-binder";
import { buildOwnedCardIndex, rosterOwnership } from "@/lib/collection/owned-index";
import type { CollectionCard } from "@/lib/types";
import type { CustomerDeckListEntryV1 } from "@/lib/professor-deck-editor/deck-list-v1";
import type { ProfessorBrewInventoryMatchResultV43 } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import { planMissingCart } from "@/lib/professor-deck-editor/deck-bridge";
import { DeckCartDrawerV1 } from "./deck-editor/DeckCartDrawerV1";

type Notice = { key: string; message: string; cart?: boolean };
export function useShelfCart(
  slug: string,
  decks: readonly CustomerDeckListEntryV1[],
  ownership: ReadonlyMap<string, DeckOwnership | null>,
) {
  const cart = useCart(slug);
  const [inventory, stock] = useState<ProfessorBrewInventoryMatchResultV43["inventoryByName"]>({});
  const [supply, update] = useState<{ slug: string; names: Set<string> }>();
  const [empty, markEmpty] = useState<string>();
  useEffect(() => {
    if (!decks.length) return;
    const wanted = new Set<string>();
    const oracleIds: Record<string, string> = Object.create(null);
    for (const deck of decks) {
      for (const c of ownership.get(deck.key)?.missing ?? []) wanted.add(c.name);
      for (const c of deck.roster ?? []) if (c.oracleId && wanted.has(c.name)) oracleIds[c.name] = c.oracleId;
    }
    if (!wanted.size) return;
    const ctl = new AbortController();
    const { signal } = ctl;
    async function refresh() {
      try {
        const result = await apiFetch<{ inStockNames: string[] }>(
          "/api/store/" + encodeURIComponent(slug) + "/professor/brew/inventory-match",
          {
            signal,
            method: "POST",
            body: JSON.stringify({ checkOnly: true, cardNames: [...wanted], oracleIds }),
          },
        );
        if (!signal.aborted) {
          update({ slug, names: new Set(result.inStockNames) });
          markEmpty(undefined);
        }
      } catch {
        if (!signal.aborted) update(undefined);
      }
    }
    const scheduled = window.setTimeout(refresh, 150);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(scheduled);
      ctl.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [decks, ownership, slug]);
  function available(key: string) {
    return (
      key !== empty &&
      supply?.slug === slug &&
      !!ownership.get(key)?.missing.some((row) => supply.names.has(row.name))
    );
  }
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState("");
  const [notice, show] = useState<Notice>();
  const [open, setOpen] = useState(false);
  useEffect(
    () => () => {
      pending.current?.abort();
    },
    [slug],
  );
  async function buy(deck: CustomerDeckListEntryV1) {
    if (pending.current || !deck.roster?.length) return;
    const control = new AbortController();
    pending.current = control;
    const { signal } = control;
    const key = deck.key;
    setBusy(key);
    show(undefined);
    const base = "/api/store/" + encodeURIComponent(slug);
    try {
      // The binder may have changed in another tab since this shelf loaded.
      const { cards } = await apiFetch<{ cards: CollectionCard[] }>(base + "/collection", {
        signal,
        cache: "no-store",
      });
      if (!Array.isArray(cards)) throw Error();
      const ownership = rosterOwnership(
        deck.roster,
        buildOwnedCardIndex(cards.filter((c) => cardMatchesCollectionGame(c, "magic"))),
      );
      if (!ownership) throw Error();
      if (!ownership.missing.length) {
        markEmpty(key);
        show({ key, message: "Your binder already covers this deck." });
        return;
      }
      const { inventoryByName } = await apiFetch<ProfessorBrewInventoryMatchResultV43>(
        base + "/professor/brew/inventory-match",
        {
          method: "POST",
          signal,
          body: JSON.stringify({ cardNames: ownership.missing.map((c) => c.name) }),
        },
      );
      if (signal.aborted) return;
      stock(inventoryByName);
      const basket = planMissingCart(ownership.missing, inventoryByName, cart.getLines());
      if (!basket.count && !basket.covered) {
        markEmpty(key);
        show({ key, message: "No missing copies are available at this shop right now." });
        return;
      }
      if(basket.count && !await cart.addMany(basket.items)){
        show({key,message:"Review your updated cart and try again."});
        return;
      }
      const message = [
        basket.count
          ? "Added " +
            basket.count +
            (basket.count === 1 ? " copy" : " copies") +
            " · $" +
            basket.price.toFixed(2)
          : "",
        basket.covered ? basket.covered + " already in cart" : "",
        basket.unavailable ? basket.unavailable + " unavailable" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      show({ key, message, cart: true });
      setOpen(true);
    } catch {
      if (!signal.aborted)
        show({ key, message: "Couldn’t verify your binder and shop stock. Try Buy again." });
    } finally {
      pending.current = null;
      if (!signal.aborted) setBusy("");
    }
  }
  return {
    buy,
    available,
    busy,
    notice,
    drawer: (
      <DeckCartDrawerV1
        open={open}
        slug={slug}
        onClose={() => setOpen(false)}
        inventory={inventory}
        summary={notice?.cart ? notice.message : undefined}
      />
    ),
  };
}
