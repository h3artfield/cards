"use client";

import { useMemo, useState } from "react";
import { compareArtists, searchCredit } from "@/lib/deck-builder/artist-credit";

/** Keep the picker’s original in-stock/newest priority when artist order is off. */
export function usePrintingArtistControls<T extends {artist?:string}>(rows:readonly T[], defaultLabel:string) {
  const [order, setOrder] = useState("default");
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const result = rows.filter(row => !query.trim() || searchCredit(row.artist,query));
    if (order === "artist") result.sort((a,b)=>compareArtists(a.artist,b.artist));
    return result;
  }, [rows, order, query]);
  const controls = rows.length>1 && rows.some(row=>row.artist) && (
    <div className="my-2 flex flex-wrap items-center gap-2 text-xs">
      <select aria-label="Sort printings" className="min-h-9 rounded-md border border-neutral-600 bg-[var(--ink-900)] px-2 text-[var(--text)]"
        value={order} onChange={event=>setOrder(event.target.value)}>
        <option value="default">{defaultLabel}</option>
        <option value="artist">Artist A–Z</option>
      </select>
      <input aria-label="Filter printings by artist" type="search" placeholder="Find artist…"
        className="min-h-9 min-w-0 flex-1 basis-28 rounded-md border border-neutral-600 bg-[var(--ink-900)] px-2 text-[var(--text)]"
        value={query} onChange={event=>setQuery(event.target.value)} />
      {query.trim()&&<span role="status">{matches.length} of {rows.length}</span>}
    </div>
  );
  return {matches: controls?matches:rows, controls};
}
