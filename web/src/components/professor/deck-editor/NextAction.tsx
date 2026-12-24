"use client";
import { useState } from "react";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import { normalizeCardName } from "@/lib/collection/owned-index";
import {useSaleDraft} from "@/hooks/useSaleDraft";
import type { DeckIntent } from "@/lib/professor-deck-editor/deck-intent";
export type Shop = { buyHere: number; needElsewhere: number; owned: number; cart: () => void };
export function NextAction({
  intent,
  shop,
  cards,
  slug,
  deckId,
  revision,
  target,
  question,
  ready,
  previewOnly,
  locked,
}: {
  intent: DeckIntent;
  shop?: Shop;
  cards: Piece[];
  slug: string;
  deckId: string;
  revision: number;
  target: number;
  question: string;
  ready: boolean;
  previewOnly?: boolean;
  locked?:string[];
}) {
  const sale=useSaleDraft(slug);
  const [status, tell] = useState(""),
    [busy, wait] = useState(false),
    [ids, select] = useState<string[] | null>(null);
  const base = "/api/store/" + encodeURIComponent(slug);
  const store = "/s/" + encodeURIComponent(slug);
  async function start() {
    if (busy) return;
    wait(true);
    tell("");
    try {
      if (intent === "sell") {
        const res = await fetch(base + "/collection", { cache: "no-store" });
        if (!res.ok) throw Error("Sign in to review your binder.");
        const binder = await res.json();
        const remaining = new Map(cards.map((c) => [normalizeCardName(c.name), c.quantity]));
        const chosen = new Set<string>();
        for (const c of binder.cards ?? []) {
          const name = normalizeCardName(c.displayName),
            left = remaining.get(name) ?? 0;
          if (c.status === "owned" && c.id && left > 0 && !chosen.has(c.id)) {
            chosen.add(c.id);
            remaining.set(name, left - 1);
          }
        }
        const old = sale.ids;
        select([...chosen]);
        tell(
          chosen.size +
            " owned copies match by name. " +
            old.length +
            " copies already in your sale draft. Review printings and condition before submitting.",
        );
      } else {
        const res = await fetch(base + "/professor/deck-review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deckId,
            revision,
            bracket: target,
            deckPreferences: question.slice(0, 1500),
            locked,
          }),
        });
        const body = await res.json();
        if (!res.ok) throw Error(body.error || "Review unavailable.");
        window.location.assign(store + "/decks/" + encodeURIComponent(deckId) + "?workshop=1&review=started");
      }
    } catch (e) {
      tell(e instanceof Error ? e.message : "Please retry.");
    } finally {
      wait(false);
    }
  }
  if (!["score", "improve", "buy", "sell"].includes(intent)) return null;
  if (previewOnly)
    return (
      <p>
        Practice deck ·{" "}
        {intent === "buy" ? "Shopping preview" : intent === "sell" ? "Binder review" : "Full review"} is
        available on a saved store deck. No account changes here.
      </p>
    );
  return (
    <div className="pw-row">
      {intent === "buy" ? (
        shop ? (
          <>
            <p>
              Library only · {shop.owned} owned · {shop.buyHere} in store · {shop.needElsewhere} still needed
              elsewhere. Check your commander separately.
            </p>
            <button
              disabled={busy || !shop.buyHere}
              onClick={() => {
                shop.cart();
                wait(true);
              }}
            >
              Add {shop.buyHere} copies and view cart
            </button>
          </>
        ) : (
          <p>Open this deck in the store to check stock.</p>
        )
      ) : intent === "sell" ? (
        <>
          <button disabled={busy} onClick={start}>
            Match owned copies
          </button>
          {ids?.length ? (
            <button
              onClick={async () => {
                try {
                  if(!sale.add(ids) || !await sale.settled()) throw Error();
                  window.location.assign(store + "/collection?sell=review");
                } catch {
                  tell("Could not save this sale draft. Check your connection and try again.");
                }
              }}
            >
              Add matches to sale draft and review
            </button>
          ) : (
            <a href={store + "/collection?sell=start"}>Choose cards in binder</a>
          )}
        </>
      ) : (
        <>
          <button disabled={busy || !ready} onClick={start}>
            {busy ? "Starting…" : "Run full Professor review · B" + target}
          </button>
          <small>
            {ready
              ? "Grade, win conditions and proposed swaps. Your deck stays unchanged until you apply edits."
              : "Full review requires a complete, legal single-commander deck."}
          </small>
        </>
      )}
      {status && <p role="status">{status}</p>}
    </div>
  );
}
