import assert from "node:assert/strict";
import { analyzeFrameRegion, overlayRectInFrame, frameMotion } from "../src/lib/camera/frame-analysis";
import "../src/lib/scan-index/scan-index.selftest";

function target(angle: number, lit = true) {
  const width = 240,
    height = 336;
  const data = new Uint8ClampedArray(width * height * 4);
  const r = (angle * Math.PI) / 180;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = Math.abs((x - 119.5) * Math.cos(r) + (y - 167.5) * Math.sin(r));
      const v = Math.abs((y - 167.5) * Math.cos(r) - (x - 119.5) * Math.sin(r));
      const ink = u < 107 && v < 150 ? (u > 100 || v > 139 || u % 38 < 3 || v % 39 < 3 ? 36 : 188) : 84;
      const n = lit ? ink : 7;
      data.set([n, n, n, 255], (y * width + x) * 4);
    }
  return analyzeFrameRegion({ data, width, height } as ImageData, "raw");
}
const straight = target(0);
assert.equal(straight.color, "green", JSON.stringify(straight));
assert.ok(target(20).scores.tiltDegrees > 12);
assert.equal(target(20).alignmentPass, false);
assert.equal(target(0, false).qualityPass, false);
for (const [width, height] of [
  [1920, 1080],
  [1080, 1920],
  [480, 960],
  [640, 480],
]) {
  for (const mode of ["raw", "graded"] as const) {
    const rect = overlayRectInFrame(width, height, mode);
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width && rect.y + rect.height <= height);
    assert.ok(Math.abs(rect.width / rect.height - (mode === "raw" ? 2.5 / 3.5 : 2.5 / 4.25)) < 1e-6);
  }
}
const still = new Float32Array(240 * 336).fill(80);
assert.equal(frameMotion(still, still), 0);
assert.ok(frameMotion(still, new Float32Array(still.length)) > 0);
console.log("PASS · upright and rotated samples, darkness, motion, raw and slab overlays");
