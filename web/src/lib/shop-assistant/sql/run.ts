import { readFileSync } from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import type { SnapshotTable } from "../query";
import { checkSqlText } from "./guard";
import { SQL_WORKER_SOURCE } from "./worker-source";

/**
 * Runs one read-only SQL statement against a throwaway copy of the allowed
 * tables, in a worker of its own.
 *
 * What keeps this safe, in order of how much it matters:
 *  1. The copy holds only allow-listed columns. There is nothing sensitive in the room.
 *  2. The worker has no file, network or environment access, and is killed after one statement.
 *  3. Time, memory, row and concurrency limits, so a bad statement cannot stall the server.
 *  4. The text and SQLite's own checks, so only a single SELECT ever runs.
 */

export const SQL_TIMEOUT_MS = 2000;
export const SQL_MAX_ROWS = 500;
export const SQL_MAX_CELL_CHARS = 200;
export const SQL_HEAP_BYTES = 64 * 1024 * 1024;
export const SQL_WORKER_OLD_SPACE_MB = 128;
export const SQL_MAX_WORKERS = 2;

export type SqlCell = string | number | null;

export type SqlRunResult =
  | { kind: "ok"; columns: string[]; rows: SqlCell[][]; more: boolean; ms: number }
  /** Not a single read-only SELECT. Nothing ran. */
  | { kind: "refused"; message: string; ms: number }
  /** SQLite could not run it: a wrong column, a syntax slip, out of memory. */
  | { kind: "sql_error"; message: string; ms: number }
  | { kind: "timeout"; ms: number }
  /** Two are already running. */
  | { kind: "busy"; ms: number }
  /** The runner itself failed (the library is missing, the worker died). */
  | { kind: "failed"; ms: number };

export type SqlEngineFiles = { library: string; wasm: Uint8Array };

let cachedFiles: SqlEngineFiles | null = null;

/**
 * The two files of the pinned `sql.js` package, read once by the parent. The worker never reads a file.
 *
 * The path is built from the working directory, not resolved through `require`: webpack follows a
 * literal `require.resolve` and tries to bundle the `.wasm`, which fails the build. The server always
 * starts in `web/` (dev) or the standalone folder (built), and both have `node_modules/sql.js/dist`
 * (the built one through `outputFileTracingIncludes` in `next.config.ts`).
 */
export function loadSqlEngineFiles(): SqlEngineFiles {
  if (cachedFiles) return cachedFiles;
  const dist = path.join(process.cwd(), "node_modules", "sql.js", "dist");
  cachedFiles = {
    library: readFileSync(path.join(dist, "sql-wasm.js"), "utf8"),
    wasm: new Uint8Array(readFileSync(path.join(dist, "sql-wasm.wasm"))),
  };
  return cachedFiles;
}

const holder = globalThis as typeof globalThis & { __shopAgentSqlRunning?: { count: number } };
const running = (holder.__shopAgentSqlRunning ??= { count: 0 });

export type SqlRunOptions = {
  files?: SqlEngineFiles;
  timeoutMs?: number;
  maxRows?: number;
  signal?: AbortSignal;
};

export async function runSql(input: { sql: unknown; tables: SnapshotTable[] }, options: SqlRunOptions = {}): Promise<SqlRunResult> {
  const started = Date.now();
  const ms = () => Date.now() - started;
  const checked = checkSqlText(input.sql);
  if (!checked.ok) return { kind: "refused", message: checked.reason, ms: ms() };
  if (running.count >= SQL_MAX_WORKERS) return { kind: "busy", ms: ms() };

  let files: SqlEngineFiles;
  try {
    files = options.files ?? loadSqlEngineFiles();
  } catch {
    return { kind: "failed", ms: ms() };
  }

  running.count += 1;
  try {
    return await new Promise<SqlRunResult>((resolve) => {
      let settled = false;
      let worker: Worker;
      const finish = (result: SqlRunResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
        // One statement per worker. It is ended whether it finished, failed or ran out of time.
        void worker?.terminate();
        resolve(result);
      };
      const onAbort = () => finish({ kind: "timeout", ms: ms() });
      const timer = setTimeout(() => finish({ kind: "timeout", ms: ms() }), options.timeoutMs ?? SQL_TIMEOUT_MS);
      try {
        worker = new Worker(SQL_WORKER_SOURCE, {
          eval: true,
          // Nothing of the server's environment: no keys, no settings.
          env: {},
          workerData: {
            library: files.library,
            wasm: files.wasm,
            tables: input.tables,
            sql: checked.sql,
            maxRows: options.maxRows ?? SQL_MAX_ROWS,
            maxCellChars: SQL_MAX_CELL_CHARS,
            heapBytes: SQL_HEAP_BYTES,
          },
          resourceLimits: { maxOldGenerationSizeMb: SQL_WORKER_OLD_SPACE_MB, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 },
          stdout: true,
          stderr: true,
        });
      } catch {
        finish({ kind: "failed", ms: ms() });
        return;
      }
      if (options.signal?.aborted) return finish({ kind: "timeout", ms: ms() });
      options.signal?.addEventListener("abort", onAbort, { once: true });
      worker.once("message", (message: unknown) => finish(readWorkerReply(message, ms())));
      worker.once("error", () => finish({ kind: "failed", ms: ms() }));
      worker.once("exit", () => finish({ kind: "failed", ms: ms() }));
    });
  } finally {
    running.count -= 1;
  }
}

/** The worker's reply is read like any untrusted input: only the shapes below are accepted. */
function readWorkerReply(message: unknown, ms: number): SqlRunResult {
  const reply = message && typeof message === "object" ? (message as Record<string, unknown>) : {};
  const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 300) : "the statement could not be run");
  if (reply.kind === "refused") return { kind: "refused", message: text(reply.message), ms };
  if (reply.kind === "sql_error") return { kind: "sql_error", message: text(reply.message), ms };
  if (reply.kind === "ok" && Array.isArray(reply.columns) && Array.isArray(reply.rows)) {
    const columns = reply.columns.filter((c): c is string => typeof c === "string");
    const rows = (reply.rows as unknown[])
      .filter((row): row is unknown[] => Array.isArray(row) && row.length === columns.length)
      .slice(0, SQL_MAX_ROWS)
      .map((row) => row.map((cell): SqlCell => (cell === null || typeof cell === "string" ? cell : typeof cell === "number" && Number.isFinite(cell) ? cell : null)));
    return { kind: "ok", columns, rows, more: reply.more === true, ms };
  }
  return { kind: "failed", ms };
}
