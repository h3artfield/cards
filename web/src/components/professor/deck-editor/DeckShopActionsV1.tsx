"use client";

import { useState } from "react";
import { flyDeckCardsToCart, useDeckSpotlightApi } from "./deck-spotlight-v1";

export type NeededDeckCardV1 = {
  name: string;
  copies: number;
  setCode?: string;
  collectorNumber?: string;
  language?: string;
  setName?: string;
};

export type DeckShoppingOfferV1 = {
  buyHereCount: number;
  needed: NeededDeckCardV1[];
  addAll: () => void;
};

/**
 * Shopping for the deck, stacked under Clone / Swap / Delete.
 * Add every copy the shop can sell, or put the deck's cards into the binder.
 */
export function DeckShopActionsV1({
  buyHereCount,
  onAddAll,
  onAddAllToBinder,
}: {
  slug: string;
  commanderName?: string;
  buyHereCount: number;
  needed?: NeededDeckCardV1[];
  onAddAll: () => void;
  onAddAllToBinder?: () => Promise<string | void> | void;
}) {
  const spotlight = useDeckSpotlightApi();
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [flying, setFlying] = useState(false);

  return (
    <div className="deck-actions mt-2">
      <button
        type="button"
        className="professor-mtg-btn deck-actions__btn"
        disabled={buyHereCount === 0 || flying}
        onMouseEnter={() => spotlight?.setSpotlight("buy_here")}
        onMouseLeave={() => spotlight?.setSpotlight(null)}
        onClick={() => {
          setFlying(true);
          spotlight?.setSpotlight(null);
          void flyDeckCardsToCart().then(() => {
            onAddAll();
            setFlying(false);
          });
        }}
      >
        Add all to cart
      </button>
      {onAddAllToBinder ? (
        <button
          type="button"
          className="professor-mtg-btn deck-actions__btn"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setNote(null);
            void Promise.resolve(onAddAllToBinder())
              .then((message) => {
                if (message) setNote(message);
              })
              .catch((err) => {
                setNote(err instanceof Error ? err.message : "Could not add those cards.");
              })
              .finally(() => setBusy(false));
          }}
        >
          Add all to binder
        </button>
      ) : null}
      {note ? <p className="professor-mtg-muted text-[10px] leading-snug">{note}</p> : null}
    </div>
  );
}
