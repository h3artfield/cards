"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { SemanticMapCompareResult, SemanticMapInventoryOverlay, SemanticMapPoint } from "@/lib/semantic-visualization/types";
import { drawManaNode2D } from "./semantic-map-mana-colors";

export function SemanticMapCanvas2D({
  points,
  allPoints,
  selectedOracleId,
  hoverOracleId,
  highlightOracleIds,
  deckEdge,
  compare,
  inventoryMap,
  flyTarget,
  onFlyComplete,
  onHover,
  onSelect,
}: {
  points: SemanticMapPoint[];
  allPoints: SemanticMapPoint[];
  selectedOracleId: string | null;
  hoverOracleId: string | null;
  highlightOracleIds: string[];
  compare: SemanticMapCompareResult | null;
  deckEdge: { from: SemanticMapPoint; to: SemanticMapPoint } | null;
  inventoryMap: Map<string, SemanticMapInventoryOverlay>;
  flyTarget: string | null;
  onFlyComplete: () => void;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState({ scale: 40, offsetX: 0, offsetY: 0 });
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const highlighted = useMemo(() => new Set(highlightOracleIds), [highlightOracleIds]);
  const ordered = useMemo(() => {
    const background: SemanticMapPoint[] = [];
    const focus: SemanticMapPoint[] = [];
    for (const point of points) {
      (highlighted.has(point.oracleId) ? focus : background).push(point);
    }
    return background.concat(focus);
  }, [points, highlighted]);

  const [resetKey,reset]=useState(0);
  const bounds = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of allPoints) {
      minX = Math.min(minX, p.x2);
      maxX = Math.max(maxX, p.x2);
      minY = Math.min(minY, p.y2);
      maxY = Math.max(maxY, p.y2);
    }
    // A handful of isolated outliers can shrink the entire catalog to a dot.
    // Keep all of a filtered deck in frame. Search can still center any outlier.
    if(allPoints.length>1000){
      const xs=allPoints.map(p=>p.x2).sort((a,b)=>a-b);
      const ys=allPoints.map(p=>p.y2).sort((a,b)=>a-b);
      const trim=Math.floor(xs.length*.005);
      return {minX:xs[trim],maxX:xs[xs.length-1-trim],minY:ys[trim],maxY:ys[ys.length-1-trim]};
    }
    return { minX, maxX, minY, maxY };
  }, [allPoints]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !Number.isFinite(bounds.minX)) return;
    const observer = new ResizeObserver(() => {
      const { minX, minY, maxX, maxY } = bounds;
      const scale = Math.max(0.01, Math.min(
        (canvas.clientWidth - 40) / Math.max(1, maxX - minX),
        (canvas.clientHeight - 40) / Math.max(1, maxY - minY),
      ));
      setView({ scale, offsetX: -(minX + maxX) * scale / 2, offsetY: (minY + maxY) * scale / 2 });
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [bounds,resetKey]);

  useEffect(() => {
    if (!flyTarget) return;
    const p = allPoints.find((x) => x.oracleId === flyTarget);
    if (!p) return;
    const frame = requestAnimationFrame(() => {
      setView((v) => ({ ...v, offsetX: -p.x2 * v.scale, offsetY: p.y2 * v.scale }));
      onFlyComplete();
    });
    return () => cancelAnimationFrame(frame);
  }, [flyTarget, allPoints, onFlyComplete]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0a0a0a";
    ctx.fillRect(0, 0, w, h);

    const toScreen = (x: number, y: number) => ({
      sx: w / 2 + x * view.scale + view.offsetX,
      sy: h / 2 - y * view.scale + view.offsetY,
    });

    if (compare) {
      const a = points.find((p) => p.oracleId === compare.cardA.oracleId);
      const b = points.find((p) => p.oracleId === compare.cardB.oracleId);
      if (a && b) {
        const pa = toScreen(a.x2, a.y2);
        const pb = toScreen(b.x2, b.y2);
        ctx.strokeStyle = "#f472b6";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pa.sx, pa.sy);
        ctx.lineTo(pb.sx, pb.sy);
        ctx.stroke();
      }
    }

    for (const p of ordered) {
      const { sx, sy } = toScreen(p.x2, p.y2);
      if(sx< -25 || sy< -25 || sx>w+25 || sy>h+25)continue;
      const inv = inventoryMap.get(p.oracleId);
      const isSelected = p.oracleId === selectedOracleId;
      const isHighlight = highlighted.has(p.oracleId);
      const isHover = p.oracleId === hoverOracleId;
      const radius = isSelected ? 10 : isHover ? 7 : isHighlight ? 5 : ordered.length>1000?1.8:4;
      let dim = 1;
      if (p.qualityStatus === "quarantined") dim = 0.35;
      else if (p.qualityStatus === "needs_review") dim = 0.75;
      else if (selectedOracleId && !isSelected && !isHighlight) dim = 0.55;

      ctx.globalAlpha = highlighted.size && !isHighlight && !isSelected && !isHover ? 0.22 : 1;
      drawManaNode2D(ctx, sx, sy, radius, p.colorIdentity, {
        dim,
        inventoryRing: Boolean(inv?.inStock),
        stroke: isHover && !isSelected ? "#ffffff" : "#d4d4d4",
        lineWidth: isSelected ? 2.5 : 1.5,
      });

      ctx.globalAlpha = 1;
      if (isSelected) {
        ctx.beginPath();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 3;
        ctx.arc(sx, sy, radius + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = 2;
        ctx.arc(sx, sy, radius + 8, 0, Math.PI * 2);
        ctx.stroke();
      } else if (isHover || isHighlight) {
        ctx.beginPath();
        ctx.strokeStyle = isHover ? "#ffffff" : "#fbbf24";
        ctx.lineWidth = 2;
        ctx.arc(sx, sy, radius + (inv?.inStock ? 4 : 2), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (deckEdge) {
      const a = toScreen(deckEdge.from.x2, deckEdge.from.y2);
      const b = toScreen(deckEdge.to.x2, deckEdge.to.y2);
      const dx = b.sx - a.sx;
      const dy = b.sy - a.sy;
      const length = Math.hypot(dx, dy);
      if (length < 44) return;
      ctx.save();
      ctx.translate(a.sx, a.sy);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.strokeStyle = ctx.fillStyle = "#fbbf24";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(18, 0);
      ctx.lineTo(length - 20, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(length - 16, 0);
      ctx.lineTo(length - 26, -5);
      ctx.lineTo(length - 26, 5);
      ctx.fill();
      ctx.restore();
    }
  }, [ordered, points, highlighted, compare, deckEdge, view, selectedOracleId, hoverOracleId, inventoryMap]);

  function pick(clientX: number, clientY: number) {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    let best = Infinity;
    let found: string | null = null;
    for (let i = ordered.length - 1; i >= 0; i--) {
      const p = ordered[i];
      const dx = clientX - rect.left - rect.width / 2 - p.x2 * view.scale - view.offsetX;
      const dy = clientY - rect.top - rect.height / 2 + p.y2 * view.scale - view.offsetY;
      const distance = dx * dx + dy * dy;
      const focus = highlighted.has(p.oracleId);
      if (found && !focus && highlighted.has(found)) break;
      if (distance < best && distance < (focus ? 81 : 36)) {
        found = p.oracleId;
        best = distance;
      }
    }
    return found;
  }

  return (
    <>
    <canvas
      ref={canvasRef}
      className="absolute inset-0 h-full w-full touch-none cursor-grab active:cursor-grabbing"
      onWheel={(e) => {
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left - rect.width / 2;
        const y = e.clientY - rect.top - rect.height / 2;
        setView((v) => {
          const scale = Math.max(0.01, Math.min(5000, v.scale * Math.exp(-e.deltaY / 500)));
          return { scale, offsetX: x + (v.offsetX - x) * scale / v.scale, offsetY: y + (v.offsetY - y) * scale / v.scale };
        });
      }}
      onPointerDown={(e) => {
        dragRef.current = { x: e.clientX, y: e.clientY, ox: view.offsetX, oy: view.offsetY };
      }}
      onPointerMove={(e) => {
        if (dragRef.current) {
          const d = dragRef.current;
          setView((v) => ({
            ...v,
            offsetX: d.ox + (e.clientX - d.x),
            offsetY: d.oy + (e.clientY - d.y),
          }));
          return;
        }
        onHover(pick(e.clientX, e.clientY));
      }}
      onPointerUp={() => {
        dragRef.current = null;
      }}
      onPointerLeave={() => {
        dragRef.current = null;
        onHover(null);
      }}
      onClick={(e) => {
        const id = pick(e.clientX, e.clientY);
        if (id) onSelect(id);
      }}
    />
    <div className="absolute bottom-4 left-4 flex gap-1 rounded-lg border border-neutral-700 bg-neutral-900 p-1 text-sm text-white">
      {[0.7,1,1.4].map(factor=><button type="button" className="min-h-9 min-w-9 rounded px-2 hover:bg-neutral-700" key={factor} aria-label={factor===1?"Fit map":factor>1?"Zoom in":"Zoom out"} onClick={()=>{if(factor===1)reset(k=>k+1);else setView(v=>{const scale=Math.min(5000,Math.max(.01,v.scale*factor));return {scale,offsetX:v.offsetX*scale/v.scale,offsetY:v.offsetY*scale/v.scale}})}}>{factor===1?"Fit":factor>1?"+":"−"}</button>)}
    </div></>
  );
}
