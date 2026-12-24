"use client";
import { ShopPrinting, printLabel } from "@/components/store-inventory/ShopPrinting";

import { useState, useEffect, useMemo, useRef, useImperativeHandle, type Ref } from "react";
import type { CollectionCard } from "@/lib/types";
import type { CardEnrichment } from "./useCardEnrichment";
import { firstBuy } from "@/lib/professor-deck-editor/first-buy";
import { useCart } from "@/hooks/useCart";
import { MAX_CHECKOUT_LINES } from "@/lib/store-inventory/validate-cart";
import { cartSubtotal } from "@/lib/store-inventory/cart";
import type { Tool } from "@/lib/professor-deck-editor/assistant-tools";
import { planAccountCards, quoteAccountCards } from "@/lib/professor-deck-editor/customer-tools";
import {
  deckBridge,
  planCart,
  scopeBridgeTargets,
  readDeckCommand,
  type BridgeAction,
  type BridgeRow,
} from "@/lib/professor-deck-editor/deck-bridge";
import { normalizeCardName, collectionCardQuantity } from "@/lib/collection/owned-index";
import type { DeckEditorState } from "./useDeckEditor";
import { livePieces } from "./visual-library";
import { deckCardKeyV1, deckCommandersV1 } from "@/lib/professor-deck-editor/types-v1";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
import { OwnedPrintings } from "../OwnedPrintings";
import "./deck-bridge.css";

export type HeaderPreview = { open: (kind: "cart" | "binder", missing?: boolean) => void };
export type StoreTools = Pick<CardEnrichment, "inventoryByName" | "faces"> & {
  openCart: () => void;
  preview?: Ref<HeaderPreview>;
  onStock?: (count: number) => void;
};
const amount = (n: number) => "$" + n.toFixed(2);
const total = (rows: BridgeRow[]) => rows.reduce((n, r) => n + r.card.quantity, 0);
const labels = {
  clone: "Clone deck",
  cart: "Purchase cards",
  binder: "Add to collection",
  removeBinder: "Remove from collection",
  select: "Select cards",
  cut: "Move to cut",
  bench: "Move to bench",
};
async function request(path: string, method = "GET", body?: unknown) {
  const res = await fetch(path, {
    method,
    cache: "no-store",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw Error(data?.error || "Couldn’t confirm the change. Refresh before retrying.");
  return data;
}
export async function quoteTrials(slug:string,cards:Piece[]){
 const data=await request("/api/store/"+encodeURIComponent(slug)+"/professor/brew/inventory-match","POST",{cardNames:cards.map(c=>c.name),oracleIds:Object.fromEntries(cards.map(c=>[c.name,c.oracleId]))})
 if(!data.inventoryByName)throw Error("No shop response")
 return data.inventoryByName as NonNullable<StoreTools["inventoryByName"]>
}
export function useDeckBridge(slug: string, editor: DeckEditorState, pieces: Piece[], tools?: StoreTools) {
  const deck = editor.payload!.deck;
  const base = "/api/store/" + encodeURIComponent(slug);
  const cart = useCart(slug);
  const [binder, setBinder] = useState<{ base: string; cards: CollectionCard[] | null }>();
  const [refresh, reload] = useState(0);
  const [gapsOnly, gaps] = useState(false);
  const [chosen, choose] = useState<string[] | null>(null);
  const [draft, setDraft] = useState<(BridgeAction & { revision: number }) | null>(null);
  const [busy, working] = useState(false);
  const [notice, note] = useState("");
  const [error, fail] = useState("");
  const [cut, setCut] = useState<Record<string, number>>({});
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  useEffect(() => {
    let current = true;
    const load = () =>
      request(base + "/collection")
        .then((d) => {
          if (current) setBinder({ base, cards: Array.isArray(d.cards) ? d.cards : null });
        })
        .catch(() => {
          if (current) setBinder({ base, cards: null });
        });
    void load();
    const focus = () => {
      if (!dialog.current?.open && !inFlight.current) void load();
    };
    window.addEventListener("focus", focus);
    return () => {
      current = false;
      window.removeEventListener("focus", focus);
    };
  }, [base, refresh]);
  const records = binder?.base === base ? binder.cards : undefined;
  const cards = useMemo(() => livePieces(deck, pieces), [deck, pieces]);
  const rows = useMemo(
    () =>
      deckBridge(
        cards,
        records ?? [],
        tools?.inventoryByName ?? {},
        Object.fromEntries(
          [
            ...deckCommandersV1(deck).filter(c=>c.printing).map(c=>[deckCardKeyV1(c),c.printing!]),
            ...deck.cards.filter(c=>c.printing && c.board==="mainboard").map(c=>[c.cardKey,c.printing!]),
          ],
        ),
        tools?.faces ?? {},
        cart.lines,
      ),
    [deck, cards, tools, records, cart.lines],
  );
  const own = rows.reduce((s, r) => s + Math.min(r.card.quantity, r.owned), 0),
    n = total(rows);
  const selected = cards.filter((c) => chosen?.includes(c.key));
  const picking = chosen !== null;
  const picked = rows.filter((r) => chosen?.includes(r.card.key));
  const purchases = planCart(rows);
  function toggle(c: Piece) {
    gaps(false);
    choose((prev) => (prev?.includes(c.key) ? prev.filter((k) => k !== c.key) : [...(prev ?? []), c.key]));
  }
  const [external, setExternal] = useState<BridgeRow[]>([]);
  async function inspectNamed(action: Tool) {
    const plan = planAccountCards([action]);
    for (const item of plan.items) {
      const current = cards.find(c=>c.name===item.name);
      item.quantity = action.quantity ?? current?.quantity ?? item.quantity;
    }
    const match = await request(base + "/professor/brew/inventory-match", "POST", {cardNames:plan.items.map(i=>i.name)});
    if(!match?.inventoryByName || !records) throw Error("Lookup unavailable.");
    const { rows: checks, unmatched, basket: estimate, overLimit } = quoteAccountCards(plan, match.inventoryByName, records, cart.lines);
    const summary = planCart(checks,true);
    if(unmatched.length)return "I couldn’t verify enough identical copies of "+unmatched.join(", ")+". I won’t mix printings.";
    const subtotal=action.quantity&&action.quantity>1&&!estimate.unavailable
      ? estimate.count+" to add · "+amount(estimate.price)+" before tax"+
        (plan.maxSubtotal==null?"":" · "+amount(Math.abs(estimate.price-plan.maxSubtotal))+(overLimit?" over budget":" left"))+"\n"
      : "";
    const lines = checks.flatMap(row=>{
      const versions = row.offers.filter(o=>o.maxQuantity>0).map(o=>[
        o.setName || o.setCode || "Store copy", o.collectorNumber && "#"+o.collectorNumber,
        o.finish, amount(o.unitPrice), "× "+o.maxQuantity
      ].filter(Boolean).join(" "));
      if(!versions.length) return [];
      const sets = [...new Set(row.held.map(c=>c.setName).filter(Boolean))];
      return [row.card.name+" · "+row.owned+" owned"+(sets.length?" ("+sets.join(", ")+")":"")+" · "+row.card.quantity+" requested\n"+
        versions.join("\n")];
    });
    if(!lines.length) return "None of those cards are in stock.";
    return [subtotal+summary.count+" in stock for "+amount(summary.price)+(summary.covered?" · "+summary.covered+" already in cart.":"."), ...lines].join("\n");
  }
  async function fromCoach(action: BridgeAction) {
    const absent = action.cards.filter((name) => !cards.some((c) => c.name === name));
    if (!absent.length) return stage(action);
    if (
      !["cart", "binder", "removeBinder"].includes(action.type) ||
      absent.length > 10 ||
      absent.some((n) => !n.trim() || /[\r\n]/.test(n))
    )
      return "Choose cards in this deck, or ask for up to ten cards by full name.";
    const match =
      action.type === "cart"
        ? await request(base + "/professor/brew/inventory-match", "POST", { cardNames: absent })
        : null;
    const other = deckBridge(
      absent.map((name) => ({
        name,
        key: "outside:" + name,
        quantity: 1,
        typeLine: "",
        oracleText: "",
        oracleId: "",
        land: false,
        mv: null,
        isCommander: false,
        roles: [],
      })),
      records ?? [],
      match?.inventoryByName ?? {},
      {},
      {},
      cart.lines,
    );
    return stage(action, other);
  }
  function stage(action: BridgeAction, extra: BridgeRow[] = []) {
    setExternal(extra);
    const subset = action.cards.length
      ? [...rows, ...extra].filter((r) => action.cards.includes(r.card.name))
      : rows;
    if (
      !Object.hasOwn(labels, action.type) ||
      !subset.length ||
      action.cards.some((name) => !subset.some((r) => r.card.name === name))
    )
      return "Some cards could not be matched to this deck. Select them by name.";
    if (action.type === "select") {
      if (action.missing && !records) return "Refresh your binder first.";
      const list = action.missing ? subset.filter((r) => r.owned < r.card.quantity) : subset;
      gaps(!!action.missing);
      choose(list.map((r) => r.card.key));
      return (
        "Selected " +
        (action.missing ? list.reduce((v, r) => v + r.card.quantity - r.owned, 0) : total(list)) +
        " copies. Use the selection bar to edit them together."
      );
    }
    if (action.type === "removeBinder" && !action.cards.length) return "Select the cards to remove first.";
    if (action.type === "clone")
      action = {
        ...action,
        name: action.name ?? (deck.deckName || deck.commander.name).slice(0, 112) + " (copy)",
      };
    if (extra.length) {
      const offers = subset.flatMap(r => r.offers.map(o => o.inventoryItemId));
      const owned = subset.flatMap(r => r.held.map(b => b.id));
      if (new Set(offers).size !== offers.length || new Set(owned).size !== owned.length)
        return "Two names matched the same listing or printing. Confirm their names before continuing.";
    }
    const take: Record<string, number> = {};
    if (action.type === "removeBinder")
      for (const row of subset) {
        let remaining = action.quantities?.[row.card.name] ?? action.quantity ?? 1;
        for (const b of row.held) {
          const num = Math.min(collectionCardQuantity(b), remaining);
          take[b.id] = num;
          remaining -= num;
        }
        if (remaining && (action.quantity||action.quantities)) return "There aren’t enough owned copies of " + row.card.name + ".";
      }
    setCut(take);
    fail("");
    note("");
    setDraft({ ...action, revision: deck.revision });
    return "Review “" + labels[action.type] + "” before confirming.";
  }
  function command(prompt: string) {
    const advice = firstBuy(prompt, rows, !!records && !!tools?.inventoryByName);
    if (advice) return advice;
    const parsed = readDeckCommand(prompt, cards, selected);
    if (parsed)
      return typeof parsed === "string"
        ? parsed
        : stage({
            ...parsed,
            missing: parsed.missing || (gapsOnly && /selected|selection|them/i.test(prompt)),
          });
    if (
      /^(?:how (?:many|much)|what (?:percentage|percent|portion)|do i own).*?(?:of (?:this|my|the) deck|of these cards|cards? (?:do i |am i )?(?:own|missing)|of it|my whole deck)/i.test(
        prompt,
      ) &&
      !/\b(?:mana|draw|price|cost|power|life|chance|lands?|ramp|printings?|prints?|editions?|versions?|variants?|foil|artwork|sets?)\b/i.test(
        prompt,
      )
    ) {
      return records
        ? own +
            " of " +
            n +
            " copies owned (" +
            Math.round((100 * own) / Math.max(1, n)) +
            "%). " +
            (n - own) +
            " missing. " +
            planCart(rows, true).count +
            " can be added from this shop after checking your cart."
        : "I couldn’t check your binder yet. Retry the binder connection in the deck header.";
    }
    return null;
  }
  useEffect(() => {
    if (draft && !dialog.current?.open) dialog.current?.showModal();
  }, [draft]);
  const scope = draft?.cards.length
    ? [...rows, ...external].filter((r) => draft.cards.includes(r.card.name))
    : rows;
  const scopedTargets = scopeBridgeTargets(scope, draft);
  const basket = planCart(scopedTargets, draft?.missing, draft?.samePrinting?undefined:draft?.quantity);
  const overCartLimit = draft?.type==="cart" && new Set([...cart.lines,...basket.items].map(c=>c.inventoryItemId)).size>MAX_CHECKOUT_LINES;
  const changedPrices = draft?.type==="cart" && scopedTargets.some(row=>row.offers.some(offer=>
    offer.quantity>0 && cart.lines.some(line=>line.inventoryItemId===offer.inventoryItemId && line.unitPrice!==offer.unitPrice)
  ));
  const additions = scopedTargets
    .map((r) => ({
      ...r,
      qty: draft?.quantity ?? Math.max(0, r.card.quantity - (draft?.missing ? r.owned : 0)),
    }))
    .filter((r) => r.qty);
  const removals = scope.flatMap((r) => r.held);
  const units =
    draft?.type === "cart"
      ? basket.count
      : draft?.type === "binder"
        ? additions.reduce((n, r) => n + r.qty, 0)
        : draft?.type === "removeBinder"
          ? removals.reduce((n, b) => n + (cut[b.id] ?? 0), 0)
          : total(scope);
  const stale = !!draft && (draft.revision !== deck.revision || editor.saving);
  const unavailable = !!draft && !records && (draft.type === "removeBinder" || draft.missing);
  const move = draft?.type === "cut" || draft?.type === "bench";
  const leader = move && scope.some((r) => r.card.isCommander);
  const disabled =
    busy ||
    !draft ||
    stale ||
    !units ||
    overCartLimit ||
    (draft.type==="cart" && !!draft.samePrinting && !!basket.unavailable) ||
    changedPrices ||
    (draft.type === "cart" && draft.maxSubtotal != null && basket.price > draft.maxSubtotal) ||
    unavailable ||
    leader ||
    (draft.type === "clone" && !draft.name?.trim());
  function close() {
    if (inFlight.current) return;
    dialog.current?.close();
    setDraft(null);
  }
  async function confirm() {
    if (inFlight.current || disabled || !draft) return;
    working(true);
    inFlight.current = true;
    fail("");
    let done = false;
    try {
      if (draft.type === "clone") {
        const result = await request(
          base + "/professor/deck-editor/clone?deckId=" + encodeURIComponent(deck.deckId),
          "POST",
          { deckName: draft.name?.trim(), revision: draft.revision },
        );
        if (!result.deckId) throw Error("Couldn’t open the copy.");
        window.location.assign(
          "/s/" + encodeURIComponent(slug) + "/decks/" + encodeURIComponent(result.deckId),
        );
      } else if (draft.type === "cart") {
        if(!await cart.addMany(basket.items))throw Error("The cart couldn’t be saved. Check your cart and try again.");
        tools?.openCart();
        note("Added " + basket.count + (basket.count === 1 ? " copy" : " copies") + " to the cart.");
      } else if (move) {
        if (
          !editor.applyOps(
            scope.map((r) => ({
              op: "moveCard" as const,
              cardKey: r.card.key,
              board: draft.type === "bench" ? ("considering" as const) : ("cut" as const),
            })),
            { undo: scope.map((r) => ({ op: "moveCard", cardKey: r.card.key, board: "mainboard" })) },
          )
        )
          throw Error("This edit couldn’t be saved.");
      } else {
        if (draft.missing || draft.type === "removeBinder") {
          const current = await request(base + "/collection");
          const stamp = (a: CollectionCard[]) =>
            a
              .map((c) => [c.id, c.status, c.updatedAt, c.quantity ?? 1].join("|"))
              .sort()
              .join(";");
          if (!Array.isArray(current.cards) || stamp(current.cards) !== stamp(records ?? [])) {
            reload((n) => n + 1);
            throw Error("Your binder changed. Close this preview and review the new counts.");
          }
        }
        const jobs: { name: string; qty: number; send: () => Promise<void> }[] = [];
        if (draft.type === "binder") {
          for (const r of additions) {
            jobs.push({
              name: r.card.name,
              qty: r.qty,
              send: async () => {
                if (r.preferred?.scryfallId) {
                  await request(base + "/collection", "POST", {
                    scryfallId: r.preferred.scryfallId,
                    quantity: r.qty,
                  });
                } else {
                  const data = await request(base + "/collection/import", "POST", {
                    text: r.qty + " " + r.card.name,
                  });
                  if (
                    !data.cards?.some(
                      (b: CollectionCard) =>
                        normalizeCardName(b.displayName) === normalizeCardName(r.card.name),
                    )
                  )
                    throw Error("Printing not matched");
                }
              },
            });
          }
        } else {
          for (const b of removals)
            if (cut[b.id])
              jobs.push({
                name: b.displayName,
                qty: cut[b.id],
                send: async () => {
                  await request(base + "/collection/" + encodeURIComponent(b.id), "PATCH", {
                    quantity: collectionCardQuantity(b) - cut[b.id],
                    expectedUpdatedAt: b.updatedAt,
                    expectedQuantity: collectionCardQuantity(b),
                  });
                },
              });
        }
        const failed: string[] = [];
        let count = 0;
        const worker = async () => {
          for (let job = jobs.shift(); job; job = jobs.shift())
            try {
              await job.send();
              count += job.qty;
            } catch {
              failed.push(job.name);
            }
        };
        await Promise.all(Array.from({ length: Math.min(jobs.length, 4) }, worker));
        note(
          (draft.type === "binder" ? "Added " : "Removed ") +
            count +
            (count === 1 ? " copy. " : " copies. ") +
            (failed.length
              ? "Check your binder before retrying. Couldn’t confirm " + failed.join(", ") + "."
              : "Collection updated."),
        );
        reload((n) => n + 1);
        editor.reload?.();
      }
      done = true;
    } catch (e) {
      fail(e instanceof Error ? e.message : "Check the current list and retry.");
    } finally {
      working(false);
      inFlight.current = false;
      if (done) {
        close();
        gaps(false);
        choose(null);
      }
    }
  }

  function launch(type: BridgeAction["type"], list: Piece[] = [], missing = false) {
    stage({ type, cards: list.map((c) => c.name), missing });
  }
  const summary = records
    ? own + " / " + n + " owned · " + Math.round((100 * own) / Math.max(1, n)) + "%"
    : records === null
      ? "Retry binder"
      : "Checking binder…";
  useImperativeHandle(tools?.preview, () => ({
    open: (kind: "cart" | "binder", missing = false) => launch(kind, [], missing),
  }));
  const onStock = tools?.onStock;
  useEffect(() => {
    onStock?.(purchases.count);
  }, [onStock, purchases.count]);
  const stock = planCart(rows, true);
  return {
    picking,
    chosen,
    toggle,
    command,
    stage,
    fromCoach,
    selected,
    rows,
    records,
    inspectNamed,
    lines:cart.lines,
    shop: records
      ? {
          owned: own,
          buyHere: stock.count,
          needElsewhere: stock.unavailable,
          cart: () => launch("cart", [], true),
        }
      : undefined,
    header: (
      <div className="db-bridge">
        {records === null ? (
          <button type="button" onClick={() => reload((n) => n + 1)}>
            Retry binder
          </button>
        ) : (
          <OwnedPrintings
            slug={slug}
            className="db-binder"
            prints={rows.flatMap((r) => r.held)}
            summary={summary}
          >
            <small>My binder ⌄</small>
            <b>{summary}</b>
            <i>
              <span style={{ width: (100 * own) / Math.max(1, n) + "%" }} />
            </i>
          </OwnedPrintings>
        )}
        <button
          type="button"
          aria-pressed={picking}
          onClick={() => {
            gaps(false);
            choose(picking ? null : []);
          }}
        >
          {picking ? "Done selecting" : "Select cards"}
        </button>
        <button type="button" onClick={() => launch("clone")}>
          Clone deck
        </button>
        <button type="button" onClick={() => launch("binder")}>
          Add all to collection
        </button>
        <button className="db-buy" type="button" onClick={() => launch("cart")}>
          Purchase {purchases.count ? purchases.count + " · " + amount(purchases.price) : "cards"}{" "}
        </button>
        {!!cart.count && (
          <button type="button" onClick={tools?.openCart}>
            Cart ({cart.count}) · {amount(cart.subtotal)}
          </button>
        )}
      </div>
    ),
    selection: picking && (
      <div className="db-selection">
        <b>
          {gapsOnly
            ? picked.reduce((n, r) => n + Math.max(0, r.card.quantity - r.owned), 0) + " missing"
            : total(picked) + " selected"}
        </b>
        <button
          type="button"
          onClick={() => {
            gaps(false);
            choose(cards.map((c) => c.key));
          }}
        >
          All
        </button>
        <button
          type="button"
          onClick={() => stage({ type: "select", cards: [], missing: true })}
          disabled={!records}
        >
          Missing
        </button>
        <button
          type="button"
          onClick={() => {
            gaps(false);
            choose([]);
          }}
        >
          Clear
        </button>
        {selected.length > 0 && (
          <>
            <button type="button" onClick={() => launch("binder", selected, gapsOnly)}>
              Add selected
            </button>
            {!gapsOnly && (
              <button type="button" onClick={() => launch("removeBinder", selected)}>
                Remove from binder
              </button>
            )}
            <button type="button" onClick={() => launch("cart", selected, gapsOnly)}>
              Buy selected
            </button>
            {!gapsOnly && (
              <>
                <button type="button" onClick={() => launch("bench", selected)}>
                  Bench
                </button>
                <button type="button" onClick={() => launch("cut", selected)}>
                  Cut
                </button>
              </>
            )}
          </>
        )}
        <button
          type="button"
          onClick={() => {
            gaps(false);
            choose(null);
          }}
        >
          Done
        </button>
      </div>
    ),
    detail: (c: Piece) => {
      const row = rows.find((r) => r.card.key === c.key);
      if (!row) return null;
      const one = planCart([row]);
      const action = (type: BridgeAction["type"], all = false) => {
        launch(type, all ? [] : [c]);
      };
      return (
        <div
          className="db-card"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("button"))
              event.currentTarget.closest("dialog")?.close();
          }}
        >
          <strong>
            {records ? row.owned + " owned · " : ""}
            {one.count
              ? one.count + " available · " + amount(one.price)
              : one.covered
                ? "Already in cart"
                : "No matching stock"}
          </strong>
          <div className="db-controls">
            <button type="button" onClick={() => action("binder")}>
              Add to collection
            </button>
            <button type="button" onClick={() => action("binder", true)}>
              Add all to collection
            </button>
            <button
              type="button"
              onClick={() => {
                toggle(c);
              }}
            >
              Select card
            </button>
            {row.owned > 0 && (
              <button type="button" onClick={() => action("removeBinder")}>
                Remove from collection
              </button>
            )}
            {one.count > 0 && (
              <button type="button" className="db-buy" onClick={() => action("cart")}>
                Add to cart
              </button>
            )}
          </div>
        </div>
      );
    },
    feedback: notice && (
      <p className="db-notice" role="status">
        {notice}{" "}
        <button type="button" onClick={() => note("")}>
          Dismiss
        </button>
      </p>
    ),
    modal: (
      <dialog
        ref={dialog}
        className="db-dialog"
        aria-labelledby="db-title"
        onCancel={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          close();
        }}
      >
        {draft && (
          <>
            <header>
              <div>
                <small>{deck.deckName}</small>
                <h3 id="db-title">{labels[draft.type]}</h3>
              </div>
              <button type="button" disabled={busy} aria-label="Close preview" onClick={close}>
                ×
              </button>
            </header>
            {draft.type === "clone" ? (
              <label>
                Copy name
                <input
                  autoFocus
                  value={draft.name ?? ""}
                  maxLength={120}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </label>
            ) : (
              <>
                {(draft.type === "cart" || draft.type === "binder") && !draft.quantity && !draft.quantities && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!draft.missing}
                      disabled={!records || busy || draft.maxSubtotal!=null}
                      onChange={(e) => setDraft({ ...draft, missing: e.target.checked })}
                    />{" "}
                    Only copies missing from my binder {draft.maxSubtotal!=null&&' · Limit '+amount(draft.maxSubtotal)}
                  </label>
                )}
                {!draft.quantities && scope.length === 1 &&
                  (draft.type === "binder" || draft.type === "cart") &&
                  !draft.missing && (
                    <label>
                      Copies
                      <input
                        type="number"
                        min={1}
                        max={99}
                        step={1}
                        value={draft.quantity ?? scope[0].card.quantity}
                        disabled={busy}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            quantity: Math.min(99, Math.max(1, Math.floor(Number(e.target.value) || 1))),
                          })
                        }
                      />
                    </label>
                  )}
                {draft.missingNames && <p>Owned copies were deducted only from missing-card requests. Separate quantities are included as requested.</p>}
                {draft.type === "binder" && (
                  <p>
                    {draft.missing ? "Fill gaps across printings." : "Adds copies even if you own them."} The
                    collection records ownership without placing an order.
                  </p>
                )}
                {draft.type === "removeBinder" && (
                  <p>Choose how many copies to remove from each printing. This leaves the deck unchanged.</p>
                )}
                {draft.type === "cart" && (
                  <p>
                    {draft.samePrinting&&<p>Matching printings required{draft.matchingNames?.length?" for "+draft.matchingNames.join(", "):""}.{basket.unavailable?" Some requested copies are unavailable. No partial order.":""}</p>}
                    {draft.maxSubtotal!=null&&basket.price>draft.maxSubtotal&&<strong role="alert">This group exceeds your {amount(draft.maxSubtotal)} limit. Choose fewer cards to continue. </strong>}
                    {overCartLimit && <strong role="alert">Checkout allows up to {MAX_CHECKOUT_LINES} listings. Reduce your cart first. </strong>}
                    {changedPrices && <strong role="alert">A price changed. Remove the affected copies from the cart and request a fresh quote. </strong>}
                    {cart.lines.length>0 && <span>Cart subtotal after adding these cards · {amount(cartSubtotal(cart.lines)+basket.price)}. </span>}
                    {basket.covered} already in cart · {basket.unavailable} unavailable. Lowest priced
                    eligible stock first. Chosen printings stay exact. Check pickup and shipping at checkout.
                  </p>
                )}
                <div className="db-items">
                  {draft.type === "cart"
                    ? basket.items.map((c) => (
                        <div key={c.inventoryItemId}>
                          <ShopPrinting slug={slug} line={c} stock={tools?.inventoryByName[c.name]} />
                          <span>
                            {c.quantity} × {c.name}
                            <small>
                              {printLabel(c)}
                              {c.quantity +
                                (cart.lines.find((l) => l.inventoryItemId === c.inventoryItemId)?.quantity ??
                                  0) >
                              (c.onlineQty ?? 0)
                                ? " · Pickup required"
                                : ""}
                            </small>
                          </span>
                          <b>{amount(c.quantity * c.unitPrice)}</b>
                        </div>
                      ))
                    : draft.type === "removeBinder"
                      ? removals.map((b) => (
                          <div key={b.id}>
                            <span>
                              {b.displayName}
                              <small>
                                {[b.setName, b.cardNumber, b.finish, b.conditionEstimate]
                                  .filter(Boolean)
                                  .join(" · ")}{" "}
                                · {collectionCardQuantity(b)} owned
                              </small>
                            </span>
                            <input
                              type="number"
                              aria-label={"Remove " + b.displayName}
                              min="0"
                              max={collectionCardQuantity(b)}
                              disabled={busy}
                              value={cut[b.id] ?? 0}
                              onChange={(e) =>
                                setCut({
                                  ...cut,
                                  [b.id]: Math.max(
                                    0,
                                    Math.min(
                                      collectionCardQuantity(b),
                                      Math.floor(Number(e.target.value) || 0),
                                    ),
                                  ),
                                })
                              }
                            />
                          </div>
                        ))
                      : additions.map((r) => (
                          <div key={r.card.key}>
                            <span>
                              {r.card.name}
                              <small>
                                {draft.type === "binder"
                                  ? r.preferred?.setName || "Match by name"
                                  : "Library"}
                              </small>
                            </span>
                            <b>×{r.qty}</b>
                          </div>
                        ))}
                  {!units && (
                    <p>{draft.missing ? "No missing copies to add." : "No matching copies available."}</p>
                  )}
                </div>
              </>
            )}
            {(leader || error || stale || unavailable) && (
              <p role="alert">
                {leader
                  ? "Leave commanders in the command zone. Deselect them first."
                  : stale
                    ? "Deck changed. Reopen the preview."
                    : unavailable
                      ? "Refresh your binder first."
                      : error}
              </p>
            )}
            <footer>
              <button type="button" disabled={busy} onClick={close}>
                Cancel
              </button>
              <button type="button" disabled={disabled} className="db-buy" onClick={() => void confirm()}>
                {busy
                  ? "Working…"
                  : draft.type === "cart"
                    ? "Add " + units + " to cart · " + amount(basket.price)
                    : draft.type === "clone"
                      ? "Create copy"
                      : draft.type === "binder"
                        ? "Add " + units + " to collection"
                        : draft.type === "removeBinder"
                          ? "Remove " + units
                          : "Move " + units + " copies"}
              </button>
            </footer>
          </>
        )}
      </dialog>
    ),
  };
}
export type DeckBridge = ReturnType<typeof useDeckBridge>;
