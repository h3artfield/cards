"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  SemanticMapCardDetail,
  SemanticMapClusterSummary,
  SemanticMapCompareResult,
  SemanticMapFilters,
  SemanticMapInventoryOverlay,
  SemanticMapManifest,
  SemanticMapPoint,
} from "@/lib/semantic-visualization/types";
import { DEFAULT_SEMANTIC_MAP_FILTERS, filterSemanticMapPoints, rankBySemanticNeighborLimit } from "@/lib/semantic-visualization/filters-v1";
import { deckLinks, mapDeckPoints, readMapDeck, type DeckMapCard } from "@/lib/semantic-visualization/deck-links";
import {stories} from "@/lib/semantic-visualization/route-finder";
import { SemanticMapCanvas3D } from "./SemanticMapCanvas3D";
import { SemanticMapCanvas2D } from "./SemanticMapCanvas2D";
import { SemanticMapFiltersPanel } from "./SemanticMapFiltersPanel";
import { SemanticMapDetailPanel } from "./SemanticMapDetailPanel";

export type VisualizationMode = "3d" | "2d" | "neighborhood";

type Payload = {
  manifest: SemanticMapManifest;
  points: SemanticMapPoint[];
  inventoryOverlay: Record<string, SemanticMapInventoryOverlay>;
};

function selectedDeckLink(
  visibleDeck: SemanticMapPoint[],
  deckPoints: Map<string, SemanticMapPoint>,
  links: ReturnType<typeof deckLinks>,
  selectedOracleId: string | null,
) {
  if (!selectedOracleId) return null;
  const visible = new Set(visibleDeck.map((p) => p.oracleId));
  for (const link of links) {
    const from = deckPoints.get(link.from);
    const to = deckPoints.get(link.to);
    if (!from || !to || !visible.has(from.oracleId) || !visible.has(to.oracleId)) continue;
    const other = selectedOracleId === from.oracleId ? to : selectedOracleId === to.oracleId ? from : null;
    if (other) return { link, other, from, to };
  }
  return null;
}

export function SemanticMapApp({ slug }: { slug: string }) {
  const [deck, setDeck] = useState<DeckMapCard[] | null>(null);
  const [pose,resetPose]=useState(0);
  const [playIndex,play]=useState(0);
  const [deckOnly, setDeckOnly] = useState(false);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [clusters, setClusters] = useState<SemanticMapClusterSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<SemanticMapFilters>(DEFAULT_SEMANTIC_MAP_FILTERS);
  const [mode, setMode] = useState<VisualizationMode>("3d");
  const [selectedOracleId, setSelectedOracleId] = useState<string | null>(null);
  const [hoverOracleId, setHoverOracleId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SemanticMapCardDetail | null>(null);
  const [compare, setCompare] = useState<SemanticMapCompareResult | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SemanticMapPoint[]>([]);
  const [flyTarget, setFlyTarget] = useState<string | null>(null);
  const [showEdges, setShowEdges] = useState({
    semanticNeighbors: true,
    sharedActions: false,
    zoneFlow: false,
    grantedAbility: false,
  });
  const [neighborMap, setNeighborMap] = useState<Map<string, Array<{ oracleId: string; distance: number }>>>(
    new Map(),
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const snapshot = readMapDeck(slug);
        setDeck(snapshot);
        setDeckOnly(false);
        if (snapshot) setMode("3d");
        const [dataRes, clusterRes] = await Promise.all([
          fetch(`/api/store/${slug}/semantic-map/data`),
          fetch(`/api/store/${slug}/semantic-map/clusters`),
        ]);
        if (!dataRes.ok) {
          const body = (await dataRes.json()) as { error?: string };
          throw new Error(body.error ?? "Failed to load semantic map");
        }
        const data = (await dataRes.json()) as Payload;
        if (cancelled) return;
        setPayload(data);
        if (!cancelled && clusterRes.ok) {
          const clusterBody = (await clusterRes.json()) as { clusters: SemanticMapClusterSummary[] };
          if (!cancelled) setClusters(clusterBody.clusters ?? []);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const inventoryMap = useMemo(() => {
    if (!payload) return new Map<string, SemanticMapInventoryOverlay>();
    return new Map(Object.entries(payload.inventoryOverlay));
  }, [payload]);

  const commanderColors = useMemo(() => {
    if (!filters.commanderOracleId || !payload) return undefined;
    const cmd = payload.points.find((p) => p.oracleId === filters.commanderOracleId);
    return cmd?.colorIdentity;
  }, [filters.commanderOracleId, payload]);

  const centerCommanderColors = useMemo(() => {
    if (!filters.centerCommanderOracleId || !payload) return undefined;
    const cmd = payload.points.find((p) => p.oracleId === filters.centerCommanderOracleId);
    return cmd?.colorIdentity;
  }, [filters.centerCommanderOracleId, payload]);

  const deckPoints = useMemo(() => deck?.length && payload
    ? mapDeckPoints(deck, payload.points) : new Map<string, SemanticMapPoint>(), [deck, payload]);
  const deckIds = useMemo(() => new Set([...deckPoints.values()].map((p) => p.oracleId)), [deckPoints]);
  const links = useMemo(() => deckLinks(deck ?? []), [deck]);
  const highlightIds = useMemo(() => [
    ...deckIds, filters.commanderOracleId, filters.centerCommanderOracleId,
  ].filter((id): id is string => !!id), [deckIds, filters.commanderOracleId, filters.centerCommanderOracleId]);

  const filteredPoints = useMemo(() => {
    if (!payload) return [];
    let points = filterSemanticMapPoints(
      payload.points,
      filters,
      inventoryMap,
      commanderColors ?? centerCommanderColors,
    );

    if (filters.centerCommanderOracleId && filters.neighborLimit && neighborMap.has(filters.centerCommanderOracleId)) {
      points = rankBySemanticNeighborLimit(
        points,
        filters.centerCommanderOracleId,
        neighborMap,
        filters.neighborLimit,
      );
    }

    if (mode === "neighborhood" && selectedOracleId && neighborMap.has(selectedOracleId)) {
      points = rankBySemanticNeighborLimit(points, selectedOracleId, neighborMap, 100);
    }

    return deckOnly && deckIds.size ? points.filter((p) => deckIds.has(p.oracleId)) : points;
  }, [payload, filters, inventoryMap, commanderColors, centerCommanderColors, neighborMap, mode, selectedOracleId, deckOnly, deckIds]);

  const neighborhood=mode==="neighborhood"&&selectedOracleId&&detail?.oracleId===selectedOracleId?detail.localProjection:null;
  const plotted=useMemo(()=>{
    if(!neighborhood||!filteredPoints.some(p=>p.oracleId===selectedOracleId))return filteredPoints;
    const scale=4/Math.max(.001,...Object.values(neighborhood.offsets).map(v=>Math.hypot(...v)));
    return filteredPoints.flatMap(p=>{
      const offset=p.oracleId===selectedOracleId?[0,0,0]:neighborhood.offsets[p.oracleId];
      if(!offset)return [];
      const [x,y,z]=offset.map(v=>v*scale);
      return [{...p,x,y,z}];
    });
  },[neighborhood,filteredPoints,selectedOracleId]);
  const visibleDeck = useMemo(() => plotted.filter((p) => deckIds.has(p.oracleId))
    .sort((a, b) => a.name.localeCompare(b.name)), [plotted, deckIds]);
  const plays=useMemo(()=>stories(deck??[],links,null,deck?.filter(c=>c.isCommander).map(c=>c.name)),[deck,links]);
  const active=deckOnly&&mode==="3d"?plays[playIndex]:null;
  const route=useMemo(()=>active?.names.map(n=>deckPoints.get(n)).filter((p):p is SemanticMapPoint=>!!p&&visibleDeck.some(v=>v.oracleId===p.oracleId))??[],[active,deckPoints,visibleDeck]);
  const linked = selectedDeckLink(visibleDeck, deckPoints, links, selectedOracleId);

  const loadDetail = useCallback(
    async (oracleId: string) => {
      const res = await fetch(`/api/store/${slug}/semantic-map/card/${oracleId}`);
      if (!res.ok) return;
      const body = (await res.json()) as SemanticMapCardDetail;
      setDetail(body);
      setNeighborMap((prev) => {
        const next = new Map(prev);
        next.set(oracleId, body.neighbors.map((n) => ({ oracleId: n.oracleId, distance: n.distance })));
        return next;
      });
    },
    [slug],
  );

  const selectCard = useCallback(
    async (oracleId: string, fly = true) => {
      setSelectedOracleId(oracleId);
      if (fly) setFlyTarget(oracleId);
      await loadDetail(oracleId);
    },
    [loadDetail],
  );

  useEffect(() => {
    if (searchQuery.trim().length < 2) return;
    const controller = new AbortController();
    const t = setTimeout(async () => {
      const res = await fetch(
        `/api/store/${slug}/semantic-map/search?q=${encodeURIComponent(searchQuery)}&limit=12`,
        { signal: controller.signal },
      ).catch(() => null);
      if (!res?.ok) return;
      const body = (await res.json().catch(() => null)) as { results: SemanticMapPoint[] } | null;
      if (!controller.signal.aborted) setSearchResults(body?.results ?? []);
    }, 200);
    return () => { clearTimeout(t); controller.abort(); };
  }, [searchQuery, slug]);

  const runCompare = useCallback(async () => {
    if (!filters.compareA || !filters.compareB) return;
    const res = await fetch(
      `/api/store/${slug}/semantic-map/compare?a=${encodeURIComponent(filters.compareA)}&b=${encodeURIComponent(filters.compareB)}`,
    );
    if (!res.ok) return;
    setSelectedOracleId(null);setDetail(null);
    setCompare((await res.json()) as SemanticMapCompareResult);
  }, [filters.compareA, filters.compareB, slug]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-950 text-neutral-400">
        Mapping card mechanics…
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="min-h-screen bg-neutral-950 px-6 py-16 text-center text-neutral-200">
        <h1 className="text-lg font-semibold">Semantic map unavailable</h1>
        {deck && <button type="button" className="mt-3 text-amber-300 underline" onClick={() => window.history.back()}>Back to deck</button>}
        {links.length > 0 && (
          <section className="mx-auto mt-6 max-w-xl text-left">
            <h2 className="mb-2 font-medium">Possible interactions in your deck</h2>
            {links.slice(0, 12).map(({ from, to, reason }) => (
              <p key={JSON.stringify([from, to])} className="border-t border-neutral-800 py-3 text-sm">
                {from} → {to}<span className="block text-neutral-400">{reason}</span>
              </p>
            ))}
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh bg-neutral-950 text-neutral-200">
      <header className="border-b border-neutral-800 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-lg font-semibold text-amber-200">{deck?.length ? "Deck atlas" : "Card atlas"}</p>
            <p className="max-w-3xl text-xs text-neutral-400">Distance approximates feature similarity. Select a dot to trace nearest matches. Check the rules text for interactions.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(["3d", "2d", "neighborhood"] as VisualizationMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {setMode(m);setFlyTarget(null);setCompare(null)}}
                className={`rounded px-3 py-1 text-sm ${mode === m ? "bg-amber-700 text-white" : "bg-neutral-800 text-neutral-300"}`}
              >
                {m === "3d" ? "3D Map" : m === "2d" ? "2D Map" : "Neighborhood"}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={searchQuery}
            onChange={(e) => { setSearchResults([]); setSearchQuery(e.target.value); }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || searchResults.length === 0) return;
              e.preventDefault();
              const pick = searchResults[0];
              void selectCard(pick.oracleId);
              setSearchQuery("");
              setSearchResults([]);
            }}
            placeholder="Search card name (e.g. Sol Ring)"
            className="min-w-[240px] flex-1 rounded border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-white"
          />
          {searchResults.length > 0 && (
            <div className="absolute z-20 mt-24 max-h-64 w-80 overflow-auto rounded border border-neutral-700 bg-neutral-900 shadow-xl">
              {searchResults.map((r) => (
                <button
                  key={r.oracleId}
                  type="button"
                  onClick={() => {
                    if(!deckIds.has(r.oracleId)) setDeckOnly(false);
                    void selectCard(r.oracleId);
                    setSearchQuery("");
                    setSearchResults([]);
                  }}
                  className="block w-full px-3 py-2 text-left text-sm hover:bg-neutral-800"
                >
                  {r.name}
                </button>
              ))}
            </div>
          )}
          <span className="text-xs text-neutral-500">
            {plotted.length.toLocaleString()} / {payload.points.length.toLocaleString()} cards visible
          </span>
        </div>
        {deck && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 p-2 text-xs">
            <button type="button" className="rounded px-2 py-1.5 text-amber-200 underline" onClick={() => window.history.back()}>Back to deck</button>
            {deck.length === 0 ? <span>Deck unavailable in this tab. Reopen the map from the editor.</span> : (
              <>
                <span className="font-medium text-amber-200">Your deck · {visibleDeck.length} visible · {deckPoints.size}/{deck.length} names mapped</span>
                <button type="button" disabled={!deckIds.size} aria-pressed={deckOnly}
                  className="rounded border border-amber-400/40 px-3 py-1.5 text-amber-100 disabled:opacity-50 aria-pressed:bg-amber-800"
                  onClick={() => setDeckOnly((active) => !active)}>Deck only</button>
                <select aria-label="Focus a deck card" className="max-w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5"
                  value={visibleDeck.some((p) => p.oracleId === selectedOracleId) ? selectedOracleId ?? "" : ""}
                  onChange={(e) => void selectCard(e.target.value)}>
                  <option value="" disabled>Focus a deck card</option>
                  {visibleDeck.map((p) => <option key={p.oracleId} value={p.oracleId}>{p.name}</option>)}
                </select>
                {mode==="3d"&&deckOnly&&plays.length>0&&<>
                <button type="button" className="rounded bg-neutral-800 px-3 py-2" onClick={()=>{setFlyTarget(null);resetPose(p=>p+1)}}>Fit play</button>
                <select aria-label="Trace a play" className="max-w-full rounded border border-neutral-700 bg-neutral-900 px-2 py-1.5" value={playIndex} onChange={e=>{play(Number(e.target.value));setFlyTarget(null)}}>
                <option value={-1}>Single connections</option>
                {plays.map((p,k)=><option key={k} value={k}>{p.source === "Win line" ? "Win · " : ""}{p.title}</option>)}</select>
                {active&&<div className="basis-full flex flex-wrap items-center gap-2">{route.length===active.names.length?<>{route.map((p,k)=><button key={p.oracleId} onClick={()=>void selectCard(p.oracleId,false)} aria-pressed={selectedOracleId===p.oracleId} className="rounded bg-slate-800 px-2 py-1.5 text-amber-200 aria-pressed:bg-amber-800">{k+1} · {p.name}</button>)}<p className="basis-full">{active.steps[route.findIndex(p=>p.oracleId===selectedOracleId)]??active.caveat}</p></>:<span>Some cards in this play are filtered or missing from the atlas.</span>}</div>}
                </>}
                {linked && !active && (
                  <button type="button" className="text-left hover:underline" onClick={() => void selectCard(linked.other.oracleId)}>
                    <span className="text-amber-200">Possible link · {linked.link.from} → {linked.link.to}</span> · {linked.link.reason}
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {mode==="neighborhood"&&<p className="mt-2 text-sm text-teal-200">{neighborhood ?
        "Distance from the selected card preserves vector distance. Between other cards, relative error is "+(neighborhood.stress*100).toFixed(1)+"% RMS. Drag to rotate." :
        "Search and select a card to compare its closest matches."}</p>}
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <SemanticMapFiltersPanel
          filters={filters}
          onChange={(next) => {
            if (next.centerCommanderOracleId && next.centerCommanderOracleId !== filters.centerCommanderOracleId) {
              void selectCard(next.centerCommanderOracleId);
            }
            if (next.compareA !== filters.compareA || next.compareB !== filters.compareB) setCompare(null);
            setFilters(next);
          }}
          points={payload.points}
          onCompare={runCompare}
          showEdges={showEdges}
          onShowEdgesChange={setShowEdges}
        />

        <main className="relative min-w-0 max-lg:order-first max-lg:h-[60dvh] lg:flex-1">
          {mode === "2d" ? (
            <SemanticMapCanvas2D
              points={filteredPoints}
              allPoints={filteredPoints}
              selectedOracleId={selectedOracleId}
              hoverOracleId={hoverOracleId}
              highlightOracleIds={highlightIds}
              deckEdge={linked}
              compare={compare}
              inventoryMap={inventoryMap}
              flyTarget={flyTarget}
              onFlyComplete={() => setFlyTarget(null)}
              onHover={setHoverOracleId}
              onSelect={(id) => void selectCard(id)}
            />
          ) : (
            <SemanticMapCanvas3D key={pose+":"+(neighborhood?selectedOracleId:"world")} local={!!neighborhood}
              play={active&&route.length===active.names.length?route:undefined}
              points={plotted}
              allPoints={neighborhood?plotted:payload.points}
              selectedOracleId={selectedOracleId}
              hoverOracleId={hoverOracleId}
              highlightOracleIds={highlightIds}
              deckEdge={active||neighborhood?null:linked}
              compare={compare}
              showEdges={showEdges}
              neighborMap={neighborMap}
              inventoryMap={inventoryMap}
              flyTarget={neighborhood?null:flyTarget}
              onFlyComplete={() => setFlyTarget(null)}
              onHover={setHoverOracleId}
              onSelect={(id) => void selectCard(id)}
            />
          )}

          {hoverOracleId && (
            <div className="pointer-events-none absolute left-4 top-4 max-w-xs rounded border border-neutral-700 bg-neutral-900/95 p-3 text-xs shadow-lg">
              {(() => {
                const p = payload.points.find((x) => x.oracleId === hoverOracleId);
                if (!p) return null;
                const inv = inventoryMap.get(p.oracleId);
                return (
                  <>
                    <p className="font-semibold text-white">{p.name}</p>
                    <p className="text-neutral-400">{p.manaCost ?? "—"} · {p.typeLine}</p>
                    <p className="text-neutral-400">Colors: {p.colorIdentity.join("") || "C"}</p>
                    <p className="text-neutral-400">Top actions: {p.topActions.slice(0, 5).join(", ") || "—"}</p>
                    {inv?.inStock && (
                      <p className="mt-1 text-emerald-400">In stock ×{inv.totalQty}</p>
                    )}
                  </>
                );
              })()}
            </div>
          )}
        </main>

        {active&&route.length===active.names.length&&!selectedOracleId?<section className="w-full lg:w-80 overflow-y-auto p-5 bg-slate-950"><small className="text-amber-200">{active.source}</small><h2 className="my-3 text-xl text-white">{active.title}</h2>{route.map((point,i)=><button key={point.oracleId} onClick={()=>void selectCard(point.oracleId,false)} className="block text-left text-sm py-4 border-t border-slate-700 text-slate-300"><b className="block text-amber-200 mb-2">{i+1} · {point.name}</b>{active.steps[i]}</button>)}<p className="mt-3 rounded-lg bg-amber-100/5 p-3 text-sm text-amber-100">{active.caveat}</p></section>:<SemanticMapDetailPanel
          slug={slug}
          detail={detail?.oracleId === selectedOracleId ? detail : null}
          inventory={detail ? inventoryMap.get(detail.oracleId) : undefined}
          clusters={clusters}
          onSelectNeighbor={(id) => void selectCard(id)}
          onExplainNeighbor={async (neighborId) => {
            if (!detail) return;
            const res = await fetch(
              `/api/store/${slug}/semantic-map/card/${detail.oracleId}?neighborOracleId=${neighborId}`,
            );
            if (!res.ok) return;
            setDetail((await res.json()) as SemanticMapCardDetail);
          }}
          compare={compare}
        />}
      </div>
    </div>
  );
}
