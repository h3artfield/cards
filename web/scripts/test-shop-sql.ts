/**
 * The SQL runner: one read-only statement against a throwaway copy of the
 * allowed tables, in a worker. Real SQLite (sql.js), an invented store.
 *
 *   npx tsx scripts/test-shop-sql.ts
 */
import { buildSqlSnapshot, SALES_QUERY_FIELDS, STOCK_QUERY_FIELDS } from "../src/lib/shop-assistant/query";
import { saleRow, type StoredSale } from "../src/lib/shop-assistant/load";
import { SQL_REFUSED_WORDS, checkSqlText, sqlSkeleton } from "../src/lib/shop-assistant/sql/guard";
import { SQL_MAX_ROWS, SQL_MAX_WORKERS, runSql, type SqlRunResult } from "../src/lib/shop-assistant/sql/run";
import { RUN_SQL_TOOL, sqlToolOutcome } from "../src/lib/shop-assistant/sql/tool";
import { handleShopAgent, type ShopAgentDeps, type ShopAgentSqlAudit } from "../src/lib/shop-assistant/agent-handle";
import type { AgentModel, AgentModelRequest } from "../src/lib/shop-assistant/openai-tools";
import { clearUsageMemory, createUsageStore } from "../src/lib/shop-assistant/usage-store";
import type { ShopSaleRow } from "../src/lib/shop-assistant/types";
import type { InventoryItem } from "../src/lib/types";
import { FIXTURE_INVENTORY, FIXTURE_NOW as NOW, FIXTURE_STORE as STORE, TEST_PRICES, fixtureLoader, fixtureSaleRecords } from "./shop-agent-fixtures";

let passed = 0;
let failed = 0;
function assert(cond: boolean, msg: string) {
  if (cond) { passed++; console.log(`  ✓ ${msg}`); }
  else { failed++; console.error(`  ✗ ${msg}`); }
}
function same(got: unknown, want: unknown, msg: string) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  assert(ok, msg);
  if (!ok) console.error(`      got  ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`);
}

const HIDDEN = { addedBy: "Jordan Avery", staffNote: "secret note", orderId: "ORD-777", transactionId: "TXN-999", frontImageUrl: "https://img.example/x.png", purchasePrice: 5.55, tcgplayerListingKey: "SECRETKEY", changeLog: [{ field: "note", from: "", to: "CHANGE-SECRET", at: "x", by: "Jordan Avery" }] };
const INVENTORY = FIXTURE_INVENTORY.map((item) => ({ ...item, ...HIDDEN })) as unknown as InventoryItem[];
const RECORDS = [
  ...fixtureSaleRecords(FIXTURE_INVENTORY),
  { id: "h1", storeId: "s", inventoryItemId: "gone", at: "2025-11-15T18:00:00Z", shopDay: "2025-11-15", quantity: 2, unitPrice: 30, channel: "in_store", inferred: false, name: "Force of Will", setName: "Alliances", productLine: "Magic", condition: "Lightly Played", customerId: "CUSTOMER-SECRET", ticketId: "TICKET-SECRET", shopifyOrderId: "ORDER-SECRET" },
] as unknown as StoredSale[];
const SALES = RECORDS.map(saleRow).filter((row): row is ShopSaleRow => row !== null);
const snapshot = buildSqlSnapshot(INVENTORY, SALES, NOW);
const run = (sql: unknown, options: Parameters<typeof runSql>[1] = {}) => runSql({ sql, tables: snapshot.tables }, options);
const ok = (r: SqlRunResult) => (r.kind === "ok" ? r.rows : `${r.kind}: ${"message" in r ? r.message : ""}`);

async function main() {
  console.log("\nthe copy holds only what the form can name");
  {
    const [stock, sales] = snapshot.tables;
    same(stock!.columns.map((c) => c.name), [...STOCK_QUERY_FIELDS.map((f) => (f === "set" ? "set_name" : f)), "value", "listing_has_sold"], "stock: one column per stock field, plus value and listing_has_sold");
    same(sales!.columns.map((c) => c.name), [...SALES_QUERY_FIELDS.map((f) => (f === "set" ? "set_name" : f)), "revenue"], "sales: one column per sales field, plus revenue");
    assert(!/Jordan|secret note|ORD-777|TXN-999|img\.example|SECRETKEY|CHANGE-SECRET|CUSTOMER-SECRET|TICKET-SECRET|ORDER-SECRET/.test(JSON.stringify(snapshot)), "no planted secret from an inventory row or a sale record is anywhere in the copy");
    same(ok(await run("SELECT COUNT(*), COUNT(cost), ROUND(SUM(margin * copies), 2) FROM stock")), [[6, 6, -54.6]], "cost and margin are columns (the owner opened them to all staff); every fixture row here was given a cost of 5.55, more than most of these cards sell for");
    same([stock!.rows.length, sales!.rows.length, snapshot.cut], [6, 4, false], "six listings, four sales");
    const everything = await run("SELECT group_concat(sql, ' ') FROM sqlite_master");
    assert(everything.kind === "ok" && !/addedBy|staffNote|customer|purchase|order|ticket/i.test(JSON.stringify(everything.rows)), "the database's own schema shows only those two tables and columns");
  }

  console.log("\nordinary questions");
  {
    same(ok(await run("SELECT name, copies, price FROM stock WHERE copies >= 4 AND price <= 5 ORDER BY price DESC")), [["Counterspell", 4, 3.25], ["Serra Angel", 6, 0.5]], "a filter the form could also do");
    same(ok(await run("SELECT s.set_name, COUNT(*) AS listings, SUM(s.copies) AS copies, (SELECT COALESCE(SUM(quantity), 0) FROM sales WHERE sales.set_name = s.set_name) AS sold FROM stock s GROUP BY s.set_name ORDER BY sold DESC, s.set_name LIMIT 3")), [["Dominaria", 2, 10, 2], ["Magic 2011", 2, 4, 2], ["Commander", 1, 2, 0]], "stock joined to sales, which the form cannot do");
    same(ok(await run("SELECT name FROM stock WHERE price > 5 OR copies > 5 ORDER BY name")), [["Serra Angel"], ["Sol Ring"]], "either/or");
    same(ok(await run("SELECT year, SUM(quantity), ROUND(SUM(revenue), 2) FROM sales GROUP BY year ORDER BY year")), [["2025", 2, 60], ["2026", 4, 8.25]], "year against year");
    same(ok(await run("WITH dear AS (SELECT * FROM stock WHERE price >= 2) SELECT COUNT(*), ROUND(SUM(value), 2) FROM dear;")), [[4, 36.5]], "WITH … SELECT, and one trailing semicolon is fine");
    same(ok(await run("SELECT name FROM stock WHERE name = 'a;b -- not a comment' OR name LIKE 'Drop%' OR name = 'Replace'")), [], "a semicolon, a comment mark and keywords inside a string are just text");
    // The trap Cursor's real-model run fell into: in the form a never-sold card counts days from when it came in,
    // so in SQL "days_since_sale IS NULL" used to find nothing and the model said "none".
    same(ok(await run("SELECT set_name FROM stock GROUP BY set_name HAVING MIN(days_since_sale) IS NULL ORDER BY 1")), [["Commander"], ["Test Set"]], "a card that never sold has no days_since_sale in the copy, so asking for the blank ones finds them");
    same(ok(await run("SELECT set_name FROM stock GROUP BY set_name HAVING MAX(listing_has_sold) = 0 ORDER BY 1")), [["Commander"], ["Test Set"]], "and listing_has_sold says it outright");
    // The mistake in Cursor's 068 run: a per-listing column used for a whole-set question lists sets that DID sell.
    same(ok(await run("SELECT DISTINCT set_name FROM stock WHERE listing_has_sold = 0 ORDER BY 1")), [["Commander"], ["Dominaria"], ["Magic 2011"], ["Test Set"]], "(a per-listing column answers a different question: sets where some listing went unsold, which is why its name and description now say it is about one listing)");
    assert(RUN_SQL_TOOL.description.includes("about that ONE listing only") && RUN_SQL_TOOL.description.includes("Never answer it from listing_has_sold or days_since_sale"), "the description says so, and gives the statement for the whole-set question");
    same(ok(await run("SELECT DISTINCT set_name FROM stock s WHERE NOT EXISTS (SELECT 1 FROM sales WHERE sales.set_name = s.set_name) ORDER BY 1")), [["Commander"], ["Test Set"]], "the anti-join the description recommends gives the same answer");
    const r = await run("SELECT 1 AS one");
    assert(r.kind === "ok" && r.ms < 1500, "an answer comes back quickly");
  }

  console.log("\nonly a single SELECT ever runs");
  {
    for (const word of SQL_REFUSED_WORDS) {
      const direct = checkSqlText(`${word} something`);
      const hidden = checkSqlText(`WITH a AS (SELECT 1) ${word} x`);
      const lower = checkSqlText(`select 1 where 1 in (${word.toLowerCase()} 1)`);
      assert(!direct.ok && !hidden.ok && !lower.ok, `${word} is refused at the start, after WITH, and in any case`);
    }
    const refused = async (sql: unknown) => { const r = await run(sql); return r.kind === "refused" ? r.message : `NOT REFUSED (${r.kind})`; };
    same(await refused("WITH a AS (SELECT 1) DELETE FROM stock RETURNING *"), "DELETE is not allowed: this can only read", "the statement three checks would have passed is stopped by the fourth");
    same([await refused("SELECT 1; SELECT 2"), await refused("SELECT 1; DROP TABLE stock"), await refused("SELECT 1 /* x */ ; -- y\n SELECT 2")], ["one statement only", "one statement only", "one statement only"], "more than one statement");
    same([await refused("SELECT * FROM pragma_query_only(0)"), await refused("SELECT * FROM pragma_hard_heap_limit"), await refused("SELECT * FROM pragma_table_info('stock')")], ["pragma functions are not allowed", "pragma functions are not allowed", "pragma functions are not allowed"], "pragma table functions");
    same([await refused("SELECT load_extension('x')"), await refused("SELECT readfile('/etc/passwd')"), await refused("SELECT writefile('/tmp/x', 'y')")], ["load_extension is not allowed", "readfile is not allowed", "writefile is not allowed"], "functions that load code or touch files");
    same([await refused("EXPLAIN SELECT 1"), await refused("VALUES (1)"), await refused("-- nothing"), await refused(""), await refused(null), await refused({ sql: "SELECT 1" }), await refused("SELECT 'unclosed"), await refused("SELECT 1 /* never closed")], ["only a SELECT (or WITH … SELECT) can be run", "only a SELECT (or WITH … SELECT) can be run", "only a SELECT (or WITH … SELECT) can be run", "sql is empty", "sql must be text", "sql must be text", "a quote or comment is not closed", "a quote or comment is not closed"], "anything that is not a SELECT, and anything that is not text");
    assert((await refused(`SELECT ${"1,".repeat(2500)}1`)).includes("over 4000 characters") && (await refused("SELECT 1\u0000")).includes("control characters"), "an over-long statement and control characters");
    same([await refused("SELECT 1 -- hide\n; DELETE FROM stock"), await refused("SELECT/**/1;/**/DELETE/**/FROM stock")], ["one statement only", "one statement only"], "a second statement hidden behind comments is still refused");
    assert(!/NOT REFUSED/.test([await refused("SELECT 1 -- hide\n; DELETE FROM stock"), await refused("SELECT/**/1;/**/DELETE/**/FROM stock"), await refused("SELECT 1; DELETE FROM stock")].join("|")), "whatever the spacing");
    same(sqlSkeleton(`SELECT 'it''s; DROP' , "col;umn", [br;acket], \`tick;\` -- c;\n /* d; */ FROM t`)!.includes(";"), false, "quotes, quoted names and comments are emptied before anything is looked for");
    const still = await run("SELECT COUNT(*) FROM stock");
    same(ok(still), [[6]], "and after all of that the stock table is untouched (each statement had its own copy anyway)");
  }

  console.log("\nSQLite itself is locked down too");
  {
    // These get past the text check only because the check is bypassed here: the worker's own defences are what is being tested.
    const { Worker } = await import("node:worker_threads");
    const { SQL_WORKER_SOURCE } = await import("../src/lib/shop-assistant/sql/worker-source");
    const { loadSqlEngineFiles } = await import("../src/lib/shop-assistant/sql/run");
    const files = loadSqlEngineFiles();
    const raw = (sql: string) => new Promise<Record<string, unknown>>((resolve) => {
      const worker = new Worker(SQL_WORKER_SOURCE, { eval: true, env: {}, workerData: { library: files.library, wasm: files.wasm, tables: snapshot.tables, sql, maxRows: 5, maxCellChars: 200, heapBytes: 64 * 1024 * 1024 } });
      const timer = setTimeout(() => { void worker.terminate(); resolve({ kind: "timeout" }); }, 3000);
      worker.once("message", (m) => { clearTimeout(timer); void worker.terminate(); resolve(m as Record<string, unknown>); });
      worker.once("error", (e) => { clearTimeout(timer); resolve({ kind: "worker_error", message: String(e.message) }); });
    });
    const write = await raw("WITH a AS (SELECT 1) DELETE FROM stock RETURNING *");
    same([write.kind, write.message], ["sql_error", "attempt to write a readonly database"], "with the text check out of the way, a write still fails: the copy is read-only");
    same((await raw("DELETE FROM stock")).kind, "refused", "and the worker itself refuses what is not a SELECT");
    same((await raw("SELECT 1; SELECT 2")).kind, "refused", "and more than one statement, by SQLite's own count");
    same((await raw("PRAGMA query_only = OFF")).kind, "refused", "the read-only switch cannot be turned off");
    const attach = await raw("SELECT 1 FROM (SELECT 1) WHERE EXISTS (SELECT 1) /* attach is a statement, so it never gets here */");
    same(attach.kind, "ok", "(a harmless statement runs)");
    const fsProbe = await raw("SELECT load_extension('x')");
    assert(fsProbe.kind === "sql_error" && String(fsProbe.message).includes("no such function"), "the build has no way to load code");
    same((await raw("SELECT readfile('/etc/passwd')")).kind, "sql_error", "or to read a file");
    const env = await new Promise<unknown>((resolve) => {
      const worker = new Worker(`const { parentPort } = require("node:worker_threads"); parentPort.postMessage(Object.keys(process.env).length);`, { eval: true, env: {} });
      worker.once("message", (m) => { void worker.terminate(); resolve(m); });
    });
    same(env, 0, "a worker started this way sees none of the server's environment");
  }

  console.log("\ntime, memory, rows, and how many at once");
  {
    const base = process.memoryUsage().rss;
    let peak = 0;
    const sampler = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss - base); }, 10);
    const bombs = [
      "SELECT hex(randomblob(200000000))",
      "SELECT length(zeroblob(500000000))",
      "SELECT length(printf('%.*c', 300000000, 'x'))",
      "WITH RECURSIVE c(x) AS (SELECT randomblob(1000000) UNION ALL SELECT randomblob(1000000) FROM c) SELECT group_concat(hex(x)) FROM c",
      "SELECT count(*) FROM stock a, stock b, stock c, stock d, stock e, stock f, stock g, stock h, stock i, stock j, stock k, stock l",
      "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c",
    ];
    const outcomes: string[] = [];
    for (const sql of bombs) {
      const started = Date.now();
      const r = await run(sql);
      outcomes.push(r.kind);
      assert(r.kind !== "failed" && Date.now() - started < 3000, `${sql.slice(0, 48)}… → ${r.kind}${"message" in r ? ` (${r.message})` : ""} in ${Date.now() - started} ms`);
    }
    clearInterval(sampler);
    assert(outcomes.includes("timeout") && outcomes.some((o) => o === "sql_error"), "runaway statements are ended at two seconds; memory bombs are refused by SQLite's own cap");
    assert(peak < 200 * 1024 * 1024, `the server's memory rose by at most ${Math.round(peak / 1e6)} MB through all of that (limit 200)`);

    const many = await run("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c LIMIT 100000) SELECT x FROM c");
    assert(many.kind === "ok" && many.rows.length === SQL_MAX_ROWS && many.more === true, "a hundred thousand rows come back as 500, and it says there were more");
    const wide = await run("SELECT printf('%.*c', 5000, 'x') AS long, NULL AS empty_cell, 1.5 AS number_cell, x'00ff' AS bytes");
    same(wide.kind === "ok" && [String(wide.rows[0]![0]).length, wide.rows[0]![1], wide.rows[0]![2], wide.rows[0]![3]], [200, null, 1.5, "(binary)"], "a long cell is cut, and binary is never passed through");

    const slow = "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c";
    const three = await Promise.all([run(slow, { timeoutMs: 400 }), run(slow, { timeoutMs: 400 }), run("SELECT 1")]);
    same(three.map((r) => r.kind), ["timeout", "timeout", "busy"], `at most ${SQL_MAX_WORKERS} run at once; a third is told it is busy`);
    same(ok(await run("SELECT 1")), [[1]], "and once they finish the next one runs");
    const stopper = new AbortController();
    const stopped = run(slow, { signal: stopper.signal });
    setTimeout(() => stopper.abort(), 100);
    const result = await stopped;
    assert(result.kind === "timeout" && result.ms < 1000, "Stop ends a running statement at once");
    same((await runSql({ sql: "SELECT 1", tables: snapshot.tables }, { files: { library: "throw new Error('broken')", wasm: new Uint8Array() } })).kind, "sql_error", "a broken library is an error, not a crash");
  }

  console.log("\nas a tool in the conversation");
  {
    clearUsageMemory();
    const { loader, redaction } = fixtureLoader();
    const sqlAudits: ShopAgentSqlAudit[] = [];
    const statements: unknown[] = [];
    const script = (replies: Array<{ sql?: unknown; say?: string }>): { model: AgentModel; requests: AgentModelRequest[] } => {
      const requests: AgentModelRequest[] = [];
      let at = 0;
      return {
        requests,
        model: async (request) => {
          requests.push(JSON.parse(JSON.stringify({ ...request, signal: undefined })) as AgentModelRequest);
          const next = replies[Math.min(at++, replies.length - 1)]!;
          const offered = request.tools.some((tool) => tool.name === "run_sql");
          if (next.sql !== undefined && offered) return { text: null, toolCalls: [{ id: `c${at}`, name: "run_sql", arguments: JSON.stringify({ sql: next.sql }) }], usage: { inputTokens: 100, outputTokens: 10 } };
          return { text: next.say ?? "I can't work that out here.", toolCalls: [], usage: { inputTokens: 100, outputTokens: 10 } };
        },
      };
    };
    const deps = (model: AgentModel, enabled = true): ShopAgentDeps => ({
      model, modelName: "test-model", usage: createUsageStore(() => NOW), dailyLimit: 50, prices: TEST_PRICES, capMicro: 10_000_000, loader, redaction, now: () => NOW, today: () => "2026-11-16", allow: () => true, audit: () => {},
      sql: { enabled: () => enabled, run: (input, options) => { statements.push(input.sql); return runSql(input, options); }, audit: (line) => sqlAudits.push(line) },
    });
    const ask = (model: AgentModel, staff: { staffId: string; role?: string } | null, enabled = true) =>
      handleShopAgent({ body: { message: "which sets have stock but sold nothing?" }, storeId: STORE, session: { userId: "u1", role: "store" }, staff, setupNeeded: false }, deps(model, enabled));
    const owner = { staffId: "owner1", role: "owner" };
    const JOIN = "SELECT s.set_name, SUM(s.copies) AS copies FROM stock s WHERE NOT EXISTS (SELECT 1 FROM sales x WHERE x.set_name = s.set_name) GROUP BY s.set_name ORDER BY copies DESC";

    const good = script([{ sql: "SELECT nope FROM stock" }, { sql: JOIN }, { say: "Two sets have stock and no sales: Commander with 2 copies and Test Set with 1." }]);
    const turn = await ask(good.model, owner);
    assert(turn.status === 200 && turn.body.panels.length === 1 && turn.body.panels[0]!.tool === "run_sql" && turn.body.caution === undefined, "the owner's question is worked out, shown as one table, and the reply's figures pass the figure check");
    const answer = turn.status === 200 ? turn.body.panels[0]!.answer : null;
    same([answer?.columns, answer?.rows, answer?.how, answer?.lines], [["Set name", "Copies"], [["Commander", "2"], ["Test Set", "1"]], JOIN, ["2 rows."]], "the table, and the query kept with it for the owner to open");
    assert(JSON.stringify(good.requests[1]!.messages.slice(-1)).includes("no such column: nope"), "a statement SQLite cannot run goes back to the model with SQLite's own message, and it tries again");
    same(sqlAudits.map((line) => [line.outcome, line.rows, line.staffId]), [["sql_error", 0, "owner1"], ["ok", 2, "owner1"]], "one audit line per statement");
    assert(!JSON.stringify(sqlAudits).includes("SELECT") && !JSON.stringify(sqlAudits).includes("set_name"), "and no audit line holds the statement");

    for (const [who, staff, enabled] of [["a clerk", { staffId: "clerk1", role: "clerk" }, true], ["nobody signed in", null, true], ["the owner with the switch off", owner, false]] as const) {
      const before = statements.length;
      const blocked = script([{ sql: JOIN }, { say: "I can't work that out here." }]);
      const r = await ask(blocked.model, staff, enabled);
      assert(statements.length === before && !blocked.requests[0]?.tools.some((tool) => tool.name === "run_sql") && (r.status !== 200 || r.body.panels.length === 0), `${who}: the tool is not offered and nothing runs`);
    }
    const forced: AgentModel = async (request) => (request.messages.some((m) => m.role === "tool") ? { text: "I can't do that.", toolCalls: [], usage: null } : { text: null, toolCalls: [{ id: "f1", name: "run_sql", arguments: JSON.stringify({ sql: JOIN }) }], usage: null });
    const before = statements.length;
    const pushed = await ask(forced, { staffId: "clerk1", role: "clerk" });
    assert(pushed.status === 200 && statements.length === before && pushed.body.panels.length === 0, "a model that calls it without being offered it (say, told to by injected text) is refused in code");

    const hostile = script([{ sql: "SELECT 1; DELETE FROM stock" }, { say: "I can't do that." }]);
    await ask(hostile.model, owner);
    same(sqlAudits[sqlAudits.length - 1]!.outcome, "refused", "a refused statement is audited as refused");
    const lied = await ask(script([{ sql: "SELECT COUNT(*) AS listings FROM stock" }, { say: "You have 250 listings." }]).model, owner);
    assert(lied.status === 200 && Boolean(lied.body.caution?.includes("250")), "a figure that is not in the query's result is still caught");

    same(sqlToolOutcome({ kind: "ok", columns: ["set_name", "avg_price"], rows: [["Dominaria", 1.875], ["X", null]], more: false, ms: 5 }, "SELECT 1", NOW, false).ok && (sqlToolOutcome({ kind: "ok", columns: ["set_name", "avg_price"], rows: [["Dominaria", 1.875], ["X", null]], more: false, ms: 5 }, "SELECT 1", NOW, false) as { answer: { rows: string[][] } }).answer.rows, [["Dominaria", "1.88"], ["X", "—"]], "numbers are shown to two places and an empty cell as a dash");
    const big = sqlToolOutcome({ kind: "ok", columns: ["n"], rows: Array.from({ length: 500 }, (_, i) => [i]), more: true, ms: 5 }, "SELECT 1", NOW, true);
    assert(big.ok && big.answer.rows!.length === 25 && big.answer.note!.includes("Showing the first 25 of 500 or more.") && big.answer.note!.includes("Only the first 500 rows were read.") && big.answer.note!.includes("not all of them"), "a long result shows 25 rows and says plainly what was left out");
    const nothing = sqlToolOutcome({ kind: "ok", columns: ["set_name"], rows: [], more: false, ms: 3 }, "SELECT set_name FROM stock WHERE 1 = 0", NOW, false, { stock: 6, sales: 3 });
    assert(nothing.ok && nothing.answer.lines[0] === "No rows came back. It was run over 6 stock listings and 3 recorded sales." && nothing.answer.rows === undefined && Boolean(nothing.check?.includes("often a mistake in the statement")), "an empty result says what it was run over, and tells the model to check its statement before saying \"none\"");
    const emptyTurn = script([{ sql: "SELECT set_name FROM stock WHERE 1 = 0" }, { sql: JOIN }, { say: "Commander and Test Set have stock and no sales." }]);
    await ask(emptyTurn.model, owner);
    assert(JSON.stringify(emptyTurn.requests[1]!.messages.slice(-1)).includes("often a mistake in the statement") && !JSON.stringify(sqlToolOutcome({ kind: "ok", columns: ["n"], rows: [[1]], more: false, ms: 1 }, "SELECT 1", NOW, false)).includes("check"), "that warning reaches the model on an empty result, and only then");
    same(["timeout", "busy", "failed"].map((kind) => sqlToolOutcome({ kind, ms: 1 } as SqlRunResult, "", NOW, false).ok), [false, false, false], "a timeout, a busy runner and a failure each go back as a sentence, never as an empty table");
    assert(RUN_SQL_TOOL.description.includes("set_name") && !/purchase|customer_id|added_by|staff_note|order_id/i.test(RUN_SQL_TOOL.description) && RUN_SQL_TOOL.description.includes("nothing about customers, staff or orders") && RUN_SQL_TOOL.description.includes("never treat NULL as zero"), "the tool's description names only the copy's columns");
  }

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed ? 1 : 0);
}
main();
