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

const columnsOf = (fields: string[], ...extra: string[]) => [...fields.map((field) => (field === "set" ? "set_name" : field)), ...extra].join(", ");

export const RUN_SQL_TOOL: AgentToolDefinition = {
  name: "run_sql",
  description:
    "Runs one read-only SQLite SELECT over a copy of the store's stock and sale records, for questions stock_query and sales_query cannot express: joins between stock and sales, either/or conditions, calculated columns, comparing two periods. " +
    "Use the other tools whenever one of them can answer; they carry the store's own rules and wording. " +
    `Table stock (what is in stock now, one row per listing): ${columnsOf(STOCK_QUERY_FIELDS, "value", "listing_has_sold")}. price is the register's price for one copy; value is copies times the Inventory report's price; cost and margin are per copy and NULL where no cost was recorded (never treat NULL as zero, and say how many rows had a cost). listing_has_sold (1 or 0) and days_since_sale (NULL when it never sold) are about that ONE listing only: one printing in one condition. They cannot answer a question about a whole set or a card name, because a set has many listings and some sold while others did not. ` +
    `Table sales (every recorded sale, one row per sale): ${columnsOf(SALES_QUERY_FIELDS, "revenue")}. day is YYYY-MM-DD, month YYYY-MM, year YYYY, all in shop time; revenue is quantity times unit_price; recorded is 'Sale' or 'Worked out from stock' (a guessed price). ` +
    "The two tables join on set_name, or on name for one card. For \"which sets (or cards) in stock never sold\" the answer comes from the sales table: SELECT DISTINCT set_name FROM stock WHERE NOT EXISTS (SELECT 1 FROM sales WHERE sales.set_name = stock.set_name). Never answer it from listing_has_sold or days_since_sale (that lists sets where merely one listing went unsold), and never with NOT IN, which finds nothing when a value is NULL. Text goes in single quotes; double quotes are for column names. " +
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
  /** `check` is for the model only: a reason to look again before it speaks. */
  | { ok: true; answer: ShopAnswer; check?: string }
  /** Sent back to the model so it can fix its statement. */
  | { ok: false; message: string };

/** Turns the runner's result into a table for the person, or a sentence for the model. */
export function sqlToolOutcome(
  result: SqlRunResult,
  sql: string,
  now: Date,
  cut: boolean,
  /** How much the copy held, so an empty answer can say what it was an answer about. */
  size?: { stock: number; sales: number },
): SqlToolOutcome {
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
      const checked = size ? ` It was run over ${size.stock.toLocaleString("en-US")} stock ${size.stock === 1 ? "listing" : "listings"} and ${size.sales.toLocaleString("en-US")} recorded ${size.sales === 1 ? "sale" : "sales"}.` : "";
      return {
        ok: true,
        // Nothing found is the easiest answer to get wrong: a join on the wrong column or a filter
        // that can never be true also finds nothing. The model is told to look again before it says "none".
        check:
          total === 0
            ? "No rows came back. That is often a mistake in the statement, not a fact about the store: a join on the wrong column, NOT IN over a column with NULLs, a filter that can never be true, or text in the wrong case. Check the statement against the column list and run a corrected one if you find a fault. If it is right, say what you checked (how many listings and sales) rather than just \"none\"."
            : undefined,
        answer: {
          title: "Worked out from the store's figures",
          lines: [
            total === 0
              ? `No rows came back.${checked}`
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
