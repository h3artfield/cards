"use client";
import { useRef, useEffect, useState } from "react";
import type { AtlasPoint, NearData } from "@/lib/semantic-visualization/atlas-types";
import type { districtLabels } from "@/lib/semantic-visualization/atlas-compare";
import type { Piece } from "@/lib/professor-deck-editor/workshop";
type Props = {
  allowed?: string;
  points: AtlasPoint[];
  deck: Map<string, Piece>;
  focus: AtlasPoint;
  near?: NearData;
  local: boolean;
  labels: ReturnType<typeof districtLabels>;
  highlight: string;
  onSelect: (p: AtlasPoint) => void;
};
type Pixel = { x: number; y: number; depth: number; p: AtlasPoint };
const palette = ["#70a7d9", "#7493dc", "#67bebc", "#a486d4", "#69aac5", "#a490ca"];
function glow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  opacity: number,
) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, color + "00");
  ctx.globalAlpha = opacity;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  ctx.globalAlpha = 1;
}
export function AtlasCanvas({
  allowed,
  points,
  deck,
  focus,
  near,
  local,
  labels,
  highlight,
  onSelect,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null),
    selection = useRef(onSelect);
  const [hover, setHover] = useState<Pixel | null>(null);
  const [pose, reset] = useState(0);
  const [zoom, magnify] = useState(1);
  const angles = useRef({ yaw: 0.32, pitch: -0.12 });
  useEffect(() => {
    selection.current = onSelect;
  }, [onSelect]);
  useEffect(() => {
    const el = ref.current,
      ctx = el?.getContext("2d");
    if (!el || !ctx) return;

    const pixels: Pixel[] = [],
      lookup = new Map<string, Pixel>();
    let frame = 0,
      width = 0,
      height = 0;
    const offsets = new Map(near?.cards.map((n) => [n.id, n.offset]));
    const visible = allowed === undefined ? null : new Set(allowed.split(","));
    const useLocal = local && !!near && near.cards.some((n) => !!n.offset);
    const pool = useLocal ? points.filter((p) => p === focus || offsets.get(p.id)) : points;
    const coords = pool.map((p) => (useLocal ? (offsets.get(p.id) ?? [0, 0, 0]) : [p.x, p.y, p.z]));
    const center = [0, 1, 2].map((axis) =>
      useLocal ? 0 : coords.reduce((sum, v) => sum + v[axis], 0) / Math.max(1, coords.length),
    );
    const radius = coords.reduce(
      (r, o) => Math.max(r, Math.hypot(o[0] - center[0], o[1] - center[1], o[2] - center[2])),
      0.001,
    );
    const xyz = coords.map(([x, y, z]) => [
      (x - center[0]) / radius,
      (y - center[1]) / radius,
      (z - center[2]) / radius,
    ]);
    const selected = pool.indexOf(focus);
    let press: { x: number; y: number; yaw: number; pitch: number } | null = null;
    function paint() {
      if (!el || !ctx) return;
      frame = 0;
      const { yaw, pitch } = angles.current;
      const cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        cx = Math.cos(pitch),
        sx = Math.sin(pitch);
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (let i = 0; i < xyz.length; i++) {
        const [x, y, z] = xyz[i],
          u = x * cy + z * sy,
          w = z * cy - x * sy,
          v = y * cx - w * sx,
          d = w * cx + y * sx;
        const perspective = 3.4 / (3.4 - d),
          px = u * perspective,
          py = -v * perspective;
        const item = pixels[i] ?? { p: pool[i], x: 0, y: 0, depth: 0 };
        item.x = px;
        item.y = py;
        item.depth = d;
        pixels[i] = item;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      const fit = Math.min(
        (width - 46) / Math.max(0.1, maxX - minX),
        (height - 66) / Math.max(0.1, maxY - minY),
      );
      const scale = fit * zoom;
      const middleX = (minX + maxX) / 2,
        middleY = (minY + maxY) / 2;
      const centering = selected >= 0 ? 1 - 1 / zoom : 0;
      const originX = middleX + (selected >= 0 ? pixels[selected].x - middleX : 0) * centering;
      const originY = middleY + (selected >= 0 ? pixels[selected].y - middleY : 0) * centering;
      ctx.clearRect(0, 0, width, height);
      for (const item of pixels) {
        item.x = (item.x - originX) * scale + width / 2;
        item.y = (item.y - originY) * scale + height / 2;
        if (deck.has(item.p.id) || offsets.has(item.p.id) || item.p.id === focus.id)
          lookup.set(item.p.id, item);
      }
      const home = lookup.get(focus.id);
      if (!useLocal) {
        ctx.globalCompositeOperation = "lighter";
        for (let i = 0; i < pixels.length; i++) {
          const v = pixels[i],
            r = (1 + v.depth * 0.45) * Math.sqrt(zoom);
          ctx.fillStyle = palette[v.p.cluster % palette.length] ?? palette[0];
          ctx.globalAlpha = 0.15 + 0.1 * v.depth;
          ctx.fillRect(v.x, v.y, Math.max(0.65, r * 1.24), Math.max(0.65, r * 1.24));
          if (!(i % 4)) {
            ctx.globalAlpha = 0.018;
            ctx.fillRect(v.x - 1.65 * r, v.y - 1.65 * r, 3.3 * r, 3.3 * r);
          }
        }
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
      }
      const ink = (x: number, y: number, r: number, c: string) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      };
      const ring = (x: number, y: number, r: number, c: string) => {
        ctx.strokeStyle = c;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
      };
      ctx.lineWidth = 1;
      if (home) {
        for (const n of near?.cards ?? []) {
          const t = lookup.get(n.id);
          if (!t) continue;
          if (visible && !visible.has(n.id)) continue;
          const active = highlight === n.id;
          if (active || useLocal) {
            ctx.strokeStyle = active ? "#86fff2" : "#60b5c744";
            ctx.lineWidth = active ? 1.6 : 1;
            ctx.beginPath();
            ctx.moveTo(home.x, home.y);
            ctx.lineTo(t.x, t.y);
            ctx.stroke();
          }
        }
      }
      const important: Pixel[] = [];
      for (const it of lookup.values()) {
        const { x, y, p } = it,
          own = deck.has(p.id),
          anchored = p.id === focus.id,
          on = highlight === p.id;
        if (visible && !anchored && offsets.has(p.id) && !visible.has(p.id) && (!own || useLocal)) {
          ink(x, y, 2, "#46637a");
          continue;
        }
        const c = anchored ? "#fff5ca" : own ? "#ffbc52" : "#63e8dd";
        const size = anchored ? 6 : on ? 5 : useLocal ? 4 : own ? 2.7 : 2.1;
        glow(ctx, x, y, size * 3.6, c, anchored ? 0.85 : own ? 0.56 : 0.36);
        ink(x, y, size + 1.1, "#11212e");
        ink(x, y, size, c);
        if (anchored || on) {
          ring(x, y, size + 5, c);
          ring(x, y, size + 9, c + "80");
          important.unshift(it);
        }
      }
      const boxes: number[][] = [];
      const label = (it: Pixel, text: string, c: string, priority = false) => {
        const pad = 9;
        ctx.font = (priority ? "600 " : "500 ") + "12px system-ui";
        const w = Math.min(ctx.measureText(text).width + 18, width - 12),
          h = 25;
        if (it.x < 0 || it.x > width || it.y < 0 || it.y > height) return;
        const sign = width < 480 ? (boxes.length % 2 === 0 ? -1 : 1) : it.x < width / 2 ? -1 : 1;
        for (const dy of width < 480 && !useLocal
          ? [-92, 76, -120, 105, -60, 41]
          : [-38, 17, -67, 46, -100, 76])
          for (const side of [sign, -sign]) {
            const x = Math.max(5, Math.min(width - w - 5, it.x + (side === 1 ? 18 : -18 - w))),
              y = it.y + dy;
            if (
              y < 5 ||
              y + h > height - 5 ||
              (y + h > height - 53 && x + w > width - 160) ||
              boxes.some(([a, b, r, s]) => a < x + w + 7 && x < a + r + 7 && b < y + h + 6 && y < b + s + 6)
            )
              continue;
            if (important.some((t) => t.x > x - 12 && t.x < x + w + 12 && t.y > y - 12 && t.y < y + h + 12))
              continue;
            boxes.push([x, y, w, h]);
            ctx.lineWidth = 1;
            ctx.strokeStyle = c + "95";
            ctx.beginPath();
            ctx.moveTo(it.x, it.y);
            ctx.lineTo(Math.max(x + 6, Math.min(it.x, x + w - 6)), y + h / 2);
            ctx.stroke();
            ctx.fillStyle = "#081824ef";
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = c;
            ctx.fillText(text, x + pad, y + 17, w - 16);
            return true;
          }
      };
      if (home) label(home, focus.name, "#ffe5a6", true);
      if ((useLocal || width > 480) && highlight && highlight !== focus.id) {
        const match = lookup.get(highlight);
        if (match) label(match, match.p.name, deck.has(highlight) ? "#ffcf7e" : "#7af8e0", true);
      }
      if (useLocal) {
        for (const n of near?.cards ?? []) {
          const item = lookup.get(n.id);
          if (
            item &&
            (!visible || visible.has(n.id)) &&
            n.id !== highlight &&
            boxes.length < (width < 520 ? 5 : 10)
          )
            label(item, n.name, deck.has(n.id) ? "#ffcf7e" : "#9cdfde");
        }
      } else {
        const used = new Set<string>();
        for (const g of labels) {
          if (used.has(g.label) || boxes.length >= (width < 480 ? 3 : 6)) continue;
          const hits = g.ids.flatMap((id) => lookup.get(id) ?? []);
          if (!hits.length) continue;
          const meanX = hits.reduce((a, b) => a + b.x, 0) / hits.length,
            meanY = hits.reduce((a, b) => a + b.y, 0) / hits.length;
          const nearest = hits.sort(
            (a, b) => Math.hypot(a.x - meanX, a.y - meanY) - Math.hypot(b.x - meanX, b.y - meanY),
          )[0];
          if (label(nearest, g.label + " · " + hits.length + " here", "#eed5a4")) used.add(g.label);
        }
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(paint);
    }
    const observer = new ResizeObserver(() => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = el.clientWidth;
      height = el.clientHeight;
      el.width = width * dpr;
      el.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      schedule();
    });
    observer.observe(el);
    const hit = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect(),
        x = e.clientX - rect.left,
        y = e.clientY - rect.top;
      let best: Pixel | undefined,
        d = useLocal ? 16 : 8;
      for (const p of pixels) {
        const dist = Math.hypot(p.x - x, p.y - y);
        const space = (deck.has(p.p.id) || offsets.has(p.p.id)) && dist < 8 ? dist * 0.2 - 2 : dist;
        if (space < d) {
          best = p;
          d = space;
        }
      }
      return best;
    };
    const down = (e: PointerEvent) => {
      press = { x: e.clientX, y: e.clientY, ...angles.current };
      el.setPointerCapture(e.pointerId);
      setHover(null);
    };
    const move = (e: PointerEvent) => {
      if (press) {
        angles.current = {
          yaw: press.yaw + (e.clientX - press.x) * 0.008,
          pitch: press.pitch + (e.clientY - press.y) * 0.008,
        };
        schedule();
      } else setHover(hit(e) ?? null);
    };
    const up = (e: PointerEvent) => {
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6) {
        const item = hit(e);
        if (item) selection.current(item.p);
      }
      press = null;
      setHover(null);
    };
    const cancel = () => {
      press = null;
      setHover(null);
    };
    const leave = () => setHover(null);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("pointerleave", leave);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      el.removeEventListener("pointerleave", leave);
    };
  }, [allowed, points, deck, focus, near, local, labels, highlight, zoom, pose]);
  return (
    <div className="ca-plot">
      <canvas
        ref={ref}
        aria-label="Three-dimensional card positions. Drag to rotate, or use the card finder."
      />
      {hover && (
        <span className="ca-tip" style={{ left: hover.x, top: hover.y }}>
          {hover.p.name} · {deck.has(hover.p.id) ? "In deck" : "Catalog"}
        </span>
      )}
      <div className="ca-camera">
        <button
          type="button"
          aria-label="Zoom in"
          disabled={zoom >= 7}
          onClick={() => magnify((v) => Math.min(7, v * 1.5))}
        >
          +
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          disabled={zoom <= 1}
          onClick={() => magnify((v) => Math.max(1, v / 1.5))}
        >
          −
        </button>
        <button
          type="button"
          onClick={() => {
            angles.current = { yaw: 0.32, pitch: -0.12 };
            magnify(1);
            reset((v) => v + 1);
          }}
        >
          Reset
        </button>
      </div>
    </div>
  );
}
