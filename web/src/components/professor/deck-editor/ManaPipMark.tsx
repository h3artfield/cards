"use client";

import { useEffect, useRef } from "react";

const PIPS = [
  {
    name: "White",
    color: "#f8f6d8",
    d: "M 50 4 L 54.2 26.8 L 69.5 11.2 L 62.6 31.8 L 83.2 23.8 L 68.8 39.6 L 96 50 L 68.8 60.4 L 83.2 76.2 L 62.6 68.2 L 69.5 88.8 L 54.2 73.2 L 50 96 L 45.8 73.2 L 30.5 88.8 L 37.4 68.2 L 16.8 76.2 L 31.2 60.4 L 4 50 L 31.2 39.6 L 16.8 23.8 L 37.4 31.8 L 30.5 11.2 L 45.8 26.8 Z",
  },
  {
    name: "Blue",
    color: "#0e68ab",
    d: "M 50 6 C 51.5 17, 63 32, 72 47 C 79 58.5, 81 68, 77 77 C 72 88, 61.5 93, 50 93 C 38.5 93, 28 88, 23 77 C 19 68, 21 58.5, 28 47 C 37 32, 48.5 17, 50 6 Z",
  },
  {
    name: "Black",
    color: "#b9a8c9",
    d: "M 50 7 C 28 7, 15 22, 15 41 C 15 51, 18.5 58, 23 63 C 20 67, 22 72, 29 73 L 32 76 L 32 88 L 38 88 L 38 81 L 42 81 L 42 90 L 48 90 L 48 82 L 52 82 L 52 90 L 58 90 L 58 81 L 62 81 L 62 88 L 68 88 L 68 76 L 71 73 C 78 72, 80 67, 77 63 C 81.5 58, 85 51, 85 41 C 85 22, 72 7, 50 7 Z",
  },
  {
    name: "Red",
    color: "#d3202a",
    d: "M 59 6 C 49 17, 53 28, 43 36 C 39 39, 34 32, 37 22 C 25 32, 17 48, 19 64 C 21 81, 34 93, 51 93 C 68 93, 82 80, 82 61 C 82 47, 75 34, 65 25 C 67 34, 62 42, 57 38 C 52 34, 63 20, 59 6 Z",
  },
  {
    name: "Green",
    color: "#00733e",
    d: "M 50 7 C 41 7, 34 11, 31 18 C 22 19, 15 26, 15 35 C 10 40, 10 49, 16 55 C 21 60, 29 62, 37 60 L 41 60 C 41 71, 37 80, 25 89 L 40 90 L 46 82 L 50 90 L 54 82 L 60 90 L 75 89 C 63 80, 59 71, 59 60 L 63 60 C 71 62, 79 60, 84 55 C 90 49, 90 40, 85 35 C 85 26, 78 19, 69 18 C 66 11, 59 7, 50 7 Z",
  },
  {
    name: "Colorless",
    color: "#cbc2bf",
    d: "M 50 6 Q 55 42 94 50 Q 55 58 50 94 Q 45 58 6 50 Q 45 42 50 6 Z",
  },
] as const;

const SAMPLES = 220;
const MORPH_DURATION = 900;
const HOLD_DURATION = 550;

function samplePath(d: string, count: number) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  const temp = document.createElementNS("http://www.w3.org/2000/svg", "path");
  temp.setAttribute("d", d);
  svg.appendChild(temp);
  document.body.appendChild(svg);
  const len = temp.getTotalLength();
  const pts: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const pt = temp.getPointAtLength((i / count) * len);
    pts.push([pt.x, pt.y]);
  }
  svg.remove();
  return pts;
}

function pointsToPath(pts: [number, number][]) {
  return "M " + pts.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(" L ") + " Z";
}

function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
}

function lerpColor(c1: readonly number[], c2: readonly number[], t: number) {
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * t);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * t);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function paint(pathEl: SVGPathElement, d: string, color: string, rgb: readonly number[]) {
  pathEl.setAttribute("d", d);
  pathEl.setAttribute("stroke", color);
  pathEl.style.setProperty("--glow", `rgba(${rgb.join(",")}, 0.5)`);
}

/** Stroke outlines of every mana pip, holding then morphing into the next. */
export function MorphingManaPips() {
  const pathRef = useRef<SVGPathElement>(null);

  useEffect(() => {
    const pathEl = pathRef.current;
    if (!pathEl) return;

    const prepared = PIPS.map((pip) => ({
      pts: samplePath(pip.d, SAMPLES),
      rgb: hexToRgb(pip.color),
    }));

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      paint(pathEl, pointsToPath(prepared[0].pts), `rgb(${prepared[0].rgb.join(",")})`, prepared[0].rgb);
      return;
    }

    let index = 0;
    let phase: "hold" | "morph" = "hold";
    let phaseStart = performance.now();
    let frameId = 0;

    const frame = (now: number) => {
      const current = prepared[index];
      const next = prepared[(index + 1) % prepared.length];
      const elapsed = now - phaseStart;

      if (phase === "hold") {
        paint(pathEl, pointsToPath(current.pts), `rgb(${current.rgb.join(",")})`, current.rgb);
        if (elapsed >= HOLD_DURATION) {
          phase = "morph";
          phaseStart = now;
        }
      } else {
        const rawT = Math.min(elapsed / MORPH_DURATION, 1);
        const t = easeInOutCubic(rawT);
        const morphed = current.pts.map((p, i) => [
          p[0] + (next.pts[i][0] - p[0]) * t,
          p[1] + (next.pts[i][1] - p[1]) * t,
        ]) as [number, number][];
        const col = lerpColor(current.rgb, next.rgb, t);
        pathEl.setAttribute("d", pointsToPath(morphed));
        pathEl.setAttribute("stroke", col);
        pathEl.style.setProperty("--glow", col.replace("rgb(", "rgba(").replace(")", ", 0.5)"));
        if (rawT >= 1) {
          index = (index + 1) % prepared.length;
          phase = "hold";
          phaseStart = now;
        }
      }

      frameId = requestAnimationFrame(frame);
    };

    frameId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(frameId);
  }, []);

  return (
    <svg className="mana-morph" viewBox="0 0 100 100" aria-hidden="true">
      <path ref={pathRef} className="mana-morph__pip" d={PIPS[0].d} />
    </svg>
  );
}
