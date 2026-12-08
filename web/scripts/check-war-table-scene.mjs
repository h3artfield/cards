#!/usr/bin/env node
/**
 * War Table scene check: loads the real page in headless Chromium (fixture pool, empty shop), builds the room and the cave,
 * and asks the page for every loaded model's world bounds against the reference build's (window.WT_checkBounds). Fails if
 * any model is off by more than 2%: the sign of a lost transform, like a quantized mesh rebuilt without its node's scale.
 *
 *   node scripts/check-war-table-scene.mjs
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, dirname, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(here, "..", "public");
const POOL = join(here, "fixtures", "war-table-pool.json");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".glb": "model/gltf-binary", ".jpg": "image/jpeg", ".webp": "image/webp", ".png": "image/png", ".hdr": "application/octet-stream", ".bin": "application/octet-stream", ".md": "text/plain" };

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    if (url.pathname.endsWith("/war-table/pool")) return res.writeHead(200, { "Content-Type": "application/json" }).end(await readFile(POOL));
    if (url.pathname.endsWith("/war-table/shop")) return res.writeHead(200, { "Content-Type": "application/json" }).end('{"rows":[]}');
    if (url.pathname.startsWith("/api/")) return res.writeHead(404, { "Content-Type": "application/json" }).end("{}");
    const file = /^\/s\/[^/]+\/table\/?$/.test(url.pathname) ? join(PUBLIC, "war-table", "index.html") : normalize(join(PUBLIC, decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUBLIC)) return res.writeHead(403).end();
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" }).end(await readFile(file));
  } catch {
    res.writeHead(404).end("not found");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
let failed = true;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/s/the-game-lodge/table?commander=${encodeURIComponent("Niv-Mizzet, Parun")}&mode=table&fast=1`);
  await page.waitForFunction("typeof worldReady!=='undefined'&&worldReady&&typeof lodgeReady!=='undefined'&&lodgeReady", null, { timeout: 180000 });
  const results = await page.evaluate("WT_checkBounds()");
  for (const r of results) console.log((r.ok ? "ok   " : "FAIL ") + r.name.padEnd(16) + " off by " + r.off + "%" + (r.ok ? "" : "  got " + JSON.stringify(r.got) + " want " + JSON.stringify(r.want)));
  if (errors.length) console.error("Page errors:\n" + errors.join("\n"));
  failed = !results.length || results.some((r) => !r.ok) || errors.length > 0;
  if (results.length < 8) { console.error("Expected 8 models (four room quarters, table, cave, book, lotus); got " + results.length); failed = true; }
} finally {
  await browser.close();
  server.close();
}
if (failed) { console.error("War Table scene check failed."); process.exit(1); }
console.log("War Table scene check passed.");
