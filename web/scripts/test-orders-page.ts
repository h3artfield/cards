/**
 * The Orders page: where an open buyback is, Retry and Cancel from the list,
 * finished buybacks and sales with their filters and sorts. The routes run for
 * real against the dev store in a scratch folder, never Firestore.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

for (const name of ["FIREBASE_SERVICE_ACCOUNT_KEY", "GOOGLE_APPLICATION_CREDENTIALS", "REQUIRE_FIRESTORE", "K_SERVICE", "ORDER_PROCESSING_WORKER"]) {
  delete process.env[name];
}

let passed = 0;
let failed = 0;

function assert(cond: boolean, msg: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ ${msg}`);
  }
}

const STORE = "test-store-orders-page";
const NOW = Date.parse("2026-11-17T18:00:00.000Z");
const minutesBefore = (m: number) => new Date(NOW - m * 60_000).toISOString();

async function pure() {
  const { describeOrderPipeline, describeProcessingStep } = await import("../src/lib/processing/order-pipeline-status");
  const base = { createdAt: minutesBefore(30), submittedAt: minutesBefore(20) };
  const at = (order: Record<string, unknown>, done = 3, total = 8) =>
    describeOrderPipeline({ order: { ...base, ...order } as never, cardCount: total, cardsProcessedCount: done, nowMs: NOW });

  console.log("where an open buyback is");
  const adding = at({ status: "scanning" }, 0, 2);
  assert(adding.state === "customer_adding" && adding.headline === "Customer adding cards (2 so far)", "a customer still scanning is not called processing");
  assert(adding.canCancel && !adding.canRetry, "it can be cancelled but there's nothing to retry");
  assert(at({ status: "draft" }, 0, 0).headline === "Customer hasn't added cards yet", "an empty draft says so");
  assert(!at({ status: "scanning", createdAt: minutesBefore(2) }).details.some((d) => d.includes("cancel")), "a draft opened 2 minutes ago doesn't suggest cancelling");
  assert(at({ status: "scanning", createdAt: minutesBefore(120) }).details.includes("If they've left, cancel it."), "a draft 2 hours old does");

  const running = at({ status: "processing", processingHeartbeatAt: minutesBefore(1), lastCompletedStep: "card_complete:c3" });
  assert(running.state === "processing" && running.headline === "Processing: 3 of 8 cards done", "busy: cards done of the total");
  assert(!running.canRetry, "a running order can't be retried (that would start a second worker)");
  assert(running.details.includes("Last step: Finished a card.") && running.details.includes("Last activity 1 minute ago."), "the panel says the last step and when");

  const stuck = at({ status: "processing", processingHeartbeatAt: minutesBefore(7) });
  assert(stuck.state === "stuck" && stuck.canRetry && stuck.canCancel, "nothing for 7 minutes is stuck, with Retry and Cancel");
  assert(stuck.headline === "Stuck: 3 of 8 cards done, nothing for 7 minutes", "the headline says how long");
  assert(stuck.details.includes("Nothing has happened for 5 minutes. Retry to start it again, or cancel the order."), "the panel says what to do, not how it works");
  assert(at({ status: "processing", processingHeartbeatAt: minutesBefore(2 * 24 * 60) }).headline.endsWith("nothing for 2 days"), "a long stall reads in days, not 2880 minutes");
  assert(at({ status: "submitted", processingHeartbeatAt: undefined, submittedAt: minutesBefore(6) }).state === "stuck", "submitted and never started is stuck too");
  assert(at({ status: "submitted", submittedAt: undefined, createdAt: minutesBefore(9) }).state === "stuck", "with no submit time, the created time counts");
  assert(at({ status: "processing", processingHeartbeatAt: minutesBefore(4) }).state === "processing", "4 minutes quiet is still processing");

  const garbled = at({ status: "processing", processingHeartbeatAt: "not a time", submittedAt: "nor this", createdAt: minutesBefore(30) });
  assert(garbled.state === "stuck" && !JSON.stringify(garbled).includes("NaN"), "an unreadable time is skipped, never printed as NaN");
  assert(at({ status: "processing", processingHeartbeatAt: minutesBefore(1) }, 10, 8).headline === "Processing: 8 of 8 cards done", "done never shows more than the total");

  const empty = at({ status: "processing", processingHeartbeatAt: minutesBefore(30) }, 0, 0);
  assert(empty.state === "no_cards" && !empty.canRetry && empty.canCancel, "an order with no cards offers Cancel, never a Retry that can't work");

  const failedJob = at({ status: "processing", processingHeartbeatAt: minutesBefore(1), lastCompletedStep: "job_failed" });
  assert(failedJob.state === "failed" && failedJob.canRetry, "one that hit an error can be retried at once");
  assert(failedJob.headline === "Stopped with an error after 3 of 8 cards done", "and says how far it got");

  assert(at({ status: "under_review" }).headline === "Needs your review", "under review: needs your review");
  assert(at({ status: "offer_ready" }).headline === "Offer sent, waiting for the customer", "offer ready: waiting for the customer");
  assert(at({ status: "accepted" }).headline === "Customer accepted: finish the purchase", "accepted: finish the purchase");
  assert(!at({ status: "accepted" }).canRetry && at({ status: "accepted" }).canCancel, "ready orders: Cancel, no Retry");
  assert(at({ status: "declined" }).state === "declined" && at({ status: "declined" }).canCancel, "a declined offer can be closed with Cancel");
  const paid = at({ status: "paid" });
  assert(paid.state === "closed" && !paid.canCancel && !paid.canRetry, "a paid order can't be cancelled or retried");
  assert(describeProcessingStep("card_processing:abc") === "Working on a card" && describeProcessingStep("mystery_step") === "Working", "steps read as words; an unknown one is just Working");

  const list = await import("../src/lib/admin/buyback-order-list");
  const row = (id: string, status: string, customerName: string, cardCount: number, when: string, paidAmount?: number) => ({
    order: { id, orderNumber: `BB-${id}`, status, createdAt: when, submittedAt: when, completedAt: when, purchaseAmount: paidAmount } as never,
    customerName,
    cardCount,
  });
  const rows = [
    row("1", "processing", "Avery Stone", 4, "2026-11-10T15:00:00.000Z"),
    row("2", "scanning", "Blake Fern", 9, "2026-11-12T15:00:00.000Z"),
    row("3", "paid", "Casey Moor", 5, "2026-11-11T15:00:00.000Z", 40),
    row("4", "cancelled", "Dana Reed", 7, "2026-11-13T15:00:00.000Z", 12),
    row("5", "paid", "Avery Stone", 2, "2026-10-01T15:00:00.000Z", 90),
  ];

  console.log("open buybacks");
  const open = list.filterOpenBuybacks(rows);
  assert(open.map((r) => r.order.id).join() === "2,1", "only unfinished orders, newest first");
  assert(list.filterOpenBuybacks(rows, { sort: "oldest" }).map((r) => r.order.id).join() === "1,2", "oldest first");
  assert(list.filterOpenBuybacks(rows, { search: "avery" }).map((r) => r.order.id).join() === "1", "search by customer");
  assert(list.filterOpenBuybacks(rows, { search: "bb-2" }).map((r) => r.order.id).join() === "2", "search by order number");

  console.log("bought");
  const bought = list.filterBoughtBuybacks(rows);
  assert(bought.map((r) => r.order.id).join() === "4,3,5", "paid and cancelled together, newest first (cancelled now counts as closed)");
  assert(list.filterBoughtBuybacks(rows, { result: "paid" }).map((r) => r.order.id).join() === "3,5", "paid only");
  assert(list.filterBoughtBuybacks(rows, { fromDay: "2026-11-01", toDay: "2026-11-30" }).length === 2, "a date range keeps only that range");
  assert(list.filterBoughtBuybacks(rows, { sort: "paid_high" }).map((r) => r.order.id).join() === "5,3,4", "highest paid first, a cancelled one paid nothing");
  assert(list.paidAmount(rows[3]!) === 0, "a cancelled order shows $0 paid");
}

async function sales() {
  const { groupSalesIntoOrders, filterAndSortSaleOrders } = await import("../src/lib/admin/sales-orders");
  const rec = (id: string, at: string, extra: Record<string, unknown>) =>
    ({ id, storeId: STORE, inventoryItemId: `inv-${id}`, at, shopDay: at.slice(0, 10), quantity: 1, unitPrice: 5, channel: "in_store", origin: "ticket", inferred: false, name: `Card ${id}`, recordedAt: at, ...extra }) as never;
  const records = [
    rec("a", "2026-11-15T17:00:00.000Z", { ticketId: "t1", unitPrice: 3.5, quantity: 2, setName: "Foundations", condition: "NM Foil" }),
    rec("b", "2026-11-15T17:00:01.000Z", { ticketId: "t1", unitPrice: 10 }),
    rec("c", "2026-11-16T12:00:00.000Z", { channel: "shopify", origin: "shopify_order", shopifyOrderId: "5551", unitPrice: 2 }),
    rec("d", "2026-11-14T12:00:00.000Z", { channel: "shopify", origin: "shopify_quantity", inferred: true, unitPrice: 1 }),
  ];
  const orders = groupSalesIntoOrders(records, new Map([["t1", { ticketNumber: "T-0012", customerName: "Elliot Vance" }]]));

  console.log("sold");
  assert(orders.length === 3, "two lines on one ticket are one sale");
  const ticket = orders.find((o) => o.kind === "ticket")!;
  assert(ticket.label === "Ticket T-0012" && ticket.customerName === "Elliot Vance", "a ticket shows its number and customer");
  assert(ticket.cardCount === 3 && ticket.total === 17 && ticket.at === "2026-11-15T17:00:01.000Z", "cards, total and the latest time add up");
  assert(orders.some((o) => o.label === "Shopify order 5551"), "a Shopify sale shows its order number");
  assert(orders.some((o) => o.kind === "single" && o.inferred), "a stock-drop sale stands alone and is marked");
  assert(filterAndSortSaleOrders(orders).map((o) => o.kind).join() === "shopify,ticket,single", "newest sale first by default");
  assert(filterAndSortSaleOrders(orders, { sort: "oldest" })[0]!.kind === "single", "oldest first");
  assert(filterAndSortSaleOrders(orders, { sort: "total_high" })[0]!.kind === "ticket", "highest total first");
  assert(filterAndSortSaleOrders(orders, { channel: "in_store" }).map((o) => o.kind).join() === "ticket", "in store only");
  assert(filterAndSortSaleOrders(orders, { channel: "online" }).length === 2, "online only");
  assert(filterAndSortSaleOrders(orders, { search: "foundations" }).map((o) => o.kind).join() === "ticket", "search finds a set name inside an order");
  assert(filterAndSortSaleOrders(orders, { search: "elliot" }).length === 1, "search finds the customer");
  assert(filterAndSortSaleOrders(orders, { search: "foil" }).map((o) => o.kind).join() === "ticket", "search finds a condition");

  const { storeDayKey } = await import("../src/lib/admin/buyback-order-list");
  assert(storeDayKey("2026-11-18T03:30:00.000Z") === "2026-11-17", "Bought days are the store's day (9:30 PM in Chicago is still the 17th)");
}

async function routes() {
  const { getAdminFirestore } = await import("../src/lib/firebase/admin");
  if (getAdminFirestore()) {
    console.error("Firestore is configured; this test only runs against memory.");
    process.exit(1);
  }
  const { NextRequest } = await import("next/server");
  const { createAdminSessionToken, COOKIE_NAME } = await import("../src/lib/auth/admin-session");
  const { dataStore } = await import("../src/lib/storage/data-store");
  const orderRoute = await import("../src/app/api/admin/orders/[id]/route");
  const salesRoute = await import("../src/app/api/admin/sales/route");
  const { processOrderSubmission } = await import("../src/lib/processing/process-order-submission");
  const { createSaleRecordStore } = await import("../src/lib/inventory/sale-records");

  const cookie = `${COOKIE_NAME}=${encodeURIComponent(createAdminSessionToken({ userId: "u-test", email: "owner@example.test", role: "store", storeId: STORE } as never))}`;
  const req = (p: string, method: string, body?: unknown) =>
    new NextRequest(`http://localhost${p}`, { method, headers: { cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const patch = (id: string, body: unknown) => orderRoute.PATCH(req(`/api/admin/orders/${id}`, "PATCH", body), { params: Promise.resolve({ id }) });

  const now = new Date().toISOString();
  const order = (id: string, extra: Record<string, unknown>) =>
    ({ id, storeId: STORE, customerId: "cust-1", orderNumber: `BB-${id}`, status: "processing", createdAt: now, submittedAt: now, processingHeartbeatAt: now, ...extra }) as never;

  console.log("retry and cancel from the list");
  await dataStore.saveOrder(order("run", {}));
  const retryRunning = await patch("run", { action: "retry_processing" });
  assert(retryRunning.status === 409, "Retry on an order that's still working is refused");
  assert((await dataStore.getOrder("run"))!.lastCompletedStep !== "staff_retry", "and leaves it alone");

  const cancelled = await patch("run", { action: "cancel_sale" });
  assert(cancelled.status === 200 && (await dataStore.getOrder("run"))!.status === "cancelled", "Cancel closes an order that's processing");
  await processOrderSubmission("run", { attemptId: "late", workerMode: "after" });
  assert((await dataStore.getOrder("run"))!.status === "cancelled", "a worker still running afterwards can't reopen it");
  assert((await patch("run", { action: "cancel_sale" })).status === 400, "cancelling twice is refused");

  await dataStore.saveOrder(order("empty", { processingHeartbeatAt: new Date(Date.now() - 30 * 60_000).toISOString() }));
  const retryEmpty = await patch("empty", { action: "retry_processing" });
  assert(retryEmpty.status === 409 && (await dataStore.getOrder("empty"))!.lastCompletedStep !== "staff_retry", "Retry on an order with no cards is refused, so it can't loop");

  console.log("a replaced worker stops");
  await dataStore.upsertCustomer({ id: "cust-1", storeId: STORE, firstName: "Avery", lastName: "Stone", email: "avery@example.test", createdAt: now } as never);
  await dataStore.saveCard({ id: "card-w1", orderId: "old", storeId: STORE, status: "processed", frontImageUrl: "https://example.test/front.jpg", backImageUrl: "https://example.test/back.jpg", createdAt: now } as never);
  await dataStore.saveOrder(order("old", { processingAttemptId: "attempt-new", lastCompletedStep: "staff_retry" }));
  await processOrderSubmission("old", { attemptId: "attempt-old", workerMode: "after" });
  const afterOld = (await dataStore.getOrder("old"))!;
  assert(afterOld.status === "processing" && afterOld.lastCompletedStep === "staff_retry", "a worker whose attempt was replaced by a Retry writes nothing");
  await processOrderSubmission("old", { attemptId: "attempt-new", workerMode: "after" });
  const afterNew = (await dataStore.getOrder("old"))!;
  assert(afterNew.lastCompletedStep === "order_finalized" && afterNew.status !== "processing", "the current attempt finishes the order");

  await dataStore.saveOrder(order("other", { storeId: "someone-else" }));
  assert((await patch("other", { action: "cancel_sale" })).status === 403, "another store's order can't be cancelled");
  assert((await dataStore.getOrder("other"))!.status === "processing", "and stays as it was");

  console.log("sales route");
  const store = createSaleRecordStore();
  const sale = (id: string, storeId: string, day: string) =>
    store.put({ id, storeId, inventoryItemId: `inv-${id}`, at: `${day}T15:00:00.000Z`, shopDay: day, quantity: 1, unitPrice: 4, channel: "in_store", origin: "ticket", inferred: false, name: `Card ${id}`, recordedAt: now });
  await sale("s1", STORE, "2026-11-10");
  await sale("s2", STORE, "2026-11-12");
  await sale("s3", STORE, "2026-09-01");
  await sale("s4", "someone-else", "2026-11-11");
  const got = await salesRoute.GET(req("/api/admin/sales?from=2026-11-01&to=2026-11-30", "GET"));
  const body = (await got.json()) as { orders?: Array<{ label: string }> };
  assert(got.status === 200 && body.orders?.map((o) => o.label).sort().join() === "Card s1,Card s2", "only this store's sales in the range");
  assert((await salesRoute.GET(req("/api/admin/sales?from=2026-11-30&to=2026-11-01", "GET"))).status === 400, "a backwards range is refused");
  assert((await salesRoute.GET(req("/api/admin/sales?from=yesterday", "GET"))).status === 400, "a date that isn't a date is refused");
  assert((await salesRoute.GET(req("/api/admin/sales?from=2024-01-01&to=2026-11-30", "GET"))).status === 400, "more than a year is refused");
  assert((await salesRoute.GET(req("/api/admin/sales?from=2026-02-30&to=2026-03-05", "GET"))).status === 400, "a day that doesn't exist is refused");
  assert((await salesRoute.GET(req("/api/admin/sales?from=2026-13-45", "GET"))).status === 400, "nor a month that doesn't");
  const onlyTo = await salesRoute.GET(req("/api/admin/sales?to=2026-11-12", "GET"));
  const onlyToBody = (await onlyTo.json()) as { fromDay?: string; orders?: Array<{ label: string }> };
  assert(onlyTo.status === 200 && onlyToBody.fromDay === "2026-10-14", "only an end date: the 30 days before it, not an error");
  assert(onlyToBody.orders?.map((o) => o.label).sort().join() === "Card s1,Card s2", "and the right sales in them");
}

async function main() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "orders-page-test-"));
  const home = process.cwd();
  process.chdir(scratch);
  try {
    await pure();
    await sales();
    await routes();
  } finally {
    process.chdir(home);
    const file = path.join(scratch, ".data", "dev-store.json");
    if (fs.existsSync(file)) fs.unlinkSync(file);
    if (fs.existsSync(path.join(scratch, ".data"))) fs.rmdirSync(path.join(scratch, ".data"));
    fs.rmdirSync(scratch);
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
