/**
 * The "ask the assistant about this customer" request: who hears it, what is dropped, and what the drawer does
 * with the id. Run: npx tsx scripts/test-assistant-open-request.ts
 */
import assert from "node:assert/strict";
import { ASSISTANT_MAX_PICKED, askAssistantAbout, assistantIsListening, onAssistantOpenRequest, readAssistantOpenRequest, resolveAskedPick, watchAssistantListening } from "../src/lib/shop-assistant/open-request";

// Nobody listening: the request goes nowhere and says so.
assert.equal(assistantIsListening(), false);
assert.equal(askAssistantAbout("c1"), false);

// What counts as an id.
assert.deepEqual(readAssistantOpenRequest("  c1 "), { customerId: "c1" });
for (const bad of [undefined, null, 7, {}, ["c1"], "", "   ", "x".repeat(201)]) assert.equal(readAssistantOpenRequest(bad), null, `dropped: ${String(bad).slice(0, 20)}`);

// A listener hears it; watchers are told when listening starts and stops.
let told = 0;
const stopWatching = watchAssistantListening(() => { told += 1; });
const heard: string[] = [];
const stop = onAssistantOpenRequest((request) => heard.push(request.customerId));
assert.equal(told, 1);
assert.equal(assistantIsListening(), true);
assert.equal(askAssistantAbout("c1"), true);
assert.deepEqual(heard, ["c1"]);
for (const bad of [undefined, 7, "", { customerId: "c1" }]) assert.equal(askAssistantAbout(bad), false);
assert.deepEqual(heard, ["c1"], "an unusable id reaches no listener");

// A listener that throws does not break the asking page or the other listeners; a listener cannot change what the next one gets.
const stopBad = onAssistantOpenRequest((request) => { (request as { customerId: string }).customerId = "changed"; throw new Error("boom"); });
const later: string[] = [];
const stopLater = onAssistantOpenRequest((request) => later.push(request.customerId));
assert.equal(askAssistantAbout("c2"), true);
assert.deepEqual([heard, later], [["c1", "c2"], ["c2"]]);
stopBad(); stopLater();

// Stopping: no more requests, watchers told once, a second stop is harmless.
const before = told;
stop(); stop();
assert.equal(told, before + 1);
assert.equal(assistantIsListening(), false);
assert.equal(askAssistantAbout("c3"), false);
assert.deepEqual(heard, ["c1", "c2"]);
stopWatching();
const quiet = onAssistantOpenRequest(() => {}); quiet();
assert.equal(told, before + 1, "a watcher that stopped hears nothing more");

// What the drawer does with an asked-for id.
const known = new Set(["c1", "c2", "c3", "c4", "c5", "c6"]);
assert.deepEqual(resolveAskedPick({ asked: null, listLoaded: true, knownIds: known, picked: [] }), { state: "none" });
assert.deepEqual(resolveAskedPick({ asked: "c1", listLoaded: false, knownIds: new Set(), picked: [] }), { state: "waiting" }, "nothing is picked before the store's list is in");
assert.deepEqual(resolveAskedPick({ asked: "c1", listLoaded: true, knownIds: known, picked: [] }), { state: "picked", id: "c1" });
assert.deepEqual(resolveAskedPick({ asked: "other-store-customer", listLoaded: true, knownIds: known, picked: [] }), { state: "unknown" }, "an id that is not in this store's list picks nobody");
assert.deepEqual(resolveAskedPick({ asked: "c1", listLoaded: true, knownIds: known, picked: ["c2", "c1"] }), { state: "already", id: "c1" });
assert.equal(ASSISTANT_MAX_PICKED, 5);
assert.deepEqual(resolveAskedPick({ asked: "c6", listLoaded: true, knownIds: known, picked: ["c1", "c2", "c3", "c4", "c5"] }), { state: "full", id: "c6" });
assert.deepEqual(resolveAskedPick({ asked: "c5", listLoaded: true, knownIds: known, picked: ["c1", "c2", "c3", "c4"] }), { state: "picked", id: "c5" });
assert.deepEqual(resolveAskedPick({ asked: "c1", listLoaded: true, knownIds: new Map([["c1", {}]]), picked: [] }), { state: "picked", id: "c1" }, "a Map of the list works too");

console.log("assistant open request: all assertions passed");
