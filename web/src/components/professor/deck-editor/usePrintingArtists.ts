"use client";

import { useEffect, useMemo, useState } from "react";
import { imagePrintingId, PRINT_UUID } from "@/lib/deck-builder/artist-credit";
import { deckCommandersV1 } from "@/lib/professor-deck-editor/types-v1";
import type { EditableDeckV1 } from "@/lib/professor-deck-editor/types-v1";

// Per-tab public metadata cache, keyed only by Scryfall printing UUID. Never
// retain a user's deck or borrow another printing's artist by card name.
const publicCredits = new Map<string,string>();
export function rememberCredits(faces: Record<string,{scryfallId?:string; artist?:string}>) {
  for (const face of Object.values(faces)) {
    if (face.scryfallId && PRINT_UUID.test(face.scryfallId) && face.artist) {
      if (publicCredits.size >= 5000) publicCredits.clear();
      publicCredits.set(face.scryfallId.toLowerCase(), face.artist);
    }
  }
}

export function usePrintingArtists(
  deck: EditableDeckV1 | null, images?: Record<string,string>, enabled = true
) {
  const [loaded, setLoaded] = useState<Record<string,string>>({});
  const [failure, setFailure] = useState("");
  const [attempt, retry] = useState(0);
  const { artists, pending } = useMemo(() => {
    const names = new Map<string,string>();
    const missing = new Set<string>();
    if (enabled && deck) {
      for (const row of [...deckCommandersV1(deck), ...deck.cards]) {
        const id = row.printing?.scryfallId?.toLowerCase() ?? imagePrintingId(images?.[row.name]);
        if (!id || !PRINT_UUID.test(id)) continue;
        const credit = publicCredits.get(id) ?? row.printing?.artist ?? loaded[id];
        if (credit) names.set(row.name, credit);
        else if (credit === undefined) missing.add(id);
      }
    }
    return { artists:names, pending:[...missing].sort().slice(0,200).join(",") };
  }, [deck, enabled, images, loaded]);
  const slug = deck?.storeSlug;
  useEffect(() => {
    if (!slug || !pending) return;
    const controller = new AbortController();
    const ids = pending.split(",");
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/store/" + encodeURIComponent(slug) + "/professor/card-images", {
          method:"POST", headers:{"Content-Type":"application/json"}, signal:controller.signal,
          body:JSON.stringify({printingIds:ids}),
        });
        if (!res.ok) throw Error();
        const body = await res.json();
        if (!body.artists || typeof body.artists !== "object") throw Error();
        if (controller.signal.aborted) return;
        setLoaded(prev => ({...prev,...Object.fromEntries(ids.map(id=>[id,body.artists[id]??""]))}));
        setFailure("");
      } catch {
        if (!controller.signal.aborted) setFailure(pending);
      }
    },160);
    return () => {window.clearTimeout(timer);controller.abort()};
  },[slug,pending,attempt]);
  return {artists, loading:!!pending && failure!==pending, failed:!!pending && failure===pending,
    retry:()=>{setFailure("");retry(n=>n+1)}};
}
