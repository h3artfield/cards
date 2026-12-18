import { getAdminFirestore } from "../firebase/admin";
import { COLLECTIONS } from "../firebase/collections";
import { loadSemanticMapPoints } from "../semantic-visualization/artifact-loader";
import {
  NEWS_ARCHIVE,
  NEWS_ROOT,
  HISTORY_MS,
  articleLinks,
  buildNewsCatalog,
  extractWizardsArticle,
  officialArticleUrl,
  signalId,
  type VerifiedArticle,
} from "./signals";
import type { WizardsHeadline, WizardsSignal } from "./types";

const CACHE_MS = 6 * 60 * 60 * 1000;
const MAX_HTML = 3_500_000;
type State = { updatedAt: string; articles: VerifiedArticle[]; skipped?: { url: string; until: string }[] };
let catalog: ReturnType<typeof buildNewsCatalog> | undefined;
function reference() {
  const db = getAdminFirestore();
  if (!db) throw new Error("Wizards news storage is unavailable.");
  return db.collection(COLLECTIONS.magicNews).doc("wizards-impact-v1");
}

async function getOfficialPage(url: string) {
  if (url !== NEWS_ARCHIVE && url !== NEWS_ROOT && officialArticleUrl(url) !== url)
    throw new Error("Invalid Wizards article.");
  const response = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: { Accept: "text/html", "User-Agent": "TheGameLodge/1.0 (Magic news reader)" },
  });
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get("content-type")?.includes("text/html") ||
    Number(response.headers.get("content-length")) > MAX_HTML
  )
    throw new Error("Wizards returned an unreadable page.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = "",
    bytes = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > MAX_HTML) {
      await reader.cancel();
      throw new Error("Wizards page exceeds size limit.");
    }
    html += decoder.decode(value, { stream: true });
  }
  return html + decoder.decode();
}

function recent(articles: VerifiedArticle[] | undefined, now: Date) {
  return (articles ?? [])
    .filter(
      (article) =>
        article &&
        article.sourceUrl &&
        officialArticleUrl(article.sourceUrl) === article.sourceUrl &&
        Date.parse(article.publishedAt) >= now.getTime() - HISTORY_MS &&
        Date.parse(article.publishedAt) <= Date.parse(article.verifiedAt) &&
        Date.parse(article.verifiedAt) <= now.getTime() &&
        Array.isArray(article.signals),
    )
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

export function selectedSignals(articles: VerifiedArticle[]) {
  const selected = new Map<string, WizardsSignal>();
  for (const article of articles) {
    for (const signal of article.signals) {
      if (
        signal.sourceUrl !== article.sourceUrl ||
        signal.publishedAt !== article.publishedAt ||
        signal.verifiedAt !== article.verifiedAt ||
        signalId(signal) !== signal.id
      )
        continue;
      const action = /^(?:ban|unban|restriction|unrestriction)$/.test(signal.type)
        ? "format"
        : signal.type.startsWith("game_changer_")
          ? "bracket"
          : null;
      // A newer action in the same format supersedes an earlier headline, even for different URLs.
      const key = action ? [signal.oracleId, signal.format.toLowerCase(), action].join("/") : signal.id;
      if (!selected.has(key)) selected.set(key, signal);
    }
  }
  return [...selected.values()];
}

async function readArticles(now: Date) {
  try {
    const snap = await reference().get();
    return recent((snap.data() as State | undefined)?.articles, now);
  } catch {
    return [];
  }
}

/** Global public facts only. No external article fetch, model invocation, store data or writes on read paths. */
export async function loadWizardsSignals(now = new Date()): Promise<WizardsSignal[]> {
  return selectedSignals(await readArticles(now));
}
export async function loadWizardsHeadlines(now = new Date()): Promise<WizardsHeadline[]> {
  return (await readArticles(now))
    .filter((a) => a.signals.length > 0)
    .map(({ title, sourceUrl, publishedAt }) => ({ title, sourceUrl, publishedAt }));
}

/** Injectable official page transport keeps the parser and polling behavior testable offline. */
export async function pollWizardsPages(
  now: Date,
  previous: State | undefined,
  readPage: (url: string) => Promise<string>,
) {
  const pages = await Promise.allSettled([readPage(NEWS_ARCHIVE), readPage(NEWS_ROOT)]);
  const urls = [
    ...new Set(pages.flatMap((result) => (result.status === "fulfilled" ? articleLinks(result.value) : []))),
  ];
  if (!urls.length) throw new Error("Wizards did not return a readable article index.");
  const prior = recent(previous?.articles, now);
  const byUrl = new Map(prior.map((a) => [a.sourceUrl, a]));
  const skipped = new Map(
    (previous?.skipped ?? [])
      .filter(({ url, until }) => urls.includes(url) && Date.parse(until) > now.getTime())
      .map((row) => [row.url, row]),
  );
  const priority = (url: string) =>
    /banned|restricted|commander|brackets|rules|decklist|release-notes/.test(url) ? 0 : 1;
  const queue = urls
    .filter(
      (url) =>
        !skipped.has(url) &&
        (!byUrl.has(url) || Date.parse(byUrl.get(url)!.verifiedAt) <= now.getTime() - CACHE_MS),
    )
    .sort((a, b) => Number(byUrl.has(a)) - Number(byUrl.has(b)) || priority(a) - priority(b))
    .slice(0, 12);
  let verified = 0;
  for (let i = 0; i < queue.length; i += 4) {
    const results = await Promise.allSettled(
      queue.slice(i, i + 4).map(async (sourceUrl) => {
        const html = await readPage(sourceUrl);
        catalog ??= buildNewsCatalog(loadSemanticMapPoints());
        const article = extractWizardsArticle({ html, now, sourceUrl, catalog });
        if (article) return article;
        return null;
      }),
    );
    for (const [index, result] of results.entries()) {
      if (result.status === "rejected") continue;
      if (result.value) {
        byUrl.set(result.value.sourceUrl, result.value);
        verified++;
      } else if (!byUrl.has(queue[i + index])) {
        const url = queue[i + index];
        skipped.set(url, { url, until: new Date(now.getTime() + CACHE_MS).toISOString() });
      }
    }
  }
  if (queue.length && !verified && (!prior.length || queue.every((url) => !skipped.has(url))))
    throw new Error("No recent Wizards articles could be verified.");
  const articles = recent([...byUrl.values()], now).slice(0, 50);
  // Enforce a document budget comfortably below Firestore's 1 MiB maximum.
  while (articles.length && Buffer.byteLength(JSON.stringify(articles)) > 750000) articles.pop();
  return { updatedAt: now.toISOString(), articles, skipped: [...skipped.values()].slice(-60) };
}

/** Scheduled only. The ordinary customer digest and the independent alert job share this document. */
export async function refreshWizardsSignals(now = new Date()): Promise<WizardsSignal[]> {
  const ref = reference();
  const snap = await ref.get();
  const previous = snap.data() as State | undefined;
  const state = await pollWizardsPages(now, previous, getOfficialPage);
  // A slower concurrent job must not replace the more recent poll.
  const stored = await ref.firestore.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data() as State | undefined;
    if (current && current.updatedAt >= state.updatedAt) return current;
    tx.set(ref, state);
    return state;
  });
  return selectedSignals(
    recent(stored.articles, now).filter((a) => Date.parse(a.verifiedAt) >= now.getTime() - CACHE_MS),
  );
}
