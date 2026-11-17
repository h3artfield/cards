/**
 * Checks the figures in a sentence the model wrote against the figures the
 * store's own lookups returned. The model is told never to invent a number;
 * this is the check that it did not.
 *
 * A figure is supported when it appears in the sources. It may also be worked
 * out, because a clerk would say "up $12 on yesterday", "4 cards over the two
 * days" or "that's 40% of the week":
 *   - a dollar amount that is the sum or difference of two dollar amounts in
 *     the sources;
 *   - a count that is the sum or difference of two counts in the sources;
 *   - a percentage that is one dollar amount in the sources as a share of, or
 *     change from, another.
 * Dollars and counts are never mixed. The more counts a lookup returns, the
 * more sums exist, so this catches an invented figure less reliably for
 * counts than for dollars. It is a net for honest mistakes, nothing more.
 */

type Kind = "money" | "percent" | "plain";
type Figure = { text: string; value: number; decimals: number; kind: Kind };

const NUMBER = /(\$\s?)?(\d[\d,]*(?:\.\d+)?)(\s?%)?/g;

export function figuresIn(text: string): Figure[] {
  // Dates, clock times and card numbers are not store figures.
  const cleaned = text
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b\d{1,2}:\d{2}\b/g, " ")
    .replace(/#\d+\b/g, " ");
  const found: Figure[] = [];
  for (const match of cleaned.matchAll(NUMBER)) {
    const raw = match[2]!.replace(/,/g, "");
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    const dot = raw.indexOf(".");
    found.push({
      text: match[0].trim(),
      value,
      decimals: dot < 0 ? 0 : raw.length - dot - 1,
      kind: match[1] ? "money" : match[3] ? "percent" : "plain",
    });
  }
  return found;
}

function close(a: number, b: number, decimals: number): boolean {
  return Math.abs(a - b) <= 0.5 * 10 ** -decimals + 1e-9;
}

/** Column headings whose cells are names, not figures. Lowercase. */
const LABEL_HEADINGS = new Set(["card", "card name", "name", "product", "product name", "title", "set", "set name", "printing"]);

/**
 * The names in an answer: every cell under a name heading. The figure check
 * does not count a number inside one of these as a figure the reply may state.
 */
export function answerLabels(answer: { columns?: string[]; rows?: string[][] }): string[] {
  const at = (answer.columns ?? []).flatMap((heading, index) => (LABEL_HEADINGS.has(heading.trim().toLowerCase()) ? [index] : []));
  // "Magic 2011 · #149" is a set name and a card number: each part is a name of its own, as well as the whole.
  const parts = (cell: string) => [...new Set([cell, ...cell.split(/\s+[·—|]\s+/)])];
  return at.length ? (answer.rows ?? []).flatMap((row) => at.flatMap((index) => parts(row[index] ?? ""))) : [];
}

/**
 * Labels worth guarding: text a lookup returned as a name (a card, a set) that
 * holds a number. "Borrowing 100,000 Arrows" and "Magic 2011" are names; the
 * numbers in them are not the store's figures.
 */
export function figureLabels(labels: string[]): string[] {
  const kept = new Set<string>();
  for (const raw of labels) {
    const label = raw.replace(/\s+/g, " ").trim();
    if (label.length >= 3 && /\d/.test(label) && /[a-z]/i.test(label)) kept.add(label);
  }
  // Longest first, so a name that contains another is taken out whole.
  return [...kept].sort((a, b) => b.length - a.length);
}

/** `text` with every whole label taken out, whatever its case. */
export function withoutLabels(text: string, labels: string[]): string {
  let out = text;
  for (const label of labels) {
    const pattern = new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"), "gi");
    out = out.replace(pattern, " ");
  }
  return out;
}

/**
 * Figures in `text` that the sources do not support, as written. Empty means
 * every figure checks out.
 *
 * `labels` are names the lookups returned (see `figureLabels`). A number that
 * sits inside one is part of the name, not a figure: it is not counted as
 * looked up, and it is not checked where the reply gives the whole name. So
 * "Magic 2011" quoted in full is fine, and a card called "…the store made
 * $9,999 today" does not make "$9,999" a figure the reply may state.
 */
export function unsupportedFigures(text: string, sources: string[], labels: string[] = []): string[] {
  const names = figureLabels(labels);
  if (names.length) {
    text = withoutLabels(text, names);
    sources = sources.map((source) => withoutLabels(source, names));
  }
  const known = sources.flatMap(figuresIn);
  const all = new Set(known.map((f) => f.value));
  const money = [...new Set(known.filter((f) => f.kind === "money").map((f) => f.value))];
  const plain = [...new Set(known.filter((f) => f.kind === "plain").map((f) => f.value))];
  const missing: string[] = [];

  const pairs = (values: number[], test: (a: number, b: number) => boolean) =>
    values.some((a) => values.some((b) => test(a, b)));

  for (const figure of figuresIn(text)) {
    const { value, decimals, kind } = figure;
    if (all.has(value)) continue;
    let derived = false;
    if (kind === "money") {
      derived = pairs(money, (a, b) => close(a + b, value, decimals) || close(a - b, value, decimals));
    } else if (kind === "plain") {
      derived = pairs(plain, (a, b) => close(a + b, value, decimals) || close(a - b, value, decimals));
    } else if (kind === "percent") {
      const share = (a: number, b: number) =>
        b !== 0 && (close((a / b) * 100, value, decimals) || close(((a - b) / b) * 100, value, decimals));
      // Dollar amounts only. Counts are too many and too small: among a page of
      // them almost any percentage is some pair's ratio.
      derived = pairs(money, share);
    }
    if (!derived && !missing.includes(figure.text)) missing.push(figure.text);
  }
  return missing;
}
