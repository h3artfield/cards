"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEmbedViewport } from "@/lib/store-inventory/singles-embed-bridge";
import type { CartLine } from "@/lib/store-inventory/cart";
import type { ProfessorDeckInventoryEntryV43 as Stock } from "@/lib/deck-synthesis/professor-brew-inventory-match-v4-3-v1";
import { inventoryImageProxyPath } from "@/lib/inventory/image-url";
import { OracleExplain } from "@/components/professor/OracleExplain";
import type { InventoryCardDetailData as Detail } from "./InventoryCardDetail";
import "./shop-printing.css";

export type PrintingStock = Record<string, Stock>;
type Copy = Pick<
  CartLine,
  | "inventoryItemId"
  | "name"
  | "setName"
  | "setCode"
  | "collectorNumber"
  | "condition"
  | "finish"
  | "unitPrice"
  | "maxQuantity"
  | "onlineQty"
>;
function money(value: number) {
  return "$" + value.toFixed(2);
}
function edition(c: Copy) {
  return (
    [c.setCode?.toUpperCase() || c.setName, c.collectorNumber && "#" + c.collectorNumber]
      .filter(Boolean)
      .join(" ") || "Shop copy"
  );
}
export function printLabel(c: Copy) {
  return [
    c.setName,
    c.setCode?.toUpperCase() !== c.setName?.toUpperCase() && c.setCode?.toUpperCase(),
    c.collectorNumber && "#" + c.collectorNumber,
    c.condition,
    c.finish && !c.condition?.toLowerCase().includes(c.finish.toLowerCase()) && c.finish,
  ]
    .filter(Boolean)
    .join(" · ");
}
function Photo({ slug, copy }: { slug: string; copy: Copy }) {
  const [failed, fail] = useState(false);
  if (failed)
    return (
      <span className="sp-unavailable" aria-label="Printing image unavailable">
        <b>{edition(copy)}</b>No image
      </span>
    );
  // Always ask for this shop item. A named-card image could show a different printing.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      loading="lazy"
      src={inventoryImageProxyPath(slug, copy.inventoryItemId)}
      alt={copy.name + " · " + edition(copy)}
      onError={() => fail(true)}
    />
  );
}
function Thumb({
  slug,
  copy,
  inspect,
  selected,
}: {
  slug: string;
  copy: Copy;
  inspect: () => void;
  selected?: boolean;
}) {
  const [anchor, place] = useState<DOMRect>();
  const frame = useEmbedViewport();
  const popup = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = popup.current;
    if (!anchor || !node) return;
    const hide = () => place(undefined);
    node.showPopover?.();
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [anchor]);
  const h = frame?.height ?? (anchor ? window.innerHeight : 0),
    origin = frame?.top ?? 0;
  const w = anchor
    ? Math.max(0, Math.min(288, (h - 78) * 0.71, Math.max(anchor.left, innerWidth - anchor.right) - 30))
    : 0;
  return (
    <button
      type="button"
      className="sp-thumb"
      aria-haspopup={selected === undefined ? "dialog" : undefined}
      aria-label={
        "Inspect " + copy.name + " · " + edition(copy) + (copy.condition ? " · " + copy.condition : "")
      }
      aria-pressed={selected}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") place(e.currentTarget.getBoundingClientRect());
      }}
      onPointerLeave={() => place(undefined)}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) place(e.currentTarget.getBoundingClientRect());
      }}
      onBlur={() => place(undefined)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && anchor) place(undefined);
      }}
      onClick={(e) => {
        e.stopPropagation();
        place(undefined);
        inspect();
      }}
    >
      <Photo slug={slug} copy={copy} />
      {anchor && w > 105 && (
        <span
          aria-hidden
          ref={popup}
          className="sp-zoom"
          popover="manual"
          style={{
            width: w,
            left: anchor.left >= w + 16 ? anchor.left - w - 12 : anchor.right + 12,
            top:
              origin +
              Math.max(9, Math.min(h - w * 1.4 - 52, anchor.top - origin + anchor.height / 2 - w * 0.7)),
          }}
        >
          <Photo slug={slug} copy={copy} />
          <b>
            {edition(copy)} · {money(copy.unitPrice)}
          </b>
        </span>
      )}
    </button>
  );
}

function variants(line: CartLine, stock?: Stock): Copy[] {
  const copies: Copy[] = [line];
  const seen = new Set([line.inventoryItemId]);
  for (const other of stock?.shelfCopies ?? []) {
    if (
      !other.cartEligible ||
      !other.inventoryItemId ||
      seen.has(other.inventoryItemId) ||
      other.quantity < 1 ||
      !other.listPrice ||
      other.listPrice <= 0
    )
      continue;
    seen.add(other.inventoryItemId);
    copies.push({ ...other, name: line.name, unitPrice: other.listPrice, maxQuantity: other.quantity });
  }
  return copies;
}
export function ShopPrinting({ slug, line, stock }: { slug: string; line: CartLine; stock?: Stock }) {
  const [open, show] = useState(false);
  const copies = variants(line, stock);
  return (
    <>
      <div className="sp-preview">
        <Thumb slug={slug} copy={line} inspect={() => show(true)} />
        {copies.length > 1 && <span aria-hidden>+{copies.length - 1}</span>}
      </div>
      {open &&
        createPortal(
          <Inspector slug={slug} line={line} stock={stock} close={() => show(false)} />,
          document.body,
        )}
    </>
  );
}
function Inspector({
  slug,
  line,
  stock,
  close,
}: {
  slug: string;
  line: CartLine;
  stock?: Stock;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useEmbedViewport();
  const [more, load] = useState<Stock>();
  const [id, choose] = useState(line.inventoryItemId);
  const all = variants(line, stock ?? more);
  const copy = all.find((c) => c.inventoryItemId === id) ?? line;
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    if (stock || (line.gameKey && line.gameKey !== "magic")) return;
    const ctl = new AbortController();
    fetch("/api/store/" + encodeURIComponent(slug) + "/professor/brew/inventory-match", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cardNames: [line.name] }),
      signal: ctl.signal,
    })
      .then(async (r) => {
        if (r.ok) {
          const data = await r.json();
          if (!ctl.signal.aborted) load(data.inventoryByName?.[line.name]);
        }
      })
      .catch(() => {});
    return () => ctl.abort();
  }, [slug, line.name, line.gameKey, stock]);
  return (
    <dialog
      ref={dialog}
      className="sp-dialog"
      aria-label={line.name + " printing details"}
      style={
        frame
          ? {
              top: frame.top + frame.height / 2,
              bottom: "auto",
              marginBlock: 0,
              transform: "translateY(-50%)",
              maxHeight: frame.height - 20,
            }
          : undefined
      }
      onCancel={(e) => e.stopPropagation()}
      onClose={(e) => {
        e.stopPropagation();
        if (!e.currentTarget.open) close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) dialog.current?.close();
      }}
    >
      <article>
        <header>
          <div>
            <small>
              {copy.inventoryItemId === line.inventoryItemId
                ? "Selected shop copy"
                : "Comparing another copy"}
            </small>
            <h2>{copy.name}</h2>
          </div>
          <button type="button" aria-label="Close printing details" onClick={() => dialog.current?.close()}>
            ×
          </button>
        </header>
        <Facts
          key={copy.inventoryItemId}
          slug={slug}
          copy={copy}
          magic={line.gameKey === "magic" || !line.gameKey}
        />
        {all.length > 1 && (
          <section className="sp-options">
            <h3>Compare shop copies</h3>
            <p>Inspecting another copy leaves your cart unchanged.</p>
            <div>
              {all.map((c, i) => (
                <div key={c.inventoryItemId}>
                  <Thumb
                    slug={slug}
                    copy={c}
                    selected={c === copy}
                    inspect={() => choose(c.inventoryItemId)}
                  />
                  <b>{edition(c)}</b>
                  <span>
                    {[
                      c.condition,
                      c.finish && !c.condition?.toLowerCase().includes(c.finish.toLowerCase()) && c.finish,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span>
                    {money(c.unitPrice)}
                    {i === 0 ? " · Selected" : ""}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </article>
    </dialog>
  );
}
function Facts({ slug, copy, magic }: { slug: string; copy: Copy; magic: boolean }) {
  const [info, set] = useState<Detail | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    fetch(
      "/api/store/" +
        encodeURIComponent(slug) +
        "/inventory/card?itemId=" +
        encodeURIComponent(copy.inventoryItemId),
      { cache: "no-store", signal: ctl.signal },
    )
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data = await res.json();
        if (data.inventoryItemId !== copy.inventoryItemId) throw Error();
        if (!ctl.signal.aborted) set(data);
      })
      .catch(() => {
        if (!ctl.signal.aborted) set(null);
      });
    return () => ctl.abort();
  }, [slug, copy.inventoryItemId, attempt]);
  const number = info?.collectorNumber || copy.collectorNumber;
  const condition = info?.condition || copy.condition;
  const finish = info?.finishLabel || copy.finish;
  const setName = info?.setName || copy.setName;
  const identity = [
    setName,
    copy.setCode?.toUpperCase() !== setName?.toUpperCase() && copy.setCode?.toUpperCase(),
    number && "#" + number,
  ]
    .filter(Boolean)
    .join(" · ");
  const pt = info?.power && info.toughness ? info.power + "/" + info.toughness : "";
  return (
    <div className="sp-facts">
      <div className="sp-art">
        <Photo slug={slug} copy={copy} />
        {magic && <OracleExplain image slug={slug} name={copy.name} />}
      </div>
      <div>
        <div className="sp-price">
          <b>{money(copy.unitPrice)}</b> per copy
        </div>
        <h3>{identity || "Edition unconfirmed"}</h3>
        <p>
          {[
            condition,
            finish && !condition?.toLowerCase().includes(finish.toLowerCase()) && finish,
            info?.rarity,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p>
          {Math.min(copy.maxQuantity, info?.qty ?? copy.maxQuantity)} in stock
          {copy.onlineQty === 0 ? " · Pickup only" : ""}
        </p>
        {info === undefined ? (
          <p role="status">Reading this printing…</p>
        ) : !info ? (
          <p role="status">
            Card data unavailable.{" "}
            <button
              type="button"
              onClick={() => {
                set(undefined);
                retry((n) => n + 1);
              }}
            >
              Retry
            </button>
          </p>
        ) : (
          <>
            <h3>{[info.typeLine, info.manaCost, pt].filter(Boolean).join(" · ")}</h3>
            {info.oracleText &&
              (magic ? (
                <OracleExplain slug={slug} name={copy.name} text={info.oracleText} />
              ) : (
                <p>{info.oracleText}</p>
              ))}
            {info.artist && <p>Art by {info.artist}</p>}
            {info.tcgMarketPrice != null && <p>Market reference {money(info.tcgMarketPrice)}</p>}
          </>
        )}
      </div>
    </div>
  );
}
