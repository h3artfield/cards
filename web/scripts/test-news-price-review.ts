/** Run via node scripts/test-store-readiness.cjs --run news-price-review.ts (isolated CommonJS). */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { ReviewPrinting } from "../src/components/admin/ReviewPrinting";
import { PriceNewsList } from "../src/components/admin/PriceNewsList";
import { createAdminSessionToken } from "../src/lib/auth/admin-session";
import { createStaffSessionToken } from "../src/lib/auth/staff-session";
import { signalId } from "../src/lib/magic-news/signals";
import type { WizardsSignal } from "../src/lib/magic-news/types";
import { matchPriceNews, printingReviewHref, type PriceNewsReview } from "../src/lib/pricing/news-review";
import type { InventoryItem } from "../src/lib/types";

const now = Date.now();
const news = (patch: Partial<WizardsSignal> = {}): WizardsSignal => {
  const signal: WizardsSignal = {
    id: "", cardName: "Traveler’s Compass", oracleId: "oracle", format: "Modern", type: "unban",
    sourceUrl: "https://magic.wizards.com/en/news/announcements/fixture-announcement",
    title: "Fixture update", publishedAt: new Date(now - 86400000).toISOString(),
    verifiedAt: new Date(now - 60000).toISOString(), fact: "Example unban.",
    direction: "up", rationale: "More decks may use this card.", uncertainty: "Demand is unknown.",
    ...patch,
  };
  return { ...signal, id: signalId(signal) };
};
const a = news();
const b = news({ type: "reprint", format: "", direction: "down", publishedAt: new Date(now - 3600000).toISOString(),
  sourceUrl: "https://magic.wizards.com/en/news/announcements/second-fixture" });
const general = news({ type: "rules_update", oracleId: "", cardName: "", direction: "uncertain" });
const other = news({ sourceUrl: "https://magic.wizards.com.example.test/en/news/announcements/fake" });
const stale = news({ publishedAt: new Date(now - 40 * 86400000).toISOString(), type: "card_news" });
const item: InventoryItem = {
  id: "copy & one", storeId: "alder", source: "manual", displayName: "Localized title",
  category: "magic", catalogOracleId: "oracle", quantityOnHand: 6, quantityReserved: 2, quantityCommitted: 1,
  quantityDamaged: 1, priceLocked: true, marketPrice: 8, listPrice: 9, acquiredAt: a.publishedAt,
  setName: "Sky Harbor", staffNote: "Private checkout note", purchasePrice: 2,
};
const second = { ...item, id: "second", catalogOracleId: undefined, productName: "Traveler's Compass (Foil)" };
const stock: InventoryItem[] = [
  item, second, { ...item, storeId: "birch", id: "foreign" },
  { ...second, id: "similar", productName: "Traveler's Compass Companion" },
  { ...second, id: "conflict", catalogOracleId: "wrong" },
  { ...item, id: "sold", status: "sold" }, { ...item, id: "gone", status: "withdrawn" },
  { ...item, id: "held", quantityReserved: 6 }, { ...item, id: "other", category: "pokemon" },
];

async function run() {
  process.env.ADMIN_SESSION_SECRET = randomUUID();
  const before = JSON.stringify(stock);
  const expected = matchPriceNews("alder", [a, b, a, other, general], stock);
  assert.deepEqual(expected.entries.map((e) => e.signal.id), [b.id, a.id, general.id]);
  assert.deepEqual(expected.entries[0].rows.map((row) => row.itemId), [item.id, second.id]);
  assert.equal(expected.entries[2].rows.length, 0);
  assert.equal(expected.matchedPrintings, 2);
  assert.equal(expected.availableCopies, 4);
  assert.equal(matchPriceNews("birch", [a], stock).availableCopies, 2);
  assert.doesNotMatch(JSON.stringify(expected), /Private checkout note|purchasePrice|foreign|example\.test/);

  let inventoryReads = 0;
  let saved = [a, b, general, other, stale];
  const changes: { id: string; patch: Partial<InventoryItem> }[] = [];
  const db = {
    runTransaction<T>(fn: (tx: {
      get: (doc: { get: () => Promise<unknown> }) => Promise<unknown>;
      update: (ref: { id: string }, patch: Partial<InventoryItem>) => void;
    }) => Promise<T>) {
      return fn({
        get: (ref) => ref.get(),
        update: (ref, patch) => { changes.push({ id: ref.id, patch }); },
      });
    },
    collection(name: string) {
      return {
        doc(id: string) {
          return { id, get: async () => {
            const data = name === "inventory" ? stock.find((row) => row.id === id) :
              name === "storeStaff" ? { storeId: "alder", id, name: "Alex", active: true, role: id === "owner" ? "owner" : "clerk" } :
              name === "magicNews" ? { articles: saved.map((signal) => ({ ...signal, signals: [signal] })) } : undefined;
            return { exists: !!data, data: () => data };
          } };
        },
        where(field: string, op: string, store: string) {
          assert.deepEqual([field, op, store], ["storeId", "==", "alder"]);
          if (name === "storeStaff") return { get: async () => ({ docs: [] }) };
          assert.equal(name, "inventory");
          inventoryReads++;
          return { select: (...keys: string[]) => ({ get: async () => ({
            docs: stock.map((row) => ({ id: row.id, data: () => Object.fromEntries(Object.entries(row).filter(([key]) => keys.includes(key))) })),
          }) }) };
        },
      };
    },
  };
  // Only the backing database is replaced. Auth, stock math, signal validation and route handlers are real.
  const firebase = await import("../src/lib/firebase/admin");
  Object.assign(firebase, { isAdminConfigured: () => true, getAdminFirestore: () => db, requireFirestore: () => db });
  const review = await import("../src/app/api/admin/pricing/news-review/route");
  assert.deepEqual(Object.keys(review).sort(), ["GET", "PATCH"]);
  const token = (role: "store" | "platform", store?: string) => createAdminSessionToken({
    role, email: "staff@example.test", userId: "user", ...(role === "store" ? { storeId: store } : { activeStoreId: store }),
  });
  const staff = token("store", "alder");
  const request = (path: string, auth?: string, pin = true, body?: object, member = "alex") => new NextRequest("http://example.test" + path, {
    ...(body ? { method: "PATCH", body: JSON.stringify(body) } : {}),
    headers: {
      ...(auth ? { authorization: "Bearer " + auth } : {}),
      ...(pin ? { cookie: "staff_session=" + createStaffSessionToken({ storeId: "alder", name: "Alex", role: "clerk", staffId: member }) } : {}),
    },
  });
  assert.equal((await review.GET(request("/"))).status, 401);
  assert.equal((await review.GET(request("/", staff, false))).status, 403);
  assert.equal((await review.GET(request("/?storeId=birch", staff))).status, 403);
  assert.equal((await review.GET(request("/", token("platform")))).status, 400);
  assert.equal((await review.GET(request("/?storeId=birch", token("platform", "alder")))).status, 403);
  assert.equal(inventoryReads, 0);

  const res = await review.GET(request("/?storeId=alder", staff));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control") || "", /no-store/);
  const data = await res.json() as PriceNewsReview;
  assert.deepEqual(data, expected);
  const html = renderToStaticMarkup(createElement(PriceNewsList, { data }));
  assert.match(html, /Possible price increase/);
  assert.match(html, /Possible price decrease/);
  assert.match(html, /Shelf · Locked/);
  assert.match(html, /\$9\.00/);
  assert.ok(html.includes(printingReviewHref(item.id)));
  const detail = (canSave: boolean) => renderToStaticMarkup(createElement(ReviewPrinting, { data, itemId: item.id, canSave, onSaved: () => assert.fail("rendering may not save") }));
  assert.match(detail(true), /Save price and lock setting/);
  assert.match(detail(true), /value="9.00"/);
  assert.doesNotMatch(detail(false), /<form|Save price/);
  assert.equal(changes.length, 0);
  const original = expected.entries[0].rows[0];
  const payload = { storeId: "alder", signalId: b.id, expected: original, listPrice: 10.5, priceLocked: false, confirm: true };
  const save = (patch: object, member = "owner", auth = staff) =>
    review.PATCH(request("/", auth, true, { ...payload, ...patch }, member));
  assert.equal((await save({}, "alex")).status, 403);
  assert.equal((await save({ storeId: "birch" })).status, 400);
  assert.equal((await save({}, "owner", token("platform", "birch"))).status, 400);
  assert.equal((await save({ confirm: false })).status, 400);
  assert.equal((await save({ listPrice: -2 })).status, 400);
  assert.equal((await save({ listPrice: 3.1415 })).status, 400);
  assert.equal((await save({ expected: { ...original, itemId: "bad/path" } })).status, 400);
  for (const id of ["foreign", "sold", "gone", "held", "conflict", "similar"]) {
    assert.equal((await save({ expected: { ...original, itemId: id } })).status, 409);
  }
  assert.equal((await save({ expected: { ...original, listPrice: 9.99 } })).status, 409);
  assert.equal((await save({ signalId: general.id })).status, 409);
  assert.equal(changes.length, 0);
  assert.equal((await save({ quantityOnHand: 900, staffNote: "Injected" })).status, 200);
  assert.equal(changes.length, 1);
  const change = changes[0];
  assert.equal(change.id, item.id);
  assert.deepEqual(Object.keys(change.patch).sort(), ["changeLog", "listPrice", "priceLocked"]);
  assert.equal(change.patch.listPrice, 10.5);
  assert.equal(change.patch.priceLocked, false);
  assert.deepEqual(change.patch.changeLog?.map((c) => c.field), ["price", "lock"]);
  saved = [general];
  const noCards = await review.GET(request("/", token("platform", "alder")));
  assert.equal((await noCards.json()).matchedPrintings, 0);
  assert.equal(inventoryReads, 1);
  assert.equal(JSON.stringify(stock), before);
  console.log("PASS pricing review scope, active staff, read-only news, stock holds, focused review, explicit owner-only save");
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
