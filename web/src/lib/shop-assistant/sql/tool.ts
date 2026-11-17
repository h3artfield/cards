import type { AgentToolDefinition } from "../openai-tools";
import { SALES_QUERY_FIELDS, STOCK_QUERY_FIELDS } from "../query";
import type { ShopAnswer } from "../types";
import { SQL_MAX_CHARS } from "./guard";
import { SQL_MAX_ROWS, type SqlCell, type SqlRunResult } from "./run";

/**
 * `run_sql`: for the questions the query form cannot say. Joins, either/or,
 * calculated columns, comparisons across periods. The model writes one SELECT;
 * `run.ts` runs it against a throwaway copy holding only the form's own fields.
 */

export const SQL_PANEL_ROWS = 25;

const columnsOf = (fields: string[], extra: string) => [...fields.map((field) => (field === "set" ? "set_name" : field)), extra].join(", ");

export const RUN_SQL_TOOL: AgentToolDefinition = {
  name: "run_sql",
  description:
    "Runs one read-only SQLite SELECT over a copy of the store's stock and sale records, for questions stock_query and sales_query cannot express: joins between stock and sales, either/or conditions, calculated columns, comparing two periods. " +
    "Use the other tools whenever one of them can answer; they carry the store's own rules and wording. " +
    `Table stock (what is in stock now, one row per listing): ${columnsOf(STOCK_QUERY_FIELDS, "value")}. price is the register's price for one copy; value is copies times the Inventory report's price; cost and margin are per copy and NULL where no cost was recorded (never treat NULL as zero, and say how many rows had a cost). ` +
    `Table sales (every recorded sale, one row per sale): ${columnsOf(SALES_QUERY_FIELDS, "revenue")}. day is YYYY-MM-DD, month YYYY-MM, year YYYY, all in shop time; revenue is quantity times unit_price; recorded is 'Sale' or 'Worked out from stock' (a guessed price). ` +
    "Text columns hold names as the store writes them ('Near Mint', 'Foil', 'In store', 'Shopify'); compare with LIKE or lower() when unsure. There are no other tables: nothing about customers, staff or orders. " +
    `One SELECT (or WITH … SELECT), at most ${SQL_MAX_CHARS} characters. At most ${SQL_MAX_ROWS} rows come back, so aggregate or LIMIT. Round money with ROUND(x, 2).`,
  parameters: {
    type: "object",
    properties: { sql: { type: "string", description: "One SQLite SELECT statement." } },
    required: ["sql"],
  },
};

function showCell(cell: SqlCell): string {
  if (cell === null) return "—";
  if (typeof cell === "string") return cell;
  if (Number.isInteger(cell)) return String(cell);
  // Two decimals, the way every other table shows money and averages.
  return (Math.round(cell * 100) / 100).toFixed(2);
}

/** A column heading the way a person reads it: "set_name" → "Set name". */
function showColumn(name: string): string {
  const words = name.replace(/_/g, " ").trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : "(column)";
}

export type SqlToolOutcome =
  | { ok: true; answer: ShopAnswer }
  /** Sent back to the model so it can fix its statement. */
  | { ok: false; message: string };

/** Turns the runner's result into a table for the person, or a sentence for the model. */
export function sqlToolOutcome(result: SqlRunResult, sql: string, now: Date, cut: boolean): SqlToolOutcome {
  switch (result.kind) {
    case "refused":
      return { ok: false, message: `That was not run: ${result.message}.` };
    case "sql_error":
      return { ok: false, message: `SQLite could not run that: ${result.message}. Check the table and column names against the tool's description.` };
    case "timeout":
      return { ok: false, message: "That took too long and was stopped. Ask for less: aggregate, filter, or add a LIMIT." };
    case "busy":
      return { ok: false, message: "Two other questions are being worked out right now. Tell the person to try again in a moment." };
    case "failed":
      return { ok: false, message: "That could not be run just now. Tell the person, and answer with the other tools if you can." };
    case "ok": {
      const shown = result.rows.slice(0, SQL_PANEL_ROWS);
      const total = result.rows.length;
      return {
        ok: true,
        answer: {
          title: "Worked out from the store's figures",
          lines: [
            total === 0
              ? "No rows came back."
              : `${total.toLocaleString("en-US")}${result.more ? " or more" : ""} ${total === 1 ? "row" : "rows"}.`,
          ],
          columns: total ? result.columns.map(showColumn) : undefined,
          rows: total ? shown.map((row) => row.map(showCell)) : undefined,
          note: [
            "Worked out by a query written for this question, from the same stock and sale records as the other tables.",
            total > shown.length ? `Showing the first ${shown.length} of ${total.toLocaleString("en-US")}${result.more ? " or more" : ""}.` : "",
            result.more ? `Only the first ${SQL_MAX_ROWS} rows were read.` : "",
            cut ? "The store has more records than the copy holds, so this is not all of them." : "",
          ]
            .filter(Boolean)
            .join(" "),
          how: sql,
          asOf: now.toISOString(),
        },
      };
    }
  }
}
