"use client";

import { shopResultMemory } from "./display-printings";
import { AccountProfessor } from "../collection/AccountProfessor";
import { useEffect, useRef, useState } from "react";
import type { ClerkDeckList } from "@/lib/store-inventory/clerk-types";
import {
  answerSourceLabel,
  classifyClerkRequest,
} from "@/lib/store-inventory/clerk-request-classifier";
import type { ClerkPickCard } from "./ClerkPicksPanel";
import {
  filtersToLegacyColor,
  type InventoryFilterState,
  type InventoryGridCard,
  type LegacyInventoryColorFilter,
} from "./InventoryBrowseUI";
import type { GatheringCard } from "./clerk-gathering";
import { InventorySearchAutocomplete } from "./InventorySearchAutocomplete";
import { SpyglassIcon } from "./InventoryCardDetail";
import type { StoreInventorySemanticFilter } from "@/lib/deck-builder/store-inventory-semantic";
import { queryNeedsClerkAssist } from "@/lib/inventory/fuzzy-card-name";
import { clerkQueryToBrowseFilterPatch } from "@/lib/store-inventory/clerk-tools/clerk-browse-sync";
import type { InterpretedPatch } from "@/lib/store-inventory/interpret-inventory-query";

type ClerkMessage = {
  role: "user" | "assistant";
  text: string;
  footerNote?: string;
};

function summarizeClerkHistory(messages: ClerkMessage[]): string {
  return messages
    .slice(-4)
    .map((m) => `${m.role === "user" ? "Customer" : "Clerk"}: ${m.text}`)
    .join("\n");
}

function clerkLoadingMessage(query: string, history: ClerkMessage[]): string {
  return "Searching our inventory…";
}

function clerkFooterNote(data: {
  deckList?: ClerkDeckList;
  suggestedCards?: InventoryGridCard[];
  clearBrowseFilters?: boolean;
  searchQuery?: string;
  answerSourceLabel?: string;
}): string | undefined {
  const parts: string[] = [];
  if (data.answerSourceLabel) {
    parts.push(data.answerSourceLabel);
  }
  if (data.deckList) {
    parts.push(`↓ Full ${data.deckList.totalCards}-card list shown below`);
  } else {
    const pickCount = data.suggestedCards?.length ?? 0;
    if (data.clearBrowseFilters && pickCount > 0) {
      parts.push(`↓ ${pickCount} in-stock pick${pickCount === 1 ? "" : "s"} shown below`);
    } else if (data.searchQuery) {
      parts.push("↓ Matching cards shown in inventory below");
    }
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

type SearchInterpretation = {
  patch: InterpretedPatch;
  needsClerk: boolean;
  summary?: string;
};

function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** Any wording → browse filters. Falls back to the keyword parser if the call fails. */
async function interpretSearch(slug: string, text: string): Promise<SearchInterpretation> {
  try {
    const res = await fetch(`/api/store/${encodeURIComponent(slug)}/inventory/interpret`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text }),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error("interpret failed");
    return (await res.json()) as SearchInterpretation;
  } catch {
    return {
      patch: clerkQueryToBrowseFilterPatch({ userQuestion: text }),
      needsClerk: queryNeedsClerkAssist(text) && /[?]|\b(deck|build|synerg\w*|goes with|rules?|how|why|recommend\w*)\b/i.test(text),
    };
  }
}

async function parseClerkResponse(res: Response): Promise<Record<string, unknown>> {
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return (await res.json()) as Record<string, unknown>;
  }
  const text = await res.text();
  const timedOut =
    res.status === 504 ||
    /upstream request timeout|gateway timeout/i.test(text);
  throw new Error(
    timedOut
      ? "That took too long — deck builds can take a minute. Try again in a moment."
      : "Clerk unavailable — try again in a moment.",
  );
}

export function StoreClerkChat({
  slug, shopCards, onProfessorToggle,
  storeName,
  filters,
  onApplyClerk,
  onAddToGathering: _onAddToGathering,
  seedQuery,
  variant = "queryBar",
}: {
  slug: string;
  storeName: string;
  filters: InventoryFilterState;
  variant?: "chat" | "queryBar";
  shopCards?: InventoryGridCard[];
  onProfessorToggle?: (open: boolean) => void;
  onApplyClerk: (input: {
    searchQuery?: string;
    game?: InventoryFilterState["game"];
    color?: LegacyInventoryColorFilter;
    cardType?: InventoryFilterState["cardType"];
    selectedColors?: InventoryFilterState["selectedColors"];
    colorCount?: InventoryFilterState["colorCount"];
    highlightIds?: string[];
    deckList?: ClerkDeckList;
    clearSearch?: boolean;
    clearBrowseFilters?: boolean;
    picks?: ClerkPickCard[];
    /** The question the shopper just sent. Stays the base while filters narrow it. */
    asked?: string;
    browseFilterPatch?: InterpretedPatch;
    /** Clerk reply for a search already filtered: show highlights, leave filters alone. */
    keepFilters?: boolean;
  }) => void;
  onAddToGathering?: (card: GatheringCard) => void;
  /** Card-name text after a search has pulled filters out of the question. */
  seedQuery?: string;
}) {
  const [messages, setMessages] = useState<ClerkMessage[]>(() =>
    variant === "queryBar"
      ? []
      : [
          {
            role: "assistant",
            text: `Hey! I'm your clerk at ${storeName}. Ask about stock, prices, colors, types, or card names — I'll search our inventory and show what's in stock.`,
          },
        ],
  );
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
  const searchActive = useRef(false);

  useEffect(() => {
    if (variant !== "queryBar" || seedQuery == null) return;
    // A text search such as "draw one card" clears the name query on purpose.
    // Leave the typed question in the box so it stays visible as the base.
    if (!seedQuery.trim()) return;
    setInput(seedQuery);
  }, [seedQuery, variant]);

  function clearSearch() {
    if (variant !== "queryBar" || !searchActive.current) return;
    searchActive.current = false;
    setMessages([]);
    onApplyClerk({ clearSearch: true });
  }

  /** Suggestion pick: jump straight to a name search (no clerk round-trip). */
  function applySuggestionName(name: string) {
    const q = name.trim();
    if (!q) return;
    searchActive.current = true;
    setInput(q);
    setMessages([]);
    onApplyClerk({ asked: q, searchQuery: q });
  }

  async function send() {
    const text = input.trim();
    if (!text || loading) {
      if (!text) clearSearch();
      return;
    }
    searchActive.current = true;
    if (variant !== "queryBar") setInput("");
    setMessages((m) => [...m, { role: "user", text }]);

    // Search box: one fast call turns any wording into filters. Only advice,
    // deck-building and rules questions also wait for the full clerk.
    let interpreted = false;
    if (variant === "queryBar") {
      setLoading(true);
      setLoadingMessage("Searching…");
      const interpretation = await interpretSearch(slug, text);
      interpreted = true;
      onApplyClerk({ asked: text, browseFilterPatch: interpretation.patch });
      if (!interpretation.needsClerk) {
        setLoading(false);
        setLoadingMessage(null);
        setMessages([
          { role: "user", text },
          {
            role: "assistant",
            text: interpretation.summary ? `Showing ${lowerFirst(interpretation.summary)}.` : "Showing matches below.",
          },
        ]);
        return;
      }
      setMessages([
        { role: "user", text },
        {
          role: "assistant",
          text: "Showing matching cards now. Asking the clerk for advice…",
        },
      ]);
    }

    setLoading(true);
    const history = messages;
    setLoadingMessage(clerkLoadingMessage(text, history));

    try {
      const conversationSummary = summarizeClerkHistory(history);
      const classification = classifyClerkRequest({
        question: text,
        conversationSummary,
      });

      const historyPayload = history.map((m) => ({ role: m.role, text: m.text }));
      const res = await fetch(
        `/api/store/${encodeURIComponent(slug)}/inventory/clerk`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            filters: {
              game: filters.game,
              color: filtersToLegacyColor(filters),
              cardType: filters.cardType,
              q: filters.q,
            },
          }),
        },
      );
      const data = await parseClerkResponse(res);
      if (!res.ok) {
        throw new Error(
          typeof data.error === "string" ? data.error : "Clerk unavailable",
        );
      }

      const suggestedCards = (data.suggestedCards ?? []) as InventoryGridCard[];
      const recommendations = (data.recommendations ?? []) as Array<{
        inventoryItemId?: string;
        reason?: string;
      }>;
      const deckList = data.deckList as ClerkDeckList | undefined;

      const picks: ClerkPickCard[] = suggestedCards.map((card) => {
        const rec = recommendations.find(
          (r) => r.inventoryItemId === card.inventoryItemId,
        );
        return { ...card, reason: rec?.reason };
      });

      const classificationMeta = data.classification as
        | { answerSourceLabel?: string; redirectToInventorySearch?: string }
        | undefined;
      const sourceLabel =
        classificationMeta?.answerSourceLabel ??
        (classificationMeta?.redirectToInventorySearch
          ? answerSourceLabel("inventory")
          : undefined);

      const footerNote = clerkFooterNote({
        deckList,
        suggestedCards,
        clearBrowseFilters: Boolean(data.clearBrowseFilters),
        searchQuery:
          typeof data.searchQuery === "string"
            ? data.searchQuery
            : classificationMeta?.redirectToInventorySearch,
        answerSourceLabel: sourceLabel,
      });

      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          text: String(data.reply ?? ""),
          footerNote,
        },
      ]);

      onApplyClerk({
        asked: text,
        searchQuery:
          typeof data.searchQuery === "string"
            ? data.searchQuery
            : classificationMeta?.redirectToInventorySearch,
        game: data.game as InventoryFilterState["game"] | undefined,
        color: data.color as LegacyInventoryColorFilter | undefined,
        cardType: data.cardType as InventoryFilterState["cardType"] | undefined,
        browseFilterPatch: interpreted
          ? undefined
          : (data.browseFilterPatch as InterpretedPatch | undefined),
        keepFilters: interpreted && !data.deckList,
        highlightIds: data.highlightItemIds as string[] | undefined,
        deckList,
        picks: deckList ? undefined : picks,
        clearSearch: Boolean(deckList),
        clearBrowseFilters: Boolean(data.clearBrowseFilters),
      });
    } catch (e) {
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          text:
            e instanceof Error
              ? e.message
              : "Sorry — I'm having trouble right now. Try again in a moment.",
        },
      ]);
    } finally {
      setLoading(false);
      setLoadingMessage(null);
    }
  }

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 px-3 py-3">
      <div className="mb-2 flex min-w-0 items-center justify-between gap-2">
        <label
          htmlFor={variant === "queryBar" ? "inventory-card-search" : undefined}
          className={`shrink-0 font-semibold text-white ${variant === "queryBar" ? "text-base" : "text-sm"}`}
        >
          {variant === "queryBar" ? "Search singles" : "Ask the clerk"}
        </label>
        <div className="flex min-w-0 items-center gap-2">
          {variant === "queryBar" ? null : (
            <span className="truncate text-[10px] uppercase tracking-wide text-indigo-400">
              In-stock search
            </span>
          )}
        </div>
      </div>

      {messages.length > 0 ? (
        <ul
          className={`mb-3 space-y-2 overflow-y-auto text-sm ${
            variant === "queryBar" ? "max-h-28" : "max-h-72"
          }`}
        >
          {messages.map((m, i) => (
            <li
              key={i}
              className={
                m.role === "user" ? "text-indigo-300" : "text-neutral-300"
              }
            >
              <span className="whitespace-pre-line">{m.text}</span>
              {m.footerNote ? (
                <p className="mt-1 text-[10px] text-indigo-400">{m.footerNote}</p>
              ) : null}
            </li>
          ))}
          {loading && loadingMessage ? (
            <li className="flex items-center gap-2.5 py-1 text-neutral-400">
              <span
                className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-indigo-500/25 border-t-indigo-400"
                aria-hidden
              />
              <span className="text-xs">{loadingMessage}</span>
            </li>
          ) : null}
        </ul>
      ) : loading && loadingMessage ? (
        <p className="mb-3 flex items-center gap-2.5 text-xs text-neutral-400">
          <span
            className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-indigo-500/25 border-t-indigo-400"
            aria-hidden
          />
          {loadingMessage}
        </p>
      ) : null}

      <div className="flex min-w-0 gap-2">
        {variant === "queryBar" ? (
          <InventorySearchAutocomplete
            slug={slug}
            filters={{ ...filters, q: input }}
            onChange={(next) => {
              if (next.q == null) return;
              setInput(next.q);
              if (!next.q.trim()) clearSearch();
            }}
            onPickSuggestion={applySuggestionName}
            onCommit={() => void send()}
            disabled={loading}
            placeholder='Sol Ring, or "cheap dragons"'
            inputId="inventory-card-search"
            aria-label="Search singles by name or in your own words"
            inputClassName="min-h-12 min-w-0 w-full flex-1 rounded-lg border-2 border-[var(--accent,#F2913D)] bg-neutral-950 px-3 py-2.5 text-base text-white shadow-[0_0_0_4px_var(--accent-glow,rgba(242,145,61,0.2))] placeholder:text-neutral-500 focus:outline-none focus:shadow-[0_0_0_5px_var(--accent-glow,rgba(242,145,61,0.35))] disabled:opacity-60"
          />
        ) : (
          <input
            value={input}
            onChange={(e) => {
              const next = e.target.value;
              setInput(next);
              if (!next.trim()) clearSearch();
            }}
            onKeyDown={(e) => e.key === "Enter" && void send()}
            disabled={loading}
            placeholder="Search inventory — e.g. mono green, Sol Ring, commanders under $5"
            className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-white placeholder:text-neutral-500 disabled:opacity-60"
          />
        )}
        <button
          type="button"
          disabled={loading}
          onClick={() => void send()}
          aria-label="Search"
          className={`flex shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 text-[var(--ink-900)] disabled:opacity-50 ${
            variant === "queryBar" ? "h-12 w-12" : "px-3 py-2 text-sm font-medium"
          }`}
        >
          {loading ? (
            <>
              <span
                className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white"
                aria-hidden
              />
              <span className="sr-only">Working…</span>
            </>
          ) : variant === "queryBar" ? (
            <span className="scale-125">
              <SpyglassIcon />
            </span>
          ) : (
            "Search"
          )}
        </button>
      </div>
      {variant==="queryBar"&&<details className="mt-2 text-sm text-neutral-100" onToggle={e=>onProfessorToggle?.(e.currentTarget.open)}><summary className="cursor-pointer text-orange-300">✧ Ask the Professor · strategy, account &amp; pickup</summary><AccountProfessor key={slug} slug={slug} shopResults={shopResultMemory(shopCards)} onSearch={(patch,asked)=>onApplyClerk({asked,browseFilterPatch:patch})}/></details>}
    </div>
  );
}
