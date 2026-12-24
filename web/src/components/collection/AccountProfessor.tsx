"use client";
import { ProfessorEvents } from "@/components/professor/ProfessorEvents";
import { ShelfCartReview } from "@/components/professor/ShelfCartReview";
import { ResultActions, useResultMemory } from "@/components/professor/ResultActions";
import { estimateDisplay, type ResultMemory } from "@/lib/professor-deck-editor/result-memory";
import { ArtworkResults } from "@/components/professor/ArtworkResults";
import { useState, useRef, useEffect } from "react";
import type { CollectionCard } from "@/lib/types";
import { answerBinder } from "@/lib/collection/binder-professor";
import { useCart } from "@/hooks/useCart";
import { useCustomer } from "@/context/CustomerContext";
import { normalizeCardName, playableCopy } from "@/lib/collection/owned-index";
import { MAX_CHECKOUT_LINES } from "@/lib/store-inventory/validate-cart";
import { addCartLine, cartNeedsPickup, cartSubtotal } from "@/lib/store-inventory/cart";
import { planCart } from "@/lib/professor-deck-editor/deck-bridge";
import {
  planAccountCards,
  quoteAccountCards,
  binderResultSet,
  binderShortfalls,
  planBinderRemoval,
  binderRemovalReady,
  binderRemovalWrites,
  type BinderRemoval,
  type AccountPlan,
  recentPurchases,
  binderSearch,
  creditMessage,
  pickupInstructions,
} from "@/lib/professor-deck-editor/customer-tools";
import { singleAccountSearch, type Tool } from "@/lib/professor-deck-editor/assistant-tools";
import type { InterpretedPatch } from "@/lib/store-inventory/interpret-inventory-query";
import { ShopPrinting } from "@/components/store-inventory/ShopPrinting";
import { CartPanel } from "@/components/store-inventory/CartPanel";
type Props = {
  shopResults?: ResultMemory;
  slug: string;
  cards?: CollectionCard[];
  selected?: Set<string>;
  prices?: Record<string, number> | null;
  onCards?: (cards: CollectionCard[]) => void;
  onFilter?: (ids: string[] | null) => void;
  onSearch?: (p: InterpretedPatch, q: string) => void;
  onLocal?: (q: string) => void;
};
type Chat = { role: "user" | "assistant"; content: string };
type Basket = ReturnType<typeof planCart>;
export function AccountProfessor(props: Props) {
  const { customer } = useCustomer();
  const owner = JSON.stringify([props.slug, customer?.id ?? null]);
  const lastOwner = useRef(owner);
  const { onFilter, onLocal } = props;
  useEffect(() => {
    if (owner === lastOwner.current) return;
    lastOwner.current = owner;
    onFilter?.(null);
    onLocal?.("");
  }, [owner, onFilter, onLocal]);
  return <AccountMemory key={owner} {...props} />;
}

function AccountMemory(props: Props) {
  const memory = useResultMemory(props.slug);
  const previous = useRef(memory.resetKey);
  const { onFilter, onLocal } = props;
  const [conflict, setConflict] = useState(false);
  useEffect(() => {
    if (previous.current === memory.resetKey) return;
    previous.current = memory.resetKey;
    onFilter?.(null);
    onLocal?.("");
  }, [memory.resetKey, onFilter, onLocal]);
  return (
    <>
      {conflict && <p role="alert">Your account changed. Check your conversation before asking again.</p>}
      <AccountSession
        key={JSON.stringify([props.slug, memory.scope, memory.resetKey])}
        {...props}
        resultsMemory={memory}
        onConflict={() => {
          setConflict(true);
          memory.invalidate();
        }}
        onStart={() => setConflict(false)}
      />
    </>
  );
}

function AccountSession({
  resultsMemory,
  onConflict,
  onStart,
  slug,
  shopResults,
  cards,
  onFilter,
  onSearch,
  onCards,
  onLocal,
  selected,
  prices,
}: Props & {
  resultsMemory: ReturnType<typeof useResultMemory>;
  onConflict: () => void;
  onStart: () => void;
}) {
  const [question, type] = useState("");
  const [reply, show] = useState("");
  const [events, showEvents] = useState<Tool>();
  const [shelfCart, showShelfCart] = useState<Tool>();
  const [busy, wait] = useState(false);
  const [basket, quote] = useState<{ plan: Basket; stamp: string; request: AccountPlan }>();
  const [trackShop, track] = useState(false);
  const controller = useRef<AbortController | undefined>(undefined);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
    };
  }, []);
  const rememberedShop = useRef<string | undefined>(undefined);
  const capture = resultsMemory.capture;
  useEffect(() => {
    if (!trackShop || !resultsMemory.ready) return;
    // Save the actual rendered order immediately, before a reload or route change.
    // Preserve a prior proposal if the shop re-renders the same listings.
    const stamp = JSON.stringify(
      shopResults?.rows.map((c) => [c.inventoryItemId, c.id, c.name, c.condition, c.finish, c.price]) ?? [],
    );
    if (stamp === rememberedShop.current) return;
    rememberedShop.current = stamp;
    capture(shopResults);
  }, [trackShop, shopResults, resultsMemory.ready, capture]);
  const [artSearch, refreshArt] = useState(0);
  const [artwork, displayArt] = useState<Tool>();
  const [purchase, open] = useState(false);
  const [addition, review] = useState<{ request: AccountPlan; items: AccountPlan["items"] }>();
  const [removal, reviewRemoval] = useState<BinderRemoval>();
  const [build, offer] = useState<Tool>();
  const form = useRef(false);
  const cart = useCart(slug);
  const base = "/api/store/" + encodeURIComponent(slug);
  function signal() {
    if (!active.current) throw Error("This request is no longer active.");
    controller.current ??= new AbortController();
    return controller.current.signal;
  }
  async function post(path: string, body: unknown, method: "POST" | "PATCH" = "POST") {
    const res = await fetch(base + path, {
      method,
      signal: signal(),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (path === "/professor/coach" && res.status === 409 && active.current) {
      onConflict();
      throw Error("Your account changed. Please try again.");
    }
    const json = await res.json();
    if (!active.current) throw Error("This request is no longer active.");
    if (!res.ok) throw Error(json.error || "Couldn’t verify this request.");
    return json;
  }
  const selection =
    cards?.filter((c) => selected?.has(c.id) && playableCopy(c)).map((c) => c.displayName) ?? [];
  async function readOwned(): Promise<CollectionCard[]> {
    const res = await fetch(base + "/collection", {
      cache: "no-store",
      credentials: "same-origin",
      signal: signal(),
    });
    if (!res.ok) throw Error("I couldn’t verify your collection. Please sign in and try again.");
    const data = await res.json();
    if (!Array.isArray(data.cards)) throw Error("The binder is unavailable. Try again.");
    return data.cards;
  }
  async function readQuote(request: AccountPlan, owned: CollectionCard[]) {
    const stock = await post("/professor/brew/inventory-match", {
      cardNames: request.items.map((i) => i.name),
    });
    if (!stock?.inventoryByName) throw Error("I couldn’t verify current stock.");
    return quoteAccountCards(request, stock.inventoryByName, owned, cart.getLines());
  }
  async function ask() {
    if (!resultsMemory.ready || form.current || !question.trim()) return;
    onStart();
    const prompt = question.trim();
    form.current = true;
    wait(true);
    open(false);
    reviewRemoval(undefined);
    review(undefined);
    quote(undefined);
    showEvents(undefined);
    showShelfCart(undefined);
    offer(undefined);
    const recalled = resultsMemory.begin();
    show("");
    onLocal?.("");
    try {
      const messages: Chat[] = [...recalled.history.slice(-10), { role: "user", content: prompt }];
      const response = await post("/professor/coach", {
        assistant: true,
        surface: cards ? "binder" : "shop",
        deckId: "account",
        recentResults: recalled.context,
        memoryScope: recalled.scope,
        savedResults: recalled.saved,
        suggestedChanges: recalled.changes,
        earlier: recalled.earlier,
        shoppingDraft: recalled.shoppingDraft,
        memoryNotes: recalled.notes,
        sharedHistoryCount: messages.length - 1,
        messages,
      });
      const direct = response.mode === "local" && Array.isArray(response.tools) && response.tools.length===1 &&
        response.tools[0]?.type==="artwork" && !!response.tools[0].catalogSearch;
      const steps = estimateDisplay((response.mode === "model"||direct) && Array.isArray(response.tools) ? singleAccountSearch(response.tools) : [],prompt);
      if ((!direct && response.mode !== "model") || typeof response.reply !== "string" || !response.reply.trim()) {
        show(response.reply || "I couldn’t verify that answer. Please retry.");
        return;
      }
      recalled.accept(steps, response.remembered);
      showEvents(steps.find(t=>t.type==="events"));
      showShelfCart(steps.find(t=>t.type==="shelfCart"));
      resultsMemory.rememberTurn(prompt, response.reply);
      const nextArt = steps.find((t) => t.type === "artwork");
      if (nextArt) {
        track(false);
        refreshArt((i) => i + 1);
        displayArt(nextArt);
      } else if (steps.some((t) => !["credit", "purchases"].includes(t.type))) {
        displayArt(undefined);
      }
      const result = [steps[0]?.numbersOnly?"":response.reply];
      if (nextArt || steps.some((t) => t.type === "binderStats" || (t.type === "search" && !response.patch)))
        onFilter?.(null);
      const update = steps.filter((t) => t.type === "cart" || t.type === "hold");
      const inspect = steps.filter((t) => t.type === "inspect");
      const pending = steps.filter((t) => t.type === "binder");
      const pickup = update.some((t) => t.type === "hold");
      const needsOwned = (request: AccountPlan) => request.items.some((i) => i.missing);
      let cachedOwned = cards;
      const owned = async () => cachedOwned ?? (cachedOwned = await readOwned());
      const checked = async (run: () => Promise<void>) => {
        try {
          await run();
        } catch (e) {
          result.push(e instanceof Error ? e.message : "That step failed. Please retry.");
        }
      };
      for (const t of steps) {
        if (!active.current) return;
        if (t.type === "purchases") result.push(await recentPurchases(slug, t.cards));
        if (t.type === "credit") result.push(await creditMessage(slug));
        if (t.type === "binderStats") {
          const subject = t.name || prompt;
          if (onLocal) onLocal(subject);
          const duplicate = /\b(?:duplicates?|extras|spares)\b/i.test(subject);
          if (duplicate || (!onLocal && /\b(?:summary|total|commanders?)\b/i.test(subject))) {
            await checked(async () => {
              const rows = await owned();
              if (!active.current) return;
              const summary = answerBinder(subject, rows, [], prices ?? null, selected ?? new Set());
              if (!onLocal) result.push(summary.message);
              if (duplicate) {
                // Resolve against live rows so a sent or sold copy can never
                // alter result numbering or become a candidate for a trade.
                const byId = new Map(rows.map((c) => [c.id, c]));
                const found = summary.matches.flatMap((id) => byId.get(id) ?? []);
                track(false);
                onFilter?.(summary.matches);
                resultsMemory.capture(binderResultSet(found));
                if (found.length)
                  result.push(
                    found
                      .slice(0, 6)
                      .map((c, i) => "#" + (i + 1) + " " + c.displayName)
                      .join(" · "),
                  );
              }
            });
          } else if (!onLocal) result.push("Open your binder to compare your saved decks.");
        }
        if (t.type === "search" && response.patch) {
          const patch = response.patch as InterpretedPatch;
          if (cards) {
            if ((patch.listPriceMin != null || patch.listPriceMax != null) && !prices) {
              onFilter?.(null);
              result.push("Binder prices aren’t loaded yet. Please retry when prices appear.");
              continue;
            }
            const matches = binderSearch(cards, patch, prices);
            const showCredits = patch.artist || patch.sortByArtist || /\b(artists?|illustrat(?:ed|ors?)|drew|painted|art by)\b/i.test(prompt);
            onFilter?.(matches.map((c) => c.id));
            resultsMemory.capture(binderResultSet(matches));
            result.push(
              matches.length +
                " matching binder entries. " +
                matches
                  .slice(0, 6)
                  .map((c, i) => "#" + (i + 1) + " " + c.displayName + (showCredits
                    ? " · " + [c.setName, c.cardNumber && "#"+c.cardNumber, c.artist || "Artist unavailable"].filter(Boolean).join(" · ")
                    : ""))
                  .join(" · "),
            );
          } else {
            track(true);
            rememberedShop.current = undefined;
            onSearch?.(patch, t.name || prompt);
          }
        }
        if (t.type === "build" || t.type === "create") offer(t);
      }
      const cuts = steps.filter((t) => t.type === "removeBinder");
      if (cuts.length || pending.length)
        await checked(async () => {
          const removal = cuts.length ? planBinderRemoval(cuts, await owned(), selected) : undefined;
          const request = pending.length ? planAccountCards(pending, selection) : undefined;
          const items = request ? binderShortfalls(request, needsOwned(request) ? await owned() : []) : [];
          if (
            removal?.some((r) =>
              request?.items.some((i) => normalizeCardName(i.name) === normalizeCardName(r.name)),
            )
          )
            throw Error("The same card appears on both sides. Choose the exact printings before trading.");
          if (removal) reviewRemoval(removal);
          if (request) {
            if (items.length) review({ request, items });
            else result.push("Your binder already covers these cards. No additions needed.");
          }
          if (removal && items.length)
            result.push(
              "Trade preview. Each side needs its own confirmation. Neither change has been saved.",
            );
        });
      if (inspect.length)
        await checked(async () => {
          const request = planAccountCards(inspect, selection);
          const own = await owned();
          const { rows, unverified, unmatched, basket: estimate, overLimit: aboveCap } = await readQuote(request, own);
          if(unmatched.length)result.push("I couldn’t verify enough identical copies of "+unmatched.join(", ")+". I won’t mix printings.");
          if(request.items.length===1&&request.items[0].quantity>1&&!unmatched.length&&!estimate.unavailable){
            const limit=request.maxSubtotal;
            const difference=limit==null?0:Math.round((estimate.price-limit)*100);
            result.push(estimate.count+" to add · $"+estimate.price.toFixed(2)+" before tax"+
              (limit==null?"":" · "+(difference===0?"exactly on budget":"$"+(Math.abs(difference)/100).toFixed(2)+(aboveCap?" over budget":" left"))));
          }
          if (
            (rows.length > 1 || inspect.some(t=>t.missing)) &&
            !unverified.length &&
            !inspect.some((t) => t.from === "binder" || t.to === "binder" || t.maxSubtotal != null)
          ) {
            // A stock comparison prices the full request and the binder gap
            // separately. Neither amount depends on an unrelated cart.
            const available = rows.map((r) => ({
              ...r,
              offers: r.offers.map((o) => ({ ...o, quantity: 0 })),
            }));
            const full = planCart(available),
              gap = planCart(available, true);
            const needed = gap.count + gap.unavailable;
            result.push(
              "Shop stock · " +
                full.count +
                " of " +
                (full.count + full.unavailable) +
                " requested copies available · $" +
                full.price.toFixed(2) +
                (needed === 0
                  ? "\nYour binder already covers these cards. Missing copies cost $0.00."
                  : "\nMissing from your binder · " +
                    needed +
                    " · " +
                    gap.count +
                    " available for $" +
                    gap.price.toFixed(2)),
            );
          }
          for (const row of rows) {
            const step = inspect.find((t) => t.cards.includes(row.card.name));
            const amount = step?.quantity ?? 1;
            const projected =
              step?.from === "binder"
                ? row.owned - amount
                : step?.to === "binder"
                  ? row.owned + amount
                  : undefined;
            const projection =
              projected == null
                ? ""
                : projected < 0
                  ? " · short by " + -projected + " for that trade"
                  : " → " + projected + " after trade (" + (projected > row.owned ? "+" : "−") + amount + ")";
            const listingMax = step?.maxSubtotal;
            const ownedPrints = [
              ...new Set(
                row.held
                  .map((c) =>
                    [c.setName, c.cardNumber && "#" + c.cardNumber, c.detailsChosen && c.finish]
                      .filter(Boolean)
                      .join(" "),
                  )
                  .filter(Boolean),
              ),
            ];
            const versions = row.offers
              .filter((c) => listingMax == null || c.unitPrice <= listingMax)
              .map((o) =>
                [
                  o.setName || o.setCode,
                  o.collectorNumber && "#" + o.collectorNumber,
                  o.finish,
                  o.condition,
                  "$" + o.unitPrice.toFixed(2),
                  "× " + o.maxQuantity,
                ]
                  .filter(Boolean)
                  .join(" "),
              );
            result.push(
              row.card.name +
                " · " +
                row.owned +
                " owned" +
                (ownedPrints.length ? " (" + ownedPrints.join(", ") + ")" : "") +
                projection +
                "\n" +
                (listingMax == null
                  ? ""
                  : "Shop listings at $" +
                    listingMax.toFixed(2) +
                    " or less · " +
                    versions.length +
                    " matched\n") +
                (versions.join("\n") ||
                  (unverified.includes(row.card.name)
                    ? "Stock recorded. I couldn’t verify checkout availability."
                    : row.offers.length
                      ? "The lowest shop price is $" + row.offers[0].unitPrice.toFixed(2) + "."
                      : "No priced store copies available.")),
            );
          }
        });
      if (update.length)
        await checked(async () => {
          const request = planAccountCards(update, selection);
          if (pickup) result.push(pickupInstructions);
          const { basket, rows, overLimit, unverified, stalePrices, unmatched } = await readQuote(
            request,
            needsOwned(request) ? await owned() : [],
          );
          if(unmatched.length){
            result.push("I couldn’t verify enough identical copies of "+unmatched.join(", ")+". No mixed printings or partial order were prepared.");
            return;
          }
          const coveredByBinder = rows.flatMap((row, i) => {
            const item = request.items[i];
            const count = item.missing ? Math.min(row.owned, item.quantity) : 0;
            return count ? [row.card.name + " × " + count] : [];
          });
          if (coveredByBinder.length)
            result.push("Already owned and excluded · " + coveredByBinder.join(", "));
          const missing = rows
            .map((row, i) => {
              const want = request.items[i];
              const unavailable = planCart([row], want.missing).unavailable;
              return unavailable ? row.card.name + " × " + unavailable : "";
            })
            .filter(Boolean);
          result.push(
            basket.count +
              " to add · $" +
              basket.price.toFixed(2) +
              " · " +
              basket.covered +
              " already in cart · " +
              basket.unavailable +
              " unavailable" +
              (missing.length ? "\nUnavailable: " + missing.join(", ") : ""),
          );
          if(request.maxSubtotal!=null&&basket.count&&!basket.unavailable&&!stalePrices.length&&!unverified.length){
            const cents=Math.round(request.maxSubtotal*100)-Math.round(basket.price*100);
            result.push("Before tax · $"+basket.price.toFixed(2)+" of $"+request.maxSubtotal.toFixed(2)+
              (cents===0?" · exactly on budget":" · $"+(Math.abs(cents)/100).toFixed(2)+(cents<0?" over budget":" left")));
          }
          if (unverified.length)
            result.push("I couldn’t verify checkout availability for " + unverified.join(", ") + ".");
          if (stalePrices.length)
            result.push(
              "Prices changed for " +
                [...new Set(stalePrices)].join(", ") +
                ". Remove those lines from your cart and request a fresh quote.",
            );
          else if (overLimit)
            result.push("The requested cards exceed your subtotal limit. Choose fewer cards.");
          else if (
            new Set([...cart.getLines(), ...basket.items].map((i) => i.inventoryItemId)).size >
            MAX_CHECKOUT_LINES
          )
            result.push(
              "Checkout supports up to " + MAX_CHECKOUT_LINES + " listings. Reduce the cart first.",
            );
          else if (basket.count) quote({ request, plan: basket, stamp: JSON.stringify(cart.getLines()) });
          else if (basket.covered) open(true);
          else if (!basket.unavailable && needsOwned(request))
            result.push("Your binder covers the requested quantities.");
        });
      show(result.filter(Boolean).join("\n\n"));
      type("");
    } catch (e) {
      show(e instanceof Error ? e.message : "Please retry.");
    } finally {
      form.current = false;
      wait(false);
    }
  }
  async function confirmCart() {
    if (!basket || form.current) return;
    form.current = true;
    wait(true);
    try {
      const { request, plan, stamp } = basket;
      const {
        basket: fresh,
        overLimit,
        stalePrices,
      } = await readQuote(request, request.items.some((i) => i.missing) ? await readOwned() : []);
      if (
        stalePrices.length ||
        overLimit ||
        stamp !== JSON.stringify(cart.getLines()) ||
        JSON.stringify(plan) !== JSON.stringify(fresh)
      ) {
        quote(undefined);
        show("Your cart, stock, price or missing quantities changed. Ask again for a fresh quote.");
        return;
      }
      if(!await cart.addMany(fresh.items))throw Error("Cart not saved");
      quote(undefined);
      open(true);
      show(
        "Added " +
          fresh.count +
          " to your cart. Review it below. No order or reservation has been submitted.",
      );
    } catch {
      show("I couldn’t confirm these quantities. Check your cart before retrying.");
      quote(undefined);
    } finally {
      form.current = false;
      wait(false);
    }
  }
  async function remove() {
    if (!removal || form.current || !binderRemovalReady(removal)) return;
    form.current = true;
    wait(true);
    reviewRemoval(undefined);
    let count = 0;
    try {
      const writes = binderRemovalWrites(removal, await readOwned());
      for (const change of writes) {
        const data = await post("/collection/" + encodeURIComponent(change.id), change.body, "PATCH");
        const matched =
          change.body.quantity === 0
            ? data.removed === change.id
            : data.card?.id === change.id && data.card.quantity === change.body.quantity;
        if (!matched) throw Error("I couldn’t verify the saved quantity.");
        count += change.take;
      }
      show(
        "Removed " +
          count +
          (count === 1 ? " copy" : " copies") +
          " from your binder. Saved decks are unchanged.",
      );
    } catch (e) {
      show(
        (count ? "Confirmed " + count + " removed. " : "") +
          (e instanceof Error ? e.message : "Update failed.") +
          " Check your binder before retrying.",
      );
    } finally {
      if (active.current) {
        onCards?.([]);
        form.current = false;
        wait(false);
      }
    }
  }
  async function add() {
    if (form.current || !addition) return;
    form.current = true;
    wait(true);
    review(undefined);
    try {
      const { request, items } = addition;
      if (request.items.some((i) => i.missing)) {
        const actual = binderShortfalls(request, await readOwned());
        if (JSON.stringify(actual) !== JSON.stringify(items)) {
          show("Your collection changed. Ask again to refresh missing cards.");
          return;
        }
      }
      const data = await post("/collection/import", {
        game: "magic",
        text: items.map((i) => i.quantity + " " + i.name).join("\n"),
      });
      const added: CollectionCard[] = data.cards ?? [];
      onCards?.(added);
      const unresolved = added.filter((c) => c.needsReview);
      // Import returns a saved row's new *total*, including previous copies.
      // The receipt should only count increments in the confirmed request.
      const verified = items.reduce((n, item) => {
        const row = added.find(
          (c) => !c.needsReview && normalizeCardName(c.displayName) === normalizeCardName(item.name),
        );
        return n + (row ? Math.min(row.quantity ?? 1, item.quantity) : 0);
      }, 0);
      show(
        verified +
          (verified === 1
            ? " verified copy added to your binder."
            : " verified copies added to your binder.") +
          (unresolved.length
            ? " Review " + unresolved.map((c) => c.displayName).join(", ") + " to choose printings."
            : "") +
          (added.length < items.length
            ? " Some names were not returned. Check your collection before trying again."
            : ""),
      );
    } catch {
      show("Couldn’t confirm the update. Check the binder before retrying.");
    } finally {
      form.current = false;
      wait(false);
    }
  }
  async function createBlank() {
    if (!build?.cards.length || form.current) return;
    form.current = true;
    wait(true);
    try {
      const result = await post("/professor/deck-editor", {
        commanderName: build.cards[0],
        deckName: build.name,
      });
      if (!result.deck?.deckId) throw Error("Check your decks before retrying.");
      offer(undefined);
      window.location.assign(
        "/s/" + encodeURIComponent(slug) + "/decks/" + encodeURIComponent(result.deck.deckId) + "?workshop=1",
      );
    } catch (e) {
      show(e instanceof Error ? e.message : "I couldn’t verify deck creation. Check your saved decks.");
    } finally {
      form.current = false;
      wait(false);
    }
  }
  const preview = basket?.plan.items.reduce(addCartLine, cart.lines);
  return (
    <div style={{ paddingBlock: 8 }}>
      <form
        style={{ display: "flex", gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <input
          aria-label={cards ? "Ask about my binder" : "Ask the Professor"}
          value={question}
          onChange={(e) => type(e.target.value)}
          maxLength={1000}
          disabled={busy || !resultsMemory.ready}
          style={{
            flex: "1 1 0",
            minWidth: 0,
            border: "1px solid #8492a588",
            padding: "9px 12px",
            borderRadius: 9,
            color: "inherit",
            background: "transparent",
          }}
          placeholder={
            cards
              ? "Show all shards, compare cards, or ask about a rule"
              : "Ask about cards, strategy, pickup or store credit"
          }
        />
        <button
          type="submit"
          style={{
            borderRadius: 8,
            background: "#ff903a",
            color: "#1e1210",
            fontWeight: 700,
            padding: "6px 14px",
          }}
          disabled={busy || !resultsMemory.ready || !question.trim()}
        >
          Ask ↗
        </button>
      </form>
      <div role="status" style={{ whiteSpace: "pre-line", lineHeight: 1.55, marginBlock: 8 }}>
        {busy
          ? "Checking with the Professor…"
          : reply
              .split(/(\*\*[^*\n]+\*\*)/g)
              .map((text, i) => (i % 2 ? <strong key={i}>{text.slice(2, -2)}</strong> : text))}
      </div>
      {events&&<ProfessorEvents slug={slug} tool={events} order={resultsMemory.eventOrder} remember={resultsMemory.rememberEvents}/>}
      {shelfCart&&<ShelfCartReview slug={slug} onSharing={resultsMemory.changeSharing} separate={shelfCart.from==="separate"} limit={shelfCart.maxSubtotal}/>}
      {resultsMemory.panel}
      {artwork && (
        <div inert={busy}>
          <ArtworkResults
            key={artSearch}
            slug={slug}
            tool={artwork}
            binder={!!cards}
            onResults={resultsMemory.capture}
          />
        </div>
      )}
      {resultsMemory.action && <ResultActions action={resultsMemory.action} slug={slug} />}
      {!artwork && resultsMemory.reminder}
      {addition && removal && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            reviewRemoval(undefined);
            review(undefined);
            show("Trade preview canceled. Your binder is unchanged.");
          }}
        >
          Cancel both sides
        </button>
      )}
      {removal && (
        <section aria-label="Review binder removal">
          <p>
            <strong>Remove from binder</strong> · Your saved decks stay unchanged.
          </p>
          {removal.map((group, a) => (
            <fieldset key={group.name} style={{ marginBlock: 8 }}>
              <legend>
                {group.name} · remove {group.quantity}
              </legend>
              {group.rows.map((row, b) => (
                <label
                  key={row.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    marginBlock: 6,
                  }}
                >
                  <span>
                    {[row.setName, row.number && "#" + row.number, row.finish, row.condition]
                      .filter(Boolean)
                      .join(" · ") || "Printing " + (b + 1)}{" "}
                    · {row.available} owned
                  </span>
                  {group.rows.length === 1 ? (
                    <strong>−{row.take}</strong>
                  ) : (
                    <input
                      type="number"
                      aria-label={"Remove " + group.name + " printing " + (b + 1)}
                      disabled={busy}
                      min={0}
                      max={Math.min(row.available, group.quantity)}
                      step={1}
                      style={{ maxWidth: 76 }}
                      value={row.take}
                      onChange={(e) => {
                        const take = e.target.valueAsNumber;
                        reviewRemoval(
                          removal.map((g, i) =>
                            i !== a
                              ? g
                              : {
                                  ...g,
                                  rows: g.rows.map((r, j) =>
                                    j !== b ? r : { ...r, take: Number.isFinite(take) ? take : 0 },
                                  ),
                                },
                          ),
                        );
                      }}
                    />
                  )}
                </label>
              ))}
            </fieldset>
          ))}
          {!binderRemovalReady(removal) && <p>Choose how many of each printing to remove.</p>}
          <button type="button" disabled={busy || !binderRemovalReady(removal)} onClick={() => void remove()}>
            Confirm binder removal
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              reviewRemoval(undefined);
              show("Nothing removed.");
            }}
          >
            Cancel removal
          </button>
        </section>
      )}
      {addition && (
        <button type="button" disabled={busy} onClick={() => void add()}>
          Add to binder · {addition.items.map((i) => i.name + " × " + i.quantity).join(", ")}
        </button>
      )}
      {addition && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            review(undefined);
            show("Addition canceled.");
          }}
        >
          Cancel addition
        </button>
      )}
      {basket && (
        <div>
          <ul
            style={{
              marginBlock: 8,
              display: "grid",
              gap: 12,
              padding: 0,
              maxHeight: "min(55vh, 540px)",
              overflowY: "auto",
            }}
          >
            {basket.plan.items.map((c) => (
              <li
                key={c.inventoryItemId}
                style={{
                  display: "flex",
                  gap: 12,
                  padding: 5,
                  alignItems: "center",
                  borderBottom: "1px solid #8492a544",
                }}
              >
                <ShopPrinting slug={slug} line={c} />
                <div style={{ minWidth: 0, flex: 1, overflowWrap: "anywhere" }}>
                  <strong>
                    {c.quantity} × {c.name}
                  </strong>
                  <div style={{ fontSize: "0.92em" }}>
                    {[
                      c.setName || c.setCode,
                      c.collectorNumber && "#" + c.collectorNumber,
                      c.finish,
                      c.condition,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                  <span>
                    {c.quantity > 1 && "$" + c.unitPrice.toFixed(2) + " each · "}
                    {"$" + (c.unitPrice * c.quantity).toFixed(2)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {preview && (
            <p>
              {!!cart.count && (
                <>
                  Full cart subtotal · ${cartSubtotal(preview).toFixed(2)} including {cart.count} items
                  already in your cart.{" "}
                </>
              )}
              {cartNeedsPickup(preview) && "This cart requires store pickup."}
            </p>
          )}
          <button
            type="button"
            disabled={busy}
            style={{ border: "1px solid #ec923a", padding: 10, borderRadius: 8 }}
            onClick={() => void confirmCart()}
          >
            Add {basket.plan.count} to cart · ${basket.plan.price.toFixed(2)} and review
          </button>
        </div>
      )}
      {purchase && <CartPanel slug={slug} />}
      {build?.type === "create" && build.cards[0] ? (
        <button type="button" disabled={busy} onClick={() => void createBlank()}>
          Create {build.name || "blank deck"} with {build.cards[0]} ↗
        </button>
      ) : (
        build && (
          <a
            href={
              "/s/" +
              encodeURIComponent(slug) +
              (build.type === "create"
                ? "/decks/new"
                : "/inventory/professor?commander=" + encodeURIComponent(build.cards[0] ?? ""))
            }
          >
            Start a deck {build.cards[0] ? "with " + build.cards[0] : ""} ↗
          </a>
        )
      )}
    </div>
  );
}
