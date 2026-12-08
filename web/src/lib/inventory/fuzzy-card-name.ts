/**
 * Forgiving card-name matching for store singles search.
 * Exact / substring first; then 1–2 character typos (punctuation ignored).
 */

export function normalizeCardNameQuery(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Classic Levenshtein; fine for short card-name strings. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const prev = new Array<number>(cols);
  const cur = new Array<number>(cols);
  for (let j = 0; j < cols; j += 1) prev[j] = j;
  for (let i = 1; i < rows; i += 1) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j < cols; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(cur[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j < cols; j += 1) prev[j] = cur[j]!;
  }
  return prev[b.length]!;
}

function maxEditsForLength(len: number): number {
  if (len <= 4) return 1;
  if (len <= 8) return 2;
  return 2;
}

function wordFuzzyMatch(needle: string, haystack: string): boolean {
  if (!needle) return true;
  if (haystack.includes(needle)) return true;
  const words = haystack.split(" ").filter(Boolean);
  const allowed = maxEditsForLength(needle.length);
  for (const word of words) {
    if (Math.abs(word.length - needle.length) > allowed) continue;
    if (editDistance(needle, word) <= allowed) return true;
  }
  return false;
}

/** True when every query word appears in the name (substring or near-typo). */
export function fuzzyNameMatches(name: string, query: string): boolean {
  const q = normalizeCardNameQuery(query);
  if (!q) return true;
  const n = normalizeCardNameQuery(name);
  if (!n) return false;
  if (n.includes(q) || q.includes(n)) return true;

  const qWords = q.split(" ").filter(Boolean);
  if (qWords.every((w) => wordFuzzyMatch(w, n))) return true;

  const allowed = maxEditsForLength(Math.min(q.length, n.length));
  if (Math.abs(q.length - n.length) <= allowed && editDistance(q, n) <= allowed) {
    return true;
  }
  return false;
}

/**
 * Among candidate display names, pick the best correction when the raw query
 * does not substring-match anything. Returns null when the query already matches
 * or nothing is close enough.
 */
export function bestFuzzyNameCorrection(
  query: string,
  candidates: string[],
): string | null {
  const q = normalizeCardNameQuery(query);
  if (!q || q.length < 3) return null;

  let best: { name: string; score: number } | null = null;
  for (const raw of candidates) {
    const n = normalizeCardNameQuery(raw);
    if (!n) continue;
    if (n.includes(q)) return null; // already a real substring hit somewhere
    if (!fuzzyNameMatches(raw, query)) continue;
    const score = editDistance(q, n);
    if (!best || score < best.score || (score === best.score && n.length < best.name.length)) {
      best = { name: raw.trim(), score };
    }
  }
  return best?.name ?? null;
}

/**
 * Queries that should hit the clerk (filters, sentences) instead of plain name search.
 */
export function queryNeedsClerkAssist(raw: string): boolean {
  const q = raw.trim().toLowerCase();
  if (!q) return false;
  if (/[?]/.test(q)) return true;
  if (
    /\b(under|over|below|above|less than|more than|cheaper|\$\d|\d+\s*dollars?)\b/i.test(q)
  ) {
    return true;
  }
  if (
    /\b(mono|azorius|dimir|rakdos|gruul|selesnya|orzhov|izzet|golgari|boros|simic|esper|grixis|jund|naya|bant|jeskai|sultai|mardu|temur|five[- ]color|wotc)\b/i.test(
      q,
    )
  ) {
    return true;
  }
  if (
    /\b(white|blue|black|red|green|colorless)\b/i.test(q) &&
    /\b(instant|sorcery|creature|enchantment|artifact|land|ramp|removal|counter|tutor|wipe|draw|burn|spells?|cards?)\b/i.test(
      q,
    )
  ) {
    return true;
  }
  if (
    /\b(instant|sorcery|creature|enchantment|artifact|planeswalker|land)s?\b/i.test(q) &&
    /\b(and|or|with|that|under|for|in)\b/i.test(q)
  ) {
    return true;
  }
  if (
    /\b(ramp|removal|board\s*wipe|tutor|counterspell|reanimation|graveyard|draw|burn)\b/i.test(q)
  ) {
    return true;
  }
  if (/\b(build|brew|deck|commander|recommend|synergy|strategy)\b/i.test(q)) return true;
  const words = q.replace(/[?.!,]/g, "").split(/\s+/).filter(Boolean);
  if (words.length >= 6) return true;
  return false;
}
