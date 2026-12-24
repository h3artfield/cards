"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MarketingShell } from "@/components/marketing/MarketingShell";
import { deckBuildSignInHref } from "@/lib/store-inventory/deck-build-auth";

type Shop = {slug:string;name:string};

export default function PlayersPage() {
  const [shops, setShops] = useState<Shop[]>();
  const [error, setError] = useState(false);
  const [retry, tryAgain] = useState(0);
  const [query, search] = useState("");
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/stores",{signal:controller.signal,cache:"no-store"})
      .then(async response=>{
        if(!response.ok)throw new Error();
        const {stores}=await response.json();
        if(!Array.isArray(stores))throw new Error();
        if(!controller.signal.aborted)setShops(stores);
      })
      .catch(()=>{if(!controller.signal.aborted)setError(true)});
    return ()=>controller.abort();
  },[retry]);
  const results = shops?.filter(shop=>shop.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <MarketingShell>
    <section className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-2 md:py-20">
      <div className="order-last md:order-first relative isolate overflow-hidden rounded-3xl bg-slate-950 px-7 pt-36 pb-9 text-white shadow-xl sm:p-10 sm:pt-56"
        style={{backgroundImage:"linear-gradient(0deg,#081622 6%,#0d2031ee 44%,#0a203000 94%),url('/professor/ink/miirym.webp')",backgroundPosition:"60% top",backgroundSize:"cover"}}>
        <p className="font-semibold text-emerald-200">Deck Fit</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight">Keep the part you love.</h1>
        <p className="mt-4 max-w-md leading-relaxed text-slate-200">Choose a theme, protect your favorites and compare one swap at a time. See what each card brings to the deck and what you’d lose by cutting it.</p>
      </div>
      <div className="my-auto p-3 sm:p-6">
        <h2 className="text-3xl font-bold tracking-tight text-slate-950">Player login</h2>
        <p className="mt-3 text-slate-600">Choose the shop where you keep your decks and binder. You’ll sign in with your player account.</p>
        <div className="mt-6 space-y-3 text-slate-800" aria-live="polite">
          {error?<p>Couldn’t load shops. <button className="underline" onClick={()=>{setError(false);tryAgain(n=>n+1)}}>Try again</button></p>:
            !shops?<p>Loading shops…</p>:!shops.length?<p>No participating shops are available yet.</p>:<>
              {shops.length>4&&<input className="w-full rounded-lg border border-slate-300 p-3" aria-label="Find your shop" placeholder="Find your shop" value={query} onChange={e=>search(e.target.value)}/>}
              {!results?.length&&<p>No matching shops. Try another name.</p>}
              {results?.map(shop=>{
                const path="/s/"+encodeURIComponent(shop.slug)+"/collection?view=decks";
                return <Link key={shop.slug} prefetch={false} className="flex items-center justify-between gap-3 rounded-xl border border-orange-300 bg-orange-300 px-5 py-4 font-semibold text-slate-950 shadow-sm hover:bg-orange-200"
                  href={deckBuildSignInHref(shop.slug,path)}>{shop.name}<span aria-hidden>→</span></Link>
              })}
            </>}
        </div>
        <p className="mt-6 text-sm text-slate-600">Running a shop? <Link href="/login" className="font-semibold underline underline-offset-4">Store login</Link></p>
      </div>
    </section>
  </MarketingShell>
}
