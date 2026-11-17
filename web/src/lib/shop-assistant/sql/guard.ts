/**
 * The first look at a SQL question, before any database exists: plain text
 * checks that need no SQLite. The worker then asks SQLite itself (one
 * statement, it prepares, it returns columns) and runs it read-only on a
 * throwaway copy. Each layer would be enough for an honest mistake; together
 * they are meant to leave a hostile statement nothing to do.
 */

export const SQL_MAX_CHARS = 4000;

/** Words that change something, reach outside, or alter the session. None has a place in a question. */
export const SQL_REFUSED_WORDS = [
  "INSERT", "UPDATE", "DELETE", "REPLACE", "CREATE", "DROP", "ALTER", "ATTACH", "DETACH", "PRAGMA", "VACUUM",
  "REINDEX", "ANALYZE", "SAVEPOINT", "RELEASE", "BEGIN", "COMMIT", "ROLLBACK", "RETURNING",
] as const;

/** Functions that read or write files or load code. They are not in the build; refusing them by name costs nothing. */
const REFUSED_FUNCTIONS = /^(load_extension|readfile|writefile|edit|fts3_tokenizer|sqlite_compileoption_get|sqlite_compileoption_used|sqlite_source_id)$/i;

export type SqlTextCheck = { ok: true; sql: string } | { ok: false; reason: string };

/**
 * The statement with everything a person could type freely taken out: string
 * literals, quoted names and comments become a single space each. What is
 * left is only SQL's own words, so a card called "Replace" or "Drop of Honey"
 * inside quotes cannot trip a check, and a keyword cannot hide in a comment.
 * Null when a quote or a comment is never closed.
 */
export function sqlSkeleton(sql: string): string | null {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];
    if (ch === "-" && next === "-") {
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end + 1;
      out += " ";
    } else if (ch === "/" && next === "*") {
      const end = sql.indexOf("*/", i + 2);
      if (end < 0) return null;
      i = end + 2;
      out += " ";
    } else if (ch === "'" || ch === '"' || ch === "`") {
      let j = i + 1;
      for (;;) {
        const close = sql.indexOf(ch, j);
        if (close < 0) return null;
        // A doubled quote is a quote inside the literal, not its end.
        if (sql[close + 1] === ch) j = close + 2;
        else {
          j = close + 1;
          break;
        }
      }
      i = j;
      out += " '' ";
    } else if (ch === "[") {
      const end = sql.indexOf("]", i + 1);
      if (end < 0) return null;
      i = end + 1;
      out += " '' ";
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

export function checkSqlText(raw: unknown): SqlTextCheck {
  if (typeof raw !== "string") return { ok: false, reason: "sql must be text" };
  const sql = raw.trim().replace(/;\s*$/, "").trim();
  if (!sql) return { ok: false, reason: "sql is empty" };
  if (sql.length > SQL_MAX_CHARS) return { ok: false, reason: `sql is over ${SQL_MAX_CHARS} characters` };
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(sql)) return { ok: false, reason: "sql holds control characters" };
  const skeleton = sqlSkeleton(sql);
  if (skeleton === null) return { ok: false, reason: "a quote or comment is not closed" };
  if (skeleton.includes(";")) return { ok: false, reason: "one statement only" };
  const words = skeleton.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
  const first = words[0]?.toUpperCase();
  if (first !== "SELECT" && first !== "WITH") return { ok: false, reason: "only a SELECT (or WITH … SELECT) can be run" };
  for (const word of words) {
    const upper = word.toUpperCase();
    if ((SQL_REFUSED_WORDS as readonly string[]).includes(upper)) return { ok: false, reason: `${upper} is not allowed: this can only read` };
    if (/^pragma_/i.test(word)) return { ok: false, reason: "pragma functions are not allowed" };
    if (REFUSED_FUNCTIONS.test(word)) return { ok: false, reason: `${word} is not allowed` };
  }
  return { ok: true, sql };
}
