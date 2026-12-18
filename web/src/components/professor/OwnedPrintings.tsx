"use client";
import { useLayoutEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { collectionCardQuantity, type OwnedPrinting } from "@/lib/collection/owned-index";
import { scryfallPrintingImageUrl } from "@/lib/deck-synthesis/professor-brew-scryfall-images-v1";
import "./owned-printings.css";
import { OracleReader, OracleExplain } from "./OracleExplain";

function describe(card: OwnedPrinting) {
  return [
    card.setName || "Set unconfirmed",
    card.cardNumber && "#" + card.cardNumber,
    card.detailsChosen && card.conditionEstimate,
    card.detailsChosen && { foil: "Foil", nonfoil: "Nonfoil", etched: "Etched" }[card.finish ?? "nonfoil"],
  ]
    .filter(Boolean)
    .join(" · ");
}
function PrintingFace({ card, slug }: { card: OwnedPrinting; slug?: string }) {
  const id = card.scryfallId;
  const scan =
    card.frontImageUrl &&
    !card.frontImageUrl.includes("00000000-0000-0000-0000-000000000000") &&
    !card.frontImageUrl.includes("/cards/named?")
      ? card.frontImageUrl
      : undefined;
  const src = scan || (id ? scryfallPrintingImageUrl(id) : "");
  const [failed, fail] = useState(false);
  return (
    <div className="op-face">
      {!src || failed ? (
        <p>
          {card.displayName}
          <small>Printing image unavailable</small>
        </p>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          alt={card.displayName}
          src={src}
          referrerPolicy="no-referrer"
          onError={(e) => {
            const fallback = id && scryfallPrintingImageUrl(id);
            if (fallback && e.currentTarget.getAttribute("src") !== fallback) e.currentTarget.src = fallback;
            else fail(true);
          }}
        />
      )}
      {slug && (
        <OracleExplain
          image={!!src && !failed}
          slug={slug}
          name={card.displayName}
          oracleId={card.oracleId}
        />
      )}
    </div>
  );
}

export function OwnedPrintings({
  children,
  className,
  prints,
  slug,
  summary,
}: {
  children: ReactNode;
  className: string;
  prints: OwnedPrinting[];
  slug?: string;
  summary: string;
}) {
  const [mode, setMode] = useState<"hover" | "pinned" | null>(null),
    [query, search] = useState(""),
    [selected, pick] = useState(0),
    [zoom, expand] = useState(false);
  const panel = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    timer = useRef<number>(undefined),
    id = useId();
  const items = useMemo(
    () =>
      mode
        ? prints.filter((p) =>
            (p.displayName + " " + describe(p)).toLowerCase().includes(query.toLowerCase().trim()),
          )
        : [],
    [prints, mode, query],
  );
  const current = items[selected] ?? items[0];
  function hold() {
    window.clearTimeout(timer.current);
  }
  function defer() {
    hold();
    timer.current = window.setTimeout(() => setMode((v) => (v === "hover" ? null : v)), 230);
  }
  function close(focus = false) {
    hold();
    setMode(null);
    if (focus) trigger.current?.focus({ preventScroll: true });
  }
  function open(next: "hover" | "pinned") {
    hold();
    if (!mode) {
      search("");
      pick(0);
      expand(false);
    }
    setMode(next);
  }
  useLayoutEffect(() => {
    if (!mode) return;
    const target = trigger.current,
      box = panel.current;
    if (!target || !box) return;
    const fit = () => {
      const rect = target.getBoundingClientRect(),
        w = window.innerWidth,
        h = window.innerHeight;
      const pad = 10,
        space = Math.max(rect.top - pad, h - rect.bottom - pad);
      const sideBySide = w > 860 && space < 300;
      let width = Math.min(590, w - pad * 2),
        height = Math.min(w <= 620 ? 620 : 466, h - pad * 2);
      const clamp = (n: number, maximum: number) => Math.max(pad, Math.min(n, maximum - pad));
      let top = clamp(rect.top + (rect.height - height) / 2, h - height),
        left = clamp(rect.x, w - width);
      if (w <= 620) {
        left = pad;
        top = Math.max(pad, h - height - pad);
      } else if (sideBySide) {
        const right = w - rect.right > rect.left;
        width = Math.min(width, Math.max(340, (right ? w - rect.right : rect.left) - pad * 2));
        left = clamp(right ? rect.right + 6 : rect.left - width - 6, w - width);
      } else {
        height = Math.min(height, Math.max(265, space - 6));
        top = clamp(rect.top > h - rect.bottom ? rect.top - height - 6 : rect.bottom + 6, h - height);
      }
      Object.assign(box.style, {
        top: top + "px",
        left: left + "px",
        width: width + "px",
        height: height + "px",
      });
    };
    const outside = (ev: Event) => {
      if (ev.target instanceof Node && !target.contains(ev.target) && !box.contains(ev.target)) setMode(null);
    };
    const escape = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setMode(null);
        target.focus({ preventScroll: true });
      }
    };
    fit();
    if (mode === "pinned" && !box.contains(document.activeElement)) box.focus({ preventScroll: true });
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [mode]);
  return (
    <OracleReader>
      <button
        type="button"
        ref={trigger}
        className={className + " op-trigger"}
        aria-label={summary + ". Show owned printings"}
        aria-expanded={!!mode}
        aria-controls={mode ? id : undefined}
        aria-haspopup="dialog"
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse" && !mode && !document.querySelector('.op-panel[data-pinned="true"]'))
            open("hover");
          else hold();
        }}
        onPointerLeave={defer}
        onClick={() => (mode === "pinned" ? close() : open("pinned"))}
      >
        {children}
      </button>
      {mode &&
        createPortal(
          <div
            ref={panel}
            id={id}
            className="op-panel"
            data-pinned={mode === "pinned"}
            role="dialog"
            tabIndex={-1}
            aria-label="Owned printings"
            onPointerEnter={hold}
            onPointerLeave={defer}
            onFocus={(e) => {
              if (e.currentTarget !== e.target && mode === "hover") open("pinned");
            }}
          >
            <header>
              <div>
                <b>Owned printings</b>
                <small>
                  {summary} · {prints.length} binder {prints.length === 1 ? "entry" : "entries"}
                </small>
              </div>
              <button type="button" aria-label="Close owned printings" onClick={() => close(true)}>
                ×
              </button>
            </header>
            {prints.length > 0 ? (
              <div className="op-body" data-zoom={zoom && !!current}>
                <div className="op-list">
                  <input
                    type="search"
                    aria-label="Filter owned printings"
                    value={query}
                    placeholder="Card, set, finish…"
                    onChange={(e) => {
                      search(e.target.value);
                      pick(0);
                    }}
                  />
                  <div>
                    {items.map((p, i) => (
                      <button
                        type="button"
                        key={i}
                        aria-pressed={p === current}
                        onPointerEnter={(e) => {
                          if (e.pointerType === "mouse") pick(i);
                        }}
                        onFocus={() => pick(i)}
                        onClick={() => {
                          pick(i);
                          expand(true);
                        }}
                      >
                        <strong>{collectionCardQuantity(p)}×</strong>
                        <span>
                          {p.displayName}
                          <small>{describe(p)}</small>
                        </span>
                      </button>
                    ))}
                    {!items.length && <p>No matching printings.</p>}
                  </div>
                </div>
                {current && (
                  <aside>
                    <button type="button" onClick={() => expand(false)}>
                      ← All printings
                    </button>
                    <PrintingFace
                      slug={slug}
                      key={current.scryfallId || current.frontImageUrl || current.displayName}
                      card={current}
                    />
                    <small>{describe(current)}</small>
                  </aside>
                )}
              </div>
            ) : (
              <p>No copies of this deck’s cards in your binder yet.</p>
            )}
            <footer>
              <small>Includes spare copies. Deck totals count only the copies needed.</small>
              {slug && <a href={"/s/" + encodeURIComponent(slug) + "/collection"}>Open binder ↗</a>}
            </footer>
          </div>,
          document.body,
        )}
    </OracleReader>
  );
}
