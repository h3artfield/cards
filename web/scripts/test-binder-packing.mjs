// node scripts/test-binder-packing.mjs [--paired] from web. No credentials or network calls.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import ts from "typescript";

const lib = new URL("../src/lib/collection/", import.meta.url);
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "./owned-index" && ctx.parentURL?.startsWith(lib.href)) {
      return { url: new URL("owned-index.ts", lib).href, shortCircuit: true, format: "commonjs" };
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.startsWith(lib.href) && url.endsWith(".ts")) {
      const source = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText;
      return { source, format: "commonjs", shortCircuit: true };
    }
    return next(url, ctx);
  },
});
const { packDecks, packingIntent } = createRequire(import.meta.url)("../src/lib/collection/packing.ts");

if (process.argv.includes("--paired")) {
  const data = JSON.parse(readFileSync(".cache/coach-eval/paired.json", "utf8"));
  assert(data.length > 0);
  // This cohort uses validated public names. Independently allocate physical copies
  // by the published card name so poisoned art-insert IDs cannot confirm themselves.
  const face = (s) => s.split(" // ")[0].trim().toLowerCase();
  const increment = (map, name, copies) => map.set(name, (map.get(name) ?? 0) + copies);
  const totals = { single: 0, pair: 0, portfolio: 0, incomplete: 0, missingMismatch: 0,
    sparesMismatch: 0, conflictsMismatch: 0, missingOvercount: 0, missingUndercount: 0 };
  for (const { decks, cards } of data) {
    const binder = new Map();
    for (const c of cards) {
      if (c.status === "owned" && !c.needsReview && c.category === "magic") {
        increment(binder, face(c.displayName), c.quantity);
      }
    }
    function check(lists) {
      const actual = packDecks(lists, cards);
      const demand = new Map(), users = new Map();
      for (const list of lists) {
        const used = new Set();
        for (const card of list.roster) {
          const name = face(card.name);
          increment(demand, name, card.copies);
          used.add(name);
        }
        for (const name of used) increment(users, name, 1);
      }
      const complete = lists.every(d => d.roster.reduce((n, c) => n + c.copies, 0) === 100);
      if (!complete) totals.incomplete++;
      assert.equal(actual.complete, complete);
      const missing = new Map(), extras = new Map(), shared = new Map();
      for (const name of new Set([...demand.keys(), ...binder.keys()])) {
        const have = binder.get(name) ?? 0;
        const needed = demand.get(name) ?? 0;
        if (needed > have) {
          missing.set(name, needed - have);
          if (users.get(name) > 1 && have > 0) shared.set(name, needed - have);
        } else if (complete && have > needed) extras.set(name, have - needed);
      }
      const wrong = (rows, field, expected) =>
        rows.length !== expected.size || rows.some(r => r[field] !== expected.get(face(r.name)));
      totals.missingMismatch += Number(wrong(actual.gaps, "gap", missing));
      totals.sparesMismatch += Number(wrong(actual.extras, "extra", extras));
      totals.conflictsMismatch += Number(wrong(actual.shared, "gap", shared));
      const delta = actual.missing - [...missing.values()].reduce((n, v) => n + v, 0);
      totals.missingOvercount += Math.max(0, delta);
      totals.missingUndercount += Math.max(0, -delta);
      assert.ok(actual.gaps.every(r => r.wanted === [...r.decks.values()].reduce((n, v) => n + v, 0)));
    }
    for (let i = 0; i < decks.length; i++) {
      check([decks[i]]);
      totals.single++;
      for (let j = i + 1; j < decks.length; j++) {
        check([decks[i], decks[j]]);
        totals.pair++;
      }
    }
    if (decks.length > 2) {
      check(decks);
      totals.portfolio++;
    }
  }
  console.log(totals);
  assert.equal(totals.missingMismatch + totals.sparesMismatch + totals.conflictsMismatch, 0);
  assert.equal(totals.missingOvercount + totals.missingUndercount, 0);
}

const deck = (key, name, oracleId) => ({
  key,
  roster: [{ name, oracleId, copies: 1 }, { name: "Plains", copies: 99 }],
});
const card = (displayName, oracleId, quantity = 1) => ({ displayName, status: "owned", oracleId, quantity });
const forest = deck("one", "Forest // Forest", "art");
const second = deck("two", "Forest", "playable");
const binder = [card("Plains", "plains", 198), card("Forest", "playable")];
const one = packDecks([forest], binder);
assert.equal(one.missing, 0);
assert.deepEqual(one.extras.map(r => r.name), ["Plains"]);
const both = packDecks([forest, second], binder);
assert.equal(both.missing, 1);
assert.equal(both.shared[0].name, "Forest");
assert.equal(both.shared[0].wanted, 2);
assert.equal(packDecks([second], [binder[0], card("Forest // Forest", "art")]).missing, 1);
assert.equal(packDecks([second], [binder[0], { ...binder[1], setName: "Kaldheim Art Series" }]).missing, 1);
assert.equal(packDecks([second], [binder[0], { ...binder[1], typeLine: "Token Creature — Forest" }]).missing, 1);
assert.equal(packDecks([second], [binder[0], { ...binder[1], needsReview: true }]).missing, 1);
assert.equal(packDecks([second], [binder[0], { ...binder[1], status: "sent_to_buyback" }]).missing, 1);
assert.equal(packDecks([second], [binder[0], { ...binder[1], category: "pokemon" }]).missing, 1);
const stale = packDecks([second], [binder[0], card("Forest", "other")]);
assert.equal(stale.missing, 1);
assert.equal(stale.ambiguous, 1);
assert.equal(stale.extras.length, 0);
const dual = deck("dual", "Fire // Ice", "split");
assert.equal(packDecks([dual], [binder[0], card("Fire", "split")]).missing, 0);
assert.equal(packDecks([dual], [binder[0], card("Fire // Ice")]).missing, 0);
const incomplete = packDecks([second, { key: "draft" }], binder);
assert.equal(incomplete.complete, false);
assert.equal(incomplete.extras.length, 0);
assert.equal(packingIntent("Can I sleeve these decks together?"), "shared");
assert.equal(packingIntent("Which cards can I safely trade after reserving my decks?"), "spares");
assert.equal(packingIntent("Can I build both decks without moving cards?"), "shared");
assert.equal(packingIntent("What can I buy for my deck?"), null);
console.log("Binder allocation checks passed.");

