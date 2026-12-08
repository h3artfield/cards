#!/usr/bin/env node
/**
 * War Table model check: each model's bounds, with every node transform applied (including the dequantization transform a
 * compressor puts on a quantized mesh's node), must match the reference build's within 2%. Reads only each GLB's JSON chunk:
 * POSITION accessors carry min/max, so no geometry has to be decoded.
 *
 *   node scripts/check-war-table-models.mjs               compare public/war-table/assets with the reference bounds
 *   node scripts/check-war-table-models.mjs --write DIR   record reference bounds from the uncompressed models in DIR
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ASSETS = join(here, "..", "public", "war-table", "assets");
const REF = join(ASSETS, "model-bounds.json");
const MODELS = ["room.glb", "wartable.glb", "cave.glb", "book.glb", "lotus.glb"];
const TOLERANCE = 0.02;

const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
function gltfJson(file) {
  const buf = readFileSync(file);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(file + " is not a GLB");
  const len = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + len).toString("utf8"));
}
const identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function local(node) {
  if (node.matrix) return node.matrix.slice();
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = node.scale ?? [1, 1, 1], [tx, ty, tz] = node.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
const apply = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
function bounds(file) {
  const j = gltfJson(file), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const visit = (ni, parent) => {
    const node = j.nodes[ni], world = mul(parent, local(node));
    if (node.mesh != null) for (const prim of j.meshes[node.mesh].primitives) {
      const acc = j.accessors[prim.attributes.POSITION];
      // A normalized integer accessor stores min/max in its integer range; the shader sees them divided down (signed ones clamp at -1).
      const n = acc.normalized ? NORM[acc.componentType] : 1, f = (v) => (acc.normalized ? Math.max(v / n, -1) : v);
      const lo = acc.min.map(f), hi = acc.max.map(f);
      for (let c = 0; c < 8; c++) {
        const p = apply(world, [c & 1 ? hi[0] : lo[0], c & 2 ? hi[1] : lo[1], c & 4 ? hi[2] : lo[2]]);
        for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
      }
    }
    for (const ch of node.children ?? []) visit(ch, world);
  };
  for (const root of j.scenes[j.scene ?? 0].nodes) visit(root, identity());
  return { min: min.map((v) => +v.toFixed(5)), max: max.map((v) => +v.toFixed(5)) };
}

if (process.argv[2] === "--write") {
  const dir = process.argv[3];
  const out = Object.fromEntries(MODELS.map((m) => [m, bounds(join(dir, m))]));
  writeFileSync(REF, JSON.stringify(out, null, 2) + "\n");
  console.log("Recorded reference bounds for", MODELS.join(", "));
  process.exit(0);
}
if (!existsSync(REF)) { console.error("Missing " + REF); process.exit(1); }
const ref = JSON.parse(readFileSync(REF, "utf8"));
let failed = 0;
for (const m of MODELS) {
  const want = ref[m], got = bounds(join(ASSETS, m));
  const size = want.max.map((v, k) => v - want.min[k]), big = Math.max(...size);
  const off = [0, 1, 2].map((k) => Math.max(Math.abs(got.min[k] - want.min[k]), Math.abs(got.max[k] - want.max[k])) / Math.max(size[k], big * 0.25));
  const worst = Math.max(...off), ok = worst <= TOLERANCE;
  if (!ok) failed++;
  console.log((ok ? "ok   " : "FAIL ") + m.padEnd(14) + " off by " + (worst * 100).toFixed(2) + "%  got " + JSON.stringify(got) + (ok ? "" : "  want " + JSON.stringify(want)));
}
if (failed) { console.error(failed + " War Table model(s) differ from the reference build by more than 2%."); process.exit(1); }
