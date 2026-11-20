import { TOKEN_SET_INDEX_V1 } from "./set-index-v1";
import type { TokenSetIndexEntryV1 } from "./set-templates-v1";

/** Lower case, accents and punctuation dropped, so "lorwyn eclipsed" and "Lorwyn: Eclipsed" match. */
export function tokenSetSearchKeyV1(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Token sets carry a "t" in front of the set's own code (tfdn for FDN); people type either. */
function codeMatches(code: string, q: string): boolean {
  return code === q || (code.startsWith("t") && code.slice(1) === q);
}

/**
 * Every set that fits what was typed, best fit first: the set code, then names that start
 * with it, then names with a word that starts with it, then anything that mentions it
 * (name, year or setting). Nothing typed returns every set, newest first.
 */
export function searchTokenSetsV1(query: string, sets: ReadonlyArray<TokenSetIndexEntryV1> = TOKEN_SET_INDEX_V1): TokenSetIndexEntryV1[] {
  const newestFirst = [...sets].sort((a, b) => b.released.localeCompare(a.released) || a.name.localeCompare(b.name));
  const q = tokenSetSearchKeyV1(query);
  if (!q) return newestFirst;
  const words = q.split(" ");
  const ranked: Array<[number, TokenSetIndexEntryV1]> = [];
  for (const set of newestFirst) {
    const name = tokenSetSearchKeyV1(set.name);
    const nameWords = name.split(" ");
    let rank = -1;
    if (codeMatches(set.code, q)) rank = 0;
    else if (name === q) rank = 0;
    else if (name.startsWith(q)) rank = 1;
    else if (words.every((w) => nameWords.some((n) => n.startsWith(w)))) rank = 2;
    else if (name.includes(q)) rank = 3;
    else if (set.released.startsWith(q)) rank = 4;
    else if (tokenSetSearchKeyV1(set.setting ?? "").includes(q)) rank = 5;
    if (rank >= 0) ranked.push([rank, set]);
  }
  return ranked.sort((a, b) => a[0] - b[0]).map(([, set]) => set);
}

/** The one set a typed name means, for "in the Strixhaven template": an exact code or name, else a single best fit. */
export function findTokenSetV1(query: string, sets: ReadonlyArray<TokenSetIndexEntryV1> = TOKEN_SET_INDEX_V1): TokenSetIndexEntryV1 | null {
  const q = tokenSetSearchKeyV1(query);
  if (!q) return null;
  const exact = sets.filter((s) => codeMatches(s.code, q) || tokenSetSearchKeyV1(s.name) === q);
  if (exact.length === 1) return exact[0];
  const found = searchTokenSetsV1(query, sets);
  return found.length === 1 ? found[0] : null;
}
