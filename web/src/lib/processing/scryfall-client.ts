const SCRYFALL_USER_AGENT =
  process.env.SCRYFALL_USER_AGENT ??
  "CardBuyback/1.0 (+https://buyback-web-staging-rrogeqxyea-uc.a.run.app)";

const SCRYFALL_RETRY_ATTEMPTS = 2;
const SCRYFALL_RETRY_BASE_MS = 1000;
/** Stay under Scryfall's 10 requests/second. 80ms let a burst sit over the limit and 429 every lookup. */
const SCRYFALL_MIN_INTERVAL_MS = 120;
/** A hung Scryfall call must not hold every other lookup. */
const SCRYFALL_FETCH_TIMEOUT_MS = 8_000;
/** Rate-limit pauses used to be waited while holding the only slot, so one 429 froze Add cards. */
const SCRYFALL_LOCK_WAIT_CAP_MS = 1_500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One in-flight Scryfall call per process. The old gap check was not a lock, so the
 * inventory sheet's image loads all left at once, Scryfall answered 429, and Add cards
 * gave up while the typeahead had already named the card.
 * Background work (image cache) waits behind a clerk who is searching.
 */
type ScryfallWaiter = {
  priority: number;
  seq: number;
  resume: () => void;
  signal?: AbortSignal;
};

let scryfallLocked = false;
let scryfallSeq = 0;
let nextSlotAt = 0;
const scryfallWaiters: ScryfallWaiter[] = [];

function abortError(): Error {
  const error = new Error("Scryfall lookup cancelled");
  error.name = "AbortError";
  return error;
}

function acquireScryfall(priority: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const take = () => {
      scryfallLocked = true;
      resolve();
    };
    if (!scryfallLocked && scryfallWaiters.length === 0) {
      take();
      return;
    }
    const waiter: ScryfallWaiter = { priority, seq: scryfallSeq++, resume: take, signal };
    const onAbort = () => {
      const index = scryfallWaiters.indexOf(waiter);
      if (index >= 0) scryfallWaiters.splice(index, 1);
      reject(abortError());
    };
    waiter.resume = () => {
      signal?.removeEventListener("abort", onAbort);
      take();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    scryfallWaiters.push(waiter);
  });
}

function releaseScryfall(): void {
  while (scryfallWaiters.length > 0) {
    let best = 0;
    for (let i = 1; i < scryfallWaiters.length; i += 1) {
      const row = scryfallWaiters[i]!;
      const top = scryfallWaiters[best]!;
      if (row.priority < top.priority || (row.priority === top.priority && row.seq < top.seq)) best = i;
    }
    const next = scryfallWaiters.splice(best, 1)[0]!;
    if (next.signal?.aborted) continue;
    next.resume();
    return;
  }
  scryfallLocked = false;
}

/** Scryfall's Retry-After is milliseconds. A small number is the HTTP header in seconds. */
export function scryfallRetryDelayMs(retryAfter: string | null, attempt: number): number {
  const parsed = retryAfter ? Number(retryAfter.trim()) : NaN;
  const fromHeader =
    Number.isFinite(parsed) && parsed > 0 ? (parsed >= 50 ? parsed : parsed * 1000) : 0;
  const ms = fromHeader || SCRYFALL_RETRY_BASE_MS * (attempt + 1);
  return Math.min(8_000, Math.max(250, ms));
}

/**
 * Digit stem only. "408z" becomes "408". This never confirms a printing.
 * Identity lookups use exactScryfallCollectorNumber. Callers may use the
 * stem to propose a candidate, then must reject it unless the exact number matches.
 */
export function normalizeScryfallCollectorNumber(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  const digits = raw.match(/\d+/);
  if (!digits) return raw.trim();
  const n = parseInt(digits[0], 10);
  return Number.isFinite(n) ? String(n) : digits[0];
}

/** Trimmed collector number, including suffixes, stars, and leading zeros. */
export function exactScryfallCollectorNumber(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : null;
}

export type ScryfallCallOptions = {
  /** Image caching and binder totals wait behind a clerk who is searching. */
  background?: boolean;
  /** Cancelled when the browser drops the request, so a keystroke does not keep searching. */
  signal?: AbortSignal;
  /** Defaults to two. Typeahead uses one. */
  attempts?: number;
  omitQueryFromLogs?:boolean;
};

function callerAborted(signal: AbortSignal | undefined): boolean {
  return Boolean(signal?.aborted);
}

function fetchSignal(caller?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(SCRYFALL_FETCH_TIMEOUT_MS);
  if (!caller) return timeout;
  const controller = new AbortController();
  const stop = () => controller.abort(caller.aborted ? caller.reason : timeout.reason);
  if (caller.aborted || timeout.aborted) {
    stop();
    return controller.signal;
  }
  caller.addEventListener("abort", stop, { once: true });
  timeout.addEventListener("abort", stop, { once: true });
  return controller.signal;
}

async function sleepOrAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  if (signal?.aborted) throw abortError();
  let onAbort: (() => void) | undefined;
  const cancelled = new Promise<never>((_, reject) => {
    if (!signal) return;
    onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    await Promise.race([sleep(ms), cancelled]);
  } finally {
    if (signal && onAbort) signal.removeEventListener("abort", onAbort);
  }
}

export async function scryfallPost(
  url: string,
  body: unknown,
  options?: ScryfallCallOptions,
): Promise<Response> {
  return scryfallRequest(
    url,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": SCRYFALL_USER_AGENT,
      },
      body: JSON.stringify(body),
    },
    options,
  );
}

export async function scryfallFetch(
  url: string,
  options?: ScryfallCallOptions,
): Promise<Response> {
  return scryfallRequest(
    url,
    {
      headers: {
        Accept: "application/json",
        "User-Agent": SCRYFALL_USER_AGENT,
      },
    },
    options,
  );
}

async function scryfallRequest(
  url: string,
  init: RequestInit,
  options?: ScryfallCallOptions,
): Promise<Response> {
  const background = Boolean(options?.background);
  const signal = options?.signal;
  const label=options?.omitQueryFromLogs?url.split("?")[0]:url;
  const attempts = Math.max(1, options?.attempts ?? SCRYFALL_RETRY_ATTEMPTS);
  const priority = background ? 1 : 0;
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (signal?.aborted) throw abortError();
    await acquireScryfall(priority, signal);
    try {
      const wait = Math.min(Math.max(0, nextSlotAt - Date.now()), SCRYFALL_LOCK_WAIT_CAP_MS);
      if (wait > 0) await sleepOrAbort(wait, signal);
      nextSlotAt = Date.now() + SCRYFALL_MIN_INTERVAL_MS;
      const res = await fetch(url, { ...init, signal: fetchSignal(signal) });
      if (res.ok || res.status === 404) return res;
      const retryable = res.status === 429 || res.status >= 500;
      if (attempt < attempts - 1 && retryable) {
        nextSlotAt = Math.max(nextSlotAt, Date.now() + scryfallRetryDelayMs(res.headers.get("retry-after"), attempt));
        console.warn(`[scryfall] ${res.status} on attempt ${attempt + 1}, retrying: ${label}`);
      } else {
        console.warn(`[scryfall] ${res.status} for ${label}`);
        return res;
      }
    } catch (err) {
      if (callerAborted(signal)) throw err instanceof Error ? err : abortError();
      lastError = err;
      if (attempt >= attempts - 1) break;
      nextSlotAt = Math.max(nextSlotAt, Date.now() + SCRYFALL_RETRY_BASE_MS * (attempt + 1));
      console.warn(`[scryfall] fetch error attempt ${attempt + 1}, retrying:`, err);
    } finally {
      releaseScryfall();
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Scryfall fetch failed after retries");
}

export async function fetchScryfallBySetAndNumber(
  setCode: string,
  collectorNumber: string,
): Promise<Record<string, unknown> | null> {
  const set = setCode.trim().toLowerCase();
  const cn = exactScryfallCollectorNumber(collectorNumber);
  if (!set || !cn) return null;

  const url = `https://api.scryfall.com/cards/${encodeURIComponent(set)}/${encodeURIComponent(cn)}`;
  try {
    const res = await scryfallFetch(url);
    if (res.ok) {
      return (await res.json()) as Record<string, unknown>;
    }
  } catch (err) {
    console.error(`[scryfall] fetch by set/number failed ${set}/${cn}:`, err);
  }
  return null;
}

export async function searchScryfallCards(
  query: string,
): Promise<Record<string, unknown>[]> {
  if (!query.trim()) return [];
  try {
    const res = await scryfallFetch(
      `https://api.scryfall.com/cards/search?q=${encodeURIComponent(query)}&unique=prints`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: Record<string, unknown>[] };
    return data.data ?? [];
  } catch (err) {
    console.error(`[scryfall] search failed for ${query}:`, err);
    return [];
  }
}
