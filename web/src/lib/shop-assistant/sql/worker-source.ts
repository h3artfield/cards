/**
 * The worker's whole program, as text. It is started with
 * `new Worker(source, { eval: true })`, so there is no worker file for the
 * build to lose, and it is plain JavaScript on purpose (nothing compiles it).
 *
 * The worker is handed everything it needs: the SQLite library as text, the
 * WebAssembly bytes, the tables, and one statement, so it reads no file.
 *
 * What runs here as JavaScript is only this program and the pinned library.
 * The library is called with `require` and `process` passed as undefined, so
 * it takes its no-file, no-Node path; that hides the names from it, it does
 * not remove them (`globalThis.process` still exists in a worker, started
 * with an empty environment). The model's SQL never runs as JavaScript: it
 * runs inside SQLite, which in this build has no file or network functions.
 * SQLite's own memory is capped before any data exists. The copy it builds
 * lives only here and dies with the worker.
 */
export const SQL_WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require("node:worker_threads");
(async () => {
  const reply = (message) => parentPort.postMessage(message);
  try {
    const mod = { exports: {} };
    new Function("module", "exports", "require", "process", "__dirname", "__filename", workerData.library)(mod, mod.exports, undefined, undefined, undefined, undefined);
    const SQL = await mod.exports({ wasmBinary: workerData.wasm });
    const db = new SQL.Database();
    db.run("PRAGMA hard_heap_limit = " + Number(workerData.heapBytes));

    for (const table of workerData.tables) {
      const quoted = (name) => '"' + String(name).replace(/"/g, '""') + '"';
      db.run("CREATE TABLE " + quoted(table.name) + " (" + table.columns.map((c) => quoted(c.name) + " " + c.type).join(", ") + ")");
      const insert = db.prepare("INSERT INTO " + quoted(table.name) + " VALUES (" + table.columns.map(() => "?").join(", ") + ")");
      db.run("BEGIN");
      for (const row of table.rows) insert.run(row);
      db.run("COMMIT");
      insert.free();
    }
    // From here nothing can be written, even to this throwaway copy.
    db.run("PRAGMA query_only = ON");

    // SQLite's own count of statements: a semicolon inside a string is not a second statement.
    let statements = 0;
    let echoed = "";
    for (const statement of db.iterateStatements(workerData.sql)) {
      statements += 1;
      if (statements === 1) echoed = statement.getSQL();
      if (statements > 1) break;
    }
    if (statements !== 1) return reply({ kind: "refused", message: "one statement only" });
    if (!/^\s*(SELECT|WITH)\b/i.test(echoed.replace(/\/\*[\s\S]*?\*\/|--[^\n]*/g, " "))) {
      return reply({ kind: "refused", message: "only a SELECT (or WITH … SELECT) can be run" });
    }

    const statement = db.prepare(workerData.sql);
    const columns = statement.getColumnNames();
    if (!columns.length) {
      statement.free();
      return reply({ kind: "refused", message: "the statement returns nothing to show" });
    }
    const rows = [];
    let more = false;
    while (statement.step()) {
      if (rows.length >= workerData.maxRows) {
        more = true;
        break;
      }
      rows.push(statement.get().map((cell) =>
        cell === null || typeof cell === "number" ? cell
        : typeof cell === "string" ? cell.slice(0, workerData.maxCellChars)
        : typeof cell === "bigint" ? Number(cell)
        : "(binary)"));
    }
    statement.free();
    reply({ kind: "ok", columns: columns.map((c) => String(c).slice(0, 60)), rows, more });
  } catch (error) {
    // SQLite's message is about the statement and names only the copy's own tables and columns.
    reply({ kind: "sql_error", message: String((error && error.message) || "the statement could not be run").slice(0, 300) });
  }
})();
`;
