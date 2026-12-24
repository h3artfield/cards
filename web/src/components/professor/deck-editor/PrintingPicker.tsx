"use client";
import { usePrintingArtistControls } from "@/components/collection/PrintingArtistControls";
import { OracleExplain } from "../OracleExplain";

import { useEffect, useState } from "react";
import type { DeckCardPrintingV1 } from "@/lib/professor-deck-editor/types-v1";
import type { ProfessorDeckShelfCopyV43 } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";

type ListedPrinting = DeckCardPrintingV1 & { inStock: boolean };

/**
 * Every paper printing of one card.
 *
 * The shop's copies are marked. Choosing one saves it on the deck card.
 * Choosing "Shop default" clears that choice so the shelf copy, or an English
 * printing when we do not have it, is used again.
 */
export function PrintingPicker({
  slug,
  cardName,
  shelfCopies,
  selectedId,
  onSelect,
  onClear,
}: {
  slug: string;
  cardName: string;
  shelfCopies: readonly ProfessorDeckShelfCopyV43[];
  selectedId?: string | null;
  onSelect: (printing: DeckCardPrintingV1) => void;
  onClear: () => void;
}) {
  const [printings, setPrintings] = useState<ListedPrinting[] | null>(null);
  const {controls,matches} = usePrintingArtistControls(printings ?? [], "In stock first");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const stocked = new Set(
      shelfCopies.map((copy) => copy.scryfallId).filter((id): id is string => Boolean(id)),
    );
    void fetch(
      `/api/store/${encodeURIComponent(slug)}/professor/printings?name=${encodeURIComponent(cardName)}`,
    )
      .then(async (res) => {
        if (!res.ok) throw new Error("Could not load printings");
        const data = (await res.json()) as {
          printings?: Array<{
            scryfallId: string;
            artist?: string;
            setCode: string;
            setName?: string;
            collectorNumber: string;
            language: string;
            imageNormal: string;
          }>;
        };
        if (cancelled) return;
        const rows = (data.printings ?? [])
          .filter((row) => row.imageNormal && row.scryfallId)
          .map((row) => ({ ...row, inStock: stocked.has(row.scryfallId) }));
        rows.sort((a, b) => Number(b.inStock) - Number(a.inStock) || Number(b.language === "en") - Number(a.language === "en"));
        setPrintings(rows);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load printings.");
      });
    return () => {
      cancelled = true;
    };
  }, [slug, cardName, shelfCopies.map((copy) => copy.scryfallId).join("|")]);

  if (error) return <p className="px-2.5 py-1.5 text-[11px] text-[#f0a8a0]">{error}</p>;
  if (!printings) return <p className="professor-mtg-muted px-2.5 py-1.5 text-[11px]">Loading printings…</p>;

  return (
    <div>
      <button type="button" className="professor-mtg-pop-item text-xs" onClick={onClear}>
        Shop default
      </button>
      {controls}
      <div className="grid max-h-[28rem] grid-cols-2 gap-2 overflow-y-auto p-2">
        {matches.map((printing) => {
          const selected = selectedId === printing.scryfallId;
          const label = `${printing.setCode.toUpperCase()} #${printing.collectorNumber}${
            printing.language && printing.language !== "en" ? ` · ${printing.language}` : ""
          }`;
          return (
            <div key={printing.scryfallId} className="oracle-plate">
            <button
              type="button"
              className={`w-full rounded p-1 text-left ${
                selected ? "bg-[rgba(224,180,76,0.16)] ring-2 ring-[var(--accent)]" : "hover:bg-[rgba(224,180,76,0.08)]"
              }`}
              aria-pressed={selected}
              aria-label={label + (printing.artist ? " · Art by " + printing.artist : "")}
              onClick={() => onSelect(printing)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={printing.imageNormal}
                alt=""
                className="aspect-[5/7] w-full rounded-[4.5%] object-cover shadow-md"
              />
              <span className="mt-1 block truncate text-[11px] leading-tight">{label}</span>
              {printing.artist && <span className="mt-1 block text-[11px] leading-tight">Art by {printing.artist}</span>}
              {printing.inStock ? (
                <span className="block text-[10px] text-[var(--ok)]">In stock</span>
              ) : null}
            </button>
            <div className="oracle-frame">
              <OracleExplain slug={slug} name={cardName} image />
            </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
