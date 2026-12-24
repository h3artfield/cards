"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import type { WatchAction } from "@/lib/inventory/stock-notify-store";
import { stockNotifyPoolKey } from "@/lib/inventory/stock-notify-match";
import "./stock-watchlist.css";

type WatchCard = { name: string; status: "waiting" | "sent" | "off" };
type WatchData = { paused: boolean; cards: WatchCard[] };
export const watchChanged = "collection-watchlist-changed";

export function WatchButton({ active, toggle }: { active: boolean; toggle: () => void }) {
  return (
    <button
      className="watch-button"
      type="button"
      aria-expanded={active}
      aria-controls="stock-watchlist"
      onClick={toggle}
    >
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M6 10a6 6 0 0112 0c0 6 3 6 3 7H3c0-1 3-1 3-7ZM10 20q2 3 4 0M12 2v2" />
      </svg>
      Watchlist
    </button>
  );
}

export function StockWatchlist({ slug, close }: { slug: string; close: () => void }) {
  const [data, setData] = useState<WatchData | null>(null);
  const [query, filter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [message, tell] = useState("");
  const serial = useRef<symbol | null>(null);
  const sending = useRef(false);
  const send = useCallback(
    async (edit?: WatchAction) => {
      if (sending.current) return;
      const id = Symbol();
      serial.current = id;
      sending.current = !!edit;
      setBusy(true);
      fail("");
      tell("");
      try {
        const next = await apiFetch<WatchData>(
          "/api/store/" + encodeURIComponent(slug) + "/inventory/stock-notify",
          {
            cache: "no-store",
            ...(edit ? { method: "PATCH", body: JSON.stringify(edit) } : {}),
          }
        );
        if (id !== serial.current) return;
        setData(next);
        if (edit) {
          if (edit.action === "stop") tell("Alerts off for " + edit.name + ".");
          if (edit.action === "watch")
            tell(edit.name + " is on your watchlist." + (next.paused ? " Emails are paused." : ""));
          if (edit.action === "pause") tell("All restock emails paused. Your watchlist is saved.");
          if (edit.action === "resume") tell("Restock emails resumed for watched cards.");
          window.dispatchEvent(new Event(watchChanged));
        }
      } catch (e) {
        if (id === serial.current)
          fail(e instanceof Error ? e.message : "Could not update your watchlist.");
      } finally {
        if (id === serial.current) {
          sending.current = false;
          setBusy(false);
        }
      }
    },
    [slug]
  );
  useEffect(() => {
    const refresh = () => {
      void send();
    };
    const frame = requestAnimationFrame(refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener(watchChanged, refresh);
    return () => {
      serial.current = null;
      cancelAnimationFrame(frame);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(watchChanged, refresh);
    };
  }, [send]);
  const cards = data?.cards ?? [];
  const rows = cards.filter((c) => stockNotifyPoolKey(c.name).includes(stockNotifyPoolKey(query)));
  const waiting = cards.filter((c) => c.status === "waiting").length;
  return (
    <section id="stock-watchlist" className="watch-sheet" aria-label="Restock watchlist">
      <div className="watch-head">
        <div>
          <h2>Restock watchlist</h2>
          <p>One email when a card returns, across all printings. No copies are reserved.</p>
        </div>
        <button className="watch-close" type="button" aria-label="Close watchlist" onClick={close}>
          ×
        </button>
      </div>
      {data && (
        <>
          <div className="watch-settings">
            <div>
              <b>{data.paused ? "Restock emails paused" : "Restock emails on"}</b>
              <span>
                {waiting} waiting · {cards.filter((c) => c.status === "off").length} turned off
              </span>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void send({ action: data.paused ? "resume" : "pause" })}
            >
              {data.paused ? "Resume alerts" : "Pause all alerts"}
            </button>
          </div>
          {cards.length > 0 && (
            <input
              aria-label="Search watchlist"
              type="search"
              placeholder="Find a card in your watchlist"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
          )}
        </>
      )}
      <div role="status">{message || (!data && !error ? "Loading watchlist…" : "")}</div>
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" disabled={busy} onClick={() => void send()}>
            Retry
          </button>
        </p>
      )}
      {data && !rows.length && (
        <p className="watch-empty">
          {cards.length
            ? "No matching cards."
            : "Choose “Email me when it’s in” on a sold-out card to start watching."}
        </p>
      )}
      <ul>
        {rows.map((c) => (
          <li key={c.name}>
            <div>
              <b>{c.name}</b>
              <span>
                {c.status === "off"
                  ? "Off · skipped in future imports"
                  : c.status === "sent"
                  ? "Email sent"
                  : data?.paused
                  ? "Paused"
                  : "Waiting for stock"}
              </span>
            </div>
            <button
              type="button"
              disabled={busy}
              aria-label={(c.status === "off" ? "Watch again · " : "Turn off · ") + c.name}
              onClick={() => void send({ action: c.status === "off" ? "watch" : "stop", name: c.name })}
            >
              {c.status === "off" ? "Watch again" : "Turn off"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
