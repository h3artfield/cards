"use client";

import {StockWatchlist, WatchButton} from "@/components/collection/StockWatchlist";
import { StorefrontThemeSwitch } from "@/components/StorefrontThemeToggle";
import "@/components/collection/collection-appearance.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import {binderSearch} from "@/lib/professor-deck-editor/customer-tools";
import {BinderProfessor} from "@/components/collection/BinderProfessor";
import { CollectionBinderGallery } from "@/components/collection/CollectionBinderGallery";
import { MyDecksApp } from "@/components/professor/MyDecksApp";
import { CollectionBinderValue } from "@/components/collection/CollectionBinderValue";
import { CollectionBinderImport } from "@/components/collection/CollectionBinderImport";
import { SellOrderFlow } from "@/components/collection/SellOrderFlow";
import { CustomerAuthShell } from "@/components/CustomerAuthShell";
import { CustomerStoreNavV1 } from "@/components/CustomerStoreNavV1";
import { useCustomer } from "@/context/CustomerContext";
import { apiFetch } from "@/lib/api-client";
import {
  isAllowedSinglesParentOrigin,
  isEmbeddedSinglesFrame,
  postToSinglesParent,
  reportSinglesContentHeight,
  setEmbedViewport,
  TGL_SINGLES_SOURCE,
  type TglSinglesInboundMessage,
} from "@/lib/store-inventory/singles-embed-bridge";
import {
  cardMatchesCollectionGame,
  collectionDecklistText,
  defaultBinderMode,
  isVerifiedBinderCard,
  pickDeckCommander,
  type CollectionBinderMode,
} from "@/lib/collection/collection-binder";
import {useSaleDraft} from "@/hooks/useSaleDraft";
import { buildOwnedCardIndex, normalizeCardName } from "@/lib/collection/owned-index";
import {
  prefillProfessorAroundCard,
  professorSetupPath,
} from "@/lib/collection/collection-professor-build";
import type { CustomerDeckListEntryV1 } from "@/lib/professor-deck-editor/deck-list-v1";
import {
  COLLECTION_GAME_LABELS,
  parseCollectionGame,
  type CollectionGame,
} from "@/lib/collection/collection-game";
import {
  authButton,
  authError,
  authHeading,
  authLink,
  authSubtext,
} from "@/lib/customer-auth-ui";
import type { CollectionCard } from "@/lib/types";

export default function CollectionPage() {
  const { slug } = useParams<{ slug: string }>();
  const searchParams = useSearchParams();
  const watching=searchParams.get("watchlist")==="1";
  function showWatchlist(open:boolean){
    const params=new URLSearchParams(searchParams.toString());
    if(open)params.set("watchlist","1");else params.delete("watchlist");
    router.replace("/s/"+encodeURIComponent(slug)+"/collection"+(params.size?"?"+params:""),{scroll:false});
  }
  const sellQuery = searchParams.get("sell");
  const startAtReview = sellQuery === "review";
  const startSell = sellQuery === "start" || startAtReview;
  const router = useRouter();
  const { customer, loading: customerLoading } = useCustomer();

  const [cards, setCards] = useState<CollectionCard[]>([]);
  const [results,setResults]=useState<{ids: Map<string,number>; revision:number}|null>(null);
  const filteredIds=results?.ids;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [game, setGame] = useState<CollectionGame>("magic");
  const [mode, setMode] = useState<CollectionBinderMode | null>(startSell ? "sell" : null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reviewToken, setReviewToken] = useState(0);
  const [decks, setDecks] = useState<CustomerDeckListEntryV1[]>([]);
  const [decksToken, setDecksToken] = useState(0);
  const [binderPrices, setBinderPrices] = useState<Record<string, number> | null>(null);
  const [binderTotal, setBinderTotal] = useState<number | null>(null);
  const [binderDeckId, setBinderDeckId] = useState("");
  const filterByProfessor=useCallback((ids:string[]|null)=>{
    if(ids)setBinderDeckId("");
    setResults(prev=>ids?{ids:new Map(ids.map((id,i)=>[id,i])),revision:(prev?.revision??0)+1}:null);
  },[]);
  const [deckIntent, setDeckIntent] = useState<"browse" | "filter" | "add">("browse");
  const [pendingAdd, setPendingAdd] = useState<CollectionCard[] | null>(null);
  const [buildAsk, setBuildAsk] = useState<CollectionCard[] | null>(null);
  const view = searchParams.get("view") === "decks" ? "decks" : "binder";

  const reload = useCallback(async () => {
    const data = await apiFetch<{ cards: CollectionCard[] }>(
      `/api/store/${encodeURIComponent(slug)}/collection`,
    );
    setCards(data.cards);
  }, [slug]);

  const sale=useSaleDraft(slug,cards);

  useEffect(() => {
    if (customerLoading || !customer) return;

    let active = true;
    apiFetch<{ cards: CollectionCard[] }>(
      `/api/store/${encodeURIComponent(slug)}/collection`,
    )
      .then((data) => {
        if (active) setCards(data.cards);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Could not load your collection",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, customer, customerLoading]);

  useEffect(() => {
    if (customerLoading || !customer) return;
    let active = true;
    fetch(`/api/store/${encodeURIComponent(slug)}/decks`, { credentials: "include" })
      .then((res) => res.json())
      .then((data: { decks?: CustomerDeckListEntryV1[] }) => {
        if (active) setDecks(data.decks ?? []);
      })
      .catch(() => {
        if (active) setDecks([]);
      });
    return () => {
      active = false;
    };
  }, [slug, customer, customerLoading, decksToken, view]);

  useEffect(() => {
    if (!isEmbeddedSinglesFrame()) return;
    function onMessage(event: MessageEvent) {
      if (!isAllowedSinglesParentOrigin(event.origin)) return;
      const message = event.data as TglSinglesInboundMessage | null;
      if (!message || message.source !== TGL_SINGLES_SOURCE || message.type !== "viewport") return;
      if (Number.isFinite(message.top) && Number.isFinite(message.height)) {
        setEmbedViewport({ top: message.top, height: message.height });
      }
    }
    window.addEventListener("message", onMessage);
    postToSinglesParent({ source: TGL_SINGLES_SOURCE, type: "ready" });
    reportSinglesContentHeight(true);
    const timer = window.setInterval(() => reportSinglesContentHeight(), 500);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(timer);
    };
  }, [cards.length, view]);

  const ownedIndex = useMemo(
    () => buildOwnedCardIndex(cards.filter((card) => cardMatchesCollectionGame(card, "magic"))),
    [cards],
  );

  const inGame = useMemo(
    () => cards.filter((card) => cardMatchesCollectionGame(card, game)),
    [cards, game],
  );
  useEffect(()=>{
    if(!slug||game!=="magic"||loading||searchParams.get("find")!=="professor")return;
    const key="professor-search:"+JSON.stringify([slug,customer?.id]);
    try{
      const patch=sessionStorage.getItem(key);
      if(patch){
        const search=JSON.parse(patch);
        if(!binderPrices && (search.listPriceMin!=null || search.listPriceMax!=null))return;
        filterByProfessor(binderSearch(inGame,search,binderPrices).map(c=>c.id));
        sessionStorage.removeItem(key);
      }
    }catch{/* A stored search is optional. */}
  },[slug,customer?.id,game,loading,searchParams,inGame,binderPrices,filterByProfessor]);
  const owned = useMemo(
    () => inGame.filter(isVerifiedBinderCard),
    [inGame],
  );
  const sent = useMemo(
    () => cards.filter((c) => c.status !== "owned"),
    [cards],
  );
  const resolvedMode = startSell ? "sell" : mode ?? defaultBinderMode(inGame);

  function setView(next: "decks" | "binder") {
    window.scrollTo({ top: 0, behavior: "instant" });
    const params = new URLSearchParams(searchParams.toString());
    if (next === "decks") params.set("view", "decks");
    else params.delete("view");
    const query = params.toString();
    router.replace(`/s/${encodeURIComponent(slug)}/collection${query ? `?${query}` : ""}`, { scroll: false });
  }

  function openDecks(intent: "browse" | "filter" | "add") {
    if (intent !== "add") setPendingAdd(null);
    setDeckIntent(intent);
    setView("decks");
  }

  function stageAdd(cardsToAdd: CollectionCard[]) {
    setPendingAdd(cardsToAdd);
    openDecks("add");
  }

  async function pickDeck(deck: CustomerDeckListEntryV1) {
    if (deckIntent === "add") {
      const chosen = pendingAdd?.length
        ? pendingAdd
        : inGame.filter((card) => selected.has(card.id));
      if (!chosen.length) {
        setNotice("Select cards in the binder, then pick a deck.");
      } else {
        setBusy(true);
        setError(null);
        try {
          await apiFetch(`/api/store/${encodeURIComponent(slug)}/professor/deck-editor`, {
            method: "PATCH",
            body: JSON.stringify({
              deckId: deck.deckId,
              ops: chosen.map((card) => ({
                op: "addCard",
                oracleId: card.oracleId ?? null,
                name: card.displayName,
                board: "mainboard",
                copies: 1,
              })),
            }),
          });
          setNotice(
            chosen.length === 1
              ? `Added ${chosen[0].displayName} to ${deck.deckName}.`
              : `Added ${chosen.length} cards to ${deck.deckName}.`,
          );
          setDecksToken((current) => current + 1);
        } catch (err) {
          setError(err instanceof Error ? err.message : "Could not add those cards to the deck");
        } finally {
          setBusy(false);
        }
      }
    }
    if (deckIntent === "filter") {filterByProfessor(null); setBinderDeckId(deck.deckId);}
    setPendingAdd(null);
    setDeckIntent("browse");
    setView("binder");
  }

  function buildAroundCard(args: { commanderName: string; includeName?: string; professor: boolean }) {
    const include =
      args.includeName &&
      normalizeCardName(args.includeName) !== normalizeCardName(args.commanderName)
        ? args.includeName
        : undefined;
    if (args.professor) {
      prefillProfessorAroundCard(JSON.stringify([slug,customer?.id]), args.commanderName, include);
      router.push(professorSetupPath(slug));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    void apiFetch<{ deck: { deckId: string } }>(
      `/api/store/${encodeURIComponent(slug)}/professor/deck-editor`,
      {
        method: "POST",
        body: JSON.stringify({
          commanderName: args.commanderName,
          decklist: include ? `1 ${include}` : undefined,
        }),
      },
    )
      .then((data) => {
        router.push(`/s/${encodeURIComponent(slug)}/decks/${encodeURIComponent(data.deck.deckId)}`);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Could not start that deck");
        setBusy(false);
      });
  }

  function changeGame(next: CollectionGame) {
    const parsed = parseCollectionGame(next);
    setGame(parsed);
    setSelected(new Set());
    setMode(null);
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll(ids: string[]) {
    setSelected(new Set(ids));
  }

  function mergeCards(incoming: CollectionCard[]) {
    if (!incoming.length) {
      void reload();
      return;
    }
    setCards((current) => {
      const byId = new Map(current.map((row) => [row.id, row]));
      for (const card of incoming) byId.set(card.id, card);
      return [...byId.values()];
    });
  }

  function confirmBuild(professor: boolean) {
    const seed = buildAsk ?? [];
    const commander = pickDeckCommander(seed);
    setBuildAsk(null);
    if (!commander) {
      setError("Pick a commander in your binder, or include one in the selection.");
      return;
    }
    if (professor) {
      const extras = seed
        .filter((card) => card.id !== commander.id)
        .map((card) => card.displayName);
      prefillProfessorAroundCard(JSON.stringify([slug,customer?.id]), commander.displayName, extras.length ? extras.join(", ") : undefined);
      router.push(professorSetupPath(slug));
      return;
    }
    void startDeck(seed);
  }

  async function startDeck(seed: CollectionCard[]) {
    const commander = pickDeckCommander(seed);
    if (!commander) {
      setError("Pick a commander in your binder, or include one in the selection.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const decklist = collectionDecklistText(seed, commander.id);
      const data = await apiFetch<{ deck: { deckId: string } }>(
        `/api/store/${encodeURIComponent(slug)}/professor/deck-editor`,
        {
          method: "POST",
          body: JSON.stringify({
            commanderName: commander.displayName,
            decklist: decklist || undefined,
          }),
        },
      );
      router.push(
        `/s/${encodeURIComponent(slug)}/decks/${encodeURIComponent(data.deck.deckId)}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start that deck");
      setBusy(false);
    }
  }

  async function addMissing(names: string[]) {
    const quantities=new Map<string,number>();
    for(const name of names.map(n=>n.trim()).filter(Boolean))quantities.set(name,(quantities.get(name)??0)+1);
    if (!quantities.size) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const summary = await apiFetch<{
        locked: number;
        needsReview: number;
        unmatched: string[];
        cards: CollectionCard[];
      }>(`/api/store/${encodeURIComponent(slug)}/collection/import`, {
        method: "POST",
        body: JSON.stringify({
          text: [...quantities].map(([name,count])=>count+" "+name).join("\n"),
          game,
        }),
      });
      mergeCards(summary.cards ?? []);
      await reload();
      const waiting = summary.needsReview
        ? ` ${summary.needsReview} still need a printing.`
        : "";
      setNotice(
        `Added ${summary.locked} card${summary.locked === 1 ? "" : "s"} to your collection.${waiting}`,
      );
    } catch (err) {
      try {
        await reload();
      } catch {
        // The binder keeps whatever it already had.
      }
      setError(err instanceof Error ? err.message : "Could not add those cards");
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function removeSelected(ids = [...selected]) {
    if (!ids.length) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      for (const id of ids) {
        await apiFetch(
          `/api/store/${encodeURIComponent(slug)}/collection/${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
      }
      setNotice(
        `Removed ${ids.length} card${ids.length === 1 ? "" : "s"}.`,
      );
      setSelected(new Set());
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove cards");
    } finally {
      setBusy(false);
    }
  }

  if (customerLoading) {
    return (
      <CustomerAuthShell>
        <p className={authSubtext}>Loading…</p>
      </CustomerAuthShell>
    );
  }

  if (!customer) {
    return (
      <CustomerAuthShell>
        <CustomerStoreNavV1 slug={slug} active="collection" loggedIn={false} />
        <h1 className={authHeading}>Sign in to see your collection</h1>
        <p className={`mt-3 ${authSubtext}`}>
          Your binder is tied to your account at this store.
        </p>
        <Link
          href={`/sign-in?store=${encodeURIComponent(slug)}&return=1`+(watching?"&redirect="+encodeURIComponent("/s/"+slug+"/collection?watchlist=1"):"")}
          className={`mt-6 block ${authButton} no-underline`}
        >
          Sign in
        </Link>
      </CustomerAuthShell>
    );
  }

  return (
    <CustomerAuthShell edge>
      <CustomerStoreNavV1 slug={slug} active="collection" />
      <header className="collection-toolbar">
        <div className="collection-summary">
          <select
            aria-label="Game"
            id="collection-game"
            value={game}
            onChange={(event) => changeGame(parseCollectionGame(event.target.value))}
          >
            <option value="magic">{COLLECTION_GAME_LABELS.magic}</option>
          </select>
          <div>{loading ? "Loading your binder…" : (
            <>
              {owned.length.toLocaleString()} {owned.length === 1 ? "card" : "cards"}
              {binderTotal != null && <strong> · ${binderTotal.toFixed(2)}</strong>}
            </>
          )}</div>
        </div>
        <div className="collection-slider" role="group" aria-label="Collection view" data-view={view}>
          <button
            type="button"
            aria-pressed={view === "binder"}
            onClick={() => {
              setPendingAdd(null);
              setDeckIntent("browse");
              setView("binder");
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="4" y="3" width="16" height="18" rx="2" />
              <path d="M9 3v18M2 8h4M2 16h4M12 8h5" />
            </svg>
            Binder
          </button>
          <button type="button" aria-pressed={view === "decks"} onClick={() => openDecks("browse")}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5" />
            </svg>
            Decks
          </button>
        </div>
        <div className="collection-actions">
          <WatchButton active={watching} toggle={()=>showWatchlist(!watching)}/>
          <StorefrontThemeSwitch labelled />
        </div>
      </header>
      {watching&&<StockWatchlist key={customer.id+slug} slug={slug} close={()=>showWatchlist(false)}/>}
      <CollectionBinderValue
        slug={slug}
        game={game}
        headless
        revision={owned
          .map((card) => `${card.id}:${card.updatedAt ?? ""}:${card.scryfallId ?? ""}:${card.conditionEstimate ?? ""}:${card.finish ?? ""}`)
          .join(",")}
        onPriced={setBinderPrices}
        onTotal={setBinderTotal}
      />

      {view === "decks" ? (
        <MyDecksApp
          slug={slug}
          embedded
          ownedIndex={ownedIndex}
          onPickDeck={deckIntent === "browse" ? undefined : (deck) => void pickDeck(deck)}
          pickHint={
            deckIntent === "add"
              ? pendingAdd?.length === 1
                ? `Pick a deck for ${pendingAdd[0]?.displayName}. It goes in, then you come back to the binder.`
                : "Pick a deck. The selected cards go in, then you come back to the binder."
              : deckIntent === "filter"
                ? "Pick a deck. The binder opens on it."
                : null
          }
        />
      ) : (
      <>
      {resolvedMode === "sell" ? (
        <p className={`mt-2 ${authSubtext}`}>
          Scan, import a list, or type a name. You’ll check the printings, then
          pick the day you’re bringing the cards in.
        </p>
      ) : null}

      {error && <p className={`mt-6 ${authError}`}>{error}</p>}
      {notice && (
        <p className="mt-6 border border-neutral-700 bg-[var(--ink-900)]/85 px-4 py-3 text-sm text-neutral-300 backdrop-blur-md">
          {notice}
        </p>
      )}

      {resolvedMode === "sell" ? (
        <div className="mt-6">
          <button
            type="button"
            className="text-xs uppercase tracking-wide text-[var(--accent-hi)] underline"
            onClick={() => {
              setMode("view");
              const params = new URLSearchParams(searchParams.toString());
              params.delete("sell");
              const query = params.toString();
              router.replace(`/s/${encodeURIComponent(slug)}/collection${query ? `?${query}` : ""}`, { scroll: false });
            }}
          >
            Back to binder
          </button>
          <SellOrderFlow
            slug={slug}
            game={game}
            cards={cards}
            startAtReview={startAtReview}
            reviewToken={reviewToken}
            onCards={mergeCards}
            onNotice={setNotice}
            onError={setError}
          />
        </div>
      ) : loading ? (
        <p className={`mt-8 ${authSubtext}`}>Loading your cards…</p>
      ) : (
        <>
        <div className="mt-4">
          <CollectionBinderImport
            slug={slug}
            game={game}
            layout="line"
            cards={inGame}
            onCards={(incoming) => {
              mergeCards(incoming);
              setError(null);
            }}
            onNotice={setNotice}
            onError={setError}
          />
        </div>
        {game==="magic" && <BinderProfessor slug={slug} cards={inGame} decks={decks} prices={binderPrices} selected={selected} onPick={toggleAll} onFilter={filterByProfessor} onCards={mergeCards}/>}
        {game==="magic"&&filteredIds&&<button type="button" className="underline" onClick={()=>filterByProfessor(null)}>Clear Professor filter · {filteredIds.size} matches ×</button>}
        <CollectionBinderGallery
          slug={slug}
          game={game}
          key={game==="magic"?results?.revision??0:0}
          cards={inGame}
          professorResults={game==="magic"?filteredIds:undefined}
          selected={selected}
          busy={busy}
          onToggle={toggle}
          onToggleAll={toggleAll}
          onChanged={(next) => {
            setCards((current) =>
              current.map((row) => (row.id === next.id ? next : row)),
            );
            setNotice(
              `${next.displayName} updated to ${next.setName ?? "that printing"}.`,
            );
            setError(null);
          }}
          onAssigned={(next) => {
            setCards((current) => {
              const byId = new Map(current.map((row) => [row.id, row]));
              for (const card of next) byId.set(card.id, card);
              return [...byId.values()];
            });
            setNotice(
              next.length === 1
                ? `Updated ${next[0]?.displayName ?? "that card"}.`
                : `Updated ${next.length} cards.`,
            );
            setError(null);
          }}
          onBuildDeck={buildAroundCard}
          onBuildSelected={() =>
            setBuildAsk(inGame.filter((card) => selected.has(card.id)))
          }
          onSellSelected={() => {
            sale.replace([...selected]);
            setSelected(new Set());
            setReviewToken((current) => current + 1);
            setMode("sell");
            setError(null);
          }}
          onRemoveSelected={() => void removeSelected()}
          onRemoveIds={(ids) => void removeSelected(ids)}
          decks={decks}
          onDecksChanged={() => setDecksToken((current) => current + 1)}
          prices={binderPrices}
          onAddMissing={(names) => addMissing(names)}
          deckId={binderDeckId}
          onDeckChange={setBinderDeckId}
          onChooseDeck={() => openDecks("filter")}
          onAddToDeck={() => {
            const chosen = inGame.filter((card) => selected.has(card.id));
            if (!chosen.length) {
              setNotice("Select cards in the binder, then pick a deck.");
              return;
            }
            stageAdd(chosen);
          }}
          onAddCardToDeck={(card) => stageAdd([card])}
        />
        </>
      )}
      </>
      )}

      {view === "binder" && sent.length > 0 && (
        <div className="mt-10">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Sent to the store
          </h2>
          <ul className="mt-3 divide-y divide-neutral-900">
            {sent.map((card) => (
              <li
                key={card.id}
                className="flex items-center justify-between py-2 text-sm"
              >
                <span className="min-w-0 text-neutral-400">
                  {card.displayName}
                </span>
                {card.buybackOrderId && (
                  <Link
                    href={`/order/${card.buybackOrderId}`}
                    className="shrink-0 text-xs text-neutral-400 underline underline-offset-4"
                  >
                    View order
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {buildAsk ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#e0d6c4] bg-[#fffdf8] p-5 text-[#14110e] shadow-xl">
            <p className="text-base font-semibold">
              Build a deck with {pickDeckCommander(buildAsk)?.displayName ?? "this commander"}?
            </p>
            <p className="mt-2 text-sm text-[#3a3128]">
              The Professor builds the rest of the deck. Or start the list yourself with the cards you selected.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={authButton} onClick={() => confirmBuild(true)}>
                Professor build
              </button>
              <button type="button" className={authButton} onClick={() => confirmBuild(false)}>
                I’ll build it
              </button>
              <button type="button" className="text-sm text-[#3a3128] underline" onClick={() => setBuildAsk(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <Link href={`/s/${slug}`} className={`mt-10 block text-center ${authLink}`}>
        Back to store
      </Link>
    </CustomerAuthShell>
  );
}
