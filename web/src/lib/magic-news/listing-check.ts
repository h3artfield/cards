import { FieldPath } from "firebase-admin/firestore";
import { loadSemanticMapPoints } from "../semantic-visualization/artifact-loader";
import { getEbayAccessToken } from "../processing/pricing/ebay-comps";
import { getAdminFirestore } from "../firebase/admin";
import { COLLECTIONS } from "../firebase/collections";
import type { CardPriceSnapshot } from "../prices/types";
import type { WizardsSignal } from "./types";
type Price = { value?: string; currency?: string };
type Offer = {
  itemWebUrl?: string;
  title?: string;
  price?: Price;
  buyingOptions?: string[];
  shippingOptions?: { shippingCost?: Price }[];
  itemEndDate?: string;
};
const norm = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/[^a-z0-9']+/g, " ")
    .trim();
const money = (price: Price | undefined) =>
  price?.currency === "USD" && price.value && /^\d+(\.\d{1,2})?$/.test(price.value)
    ? Math.round(Number(price.value) * 100)
    : null;
const usd = (cents: number) => "$" + (cents / 100).toFixed(2);
export function listingLines(
  signal: WizardsSignal,
  offers: Offer[],
  history: CardPriceSnapshot[],
  now = Date.now(),
): string[] {
  const cutoff = Date.parse(signal.publishedAt);
  const name = norm(signal.cardName);
  if (name.length < 4 || !Number.isFinite(cutoff)) return [];
  const byPrinting = new Map<string, CardPriceSnapshot>();
  for (const snap of history) {
    const at = Date.parse(snap.capturedAt);
    if (
      snap.category !== "mtg" ||
      snap.source !== "pricecharting" ||
      !snap.exactIdentityMatch ||
      snap.currency !== "USD" ||
      !(snap.rawUngraded! > 0) ||
      !snap.identityKey ||
      !snap.setCode ||
      !snap.collectorNumber ||
      norm(snap.cardName ?? "") !== name ||
      !Number.isFinite(at) ||
      at >= cutoff ||
      cutoff - at > 7 * 86400000 ||
      snap.finish !== "nonfoil" ||
      snap.treatment !== "normal" ||
      !["en", "english"].includes((snap.language ?? "en").toLowerCase())
    )
      continue;
    const current = byPrinting.get(snap.identityKey);
    if (!current || at > Date.parse(current.capturedAt)) byPrinting.set(snap.identityKey, snap);
  }
  // A substring such as Griselbrand can also name Hound of Griselbrand.
  let longer: string[];
  try {
    longer = loadSemanticMapPoints()
      .filter((c) => c.oracleId !== signal.oracleId)
      .map((c) => " " + norm(c.name.split(" // ")[0]) + " ")
      .filter((c) => c.length > name.length + 2 && c.includes(" " + name + " "));
  } catch {
    return [];
  }
  const seen = new Set<string>();
  const found: { line: string; total: number; match: boolean }[] = [];
  for (const o of offers) {
    try {
      const url = new URL(o.itemWebUrl ?? "");
      const id = url.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d{9,16})\/?$/)?.[1];
      if (
        !id ||
        url.protocol !== "https:" ||
        !["www.ebay.com", "ebay.com"].includes(url.host) ||
        url.username ||
        url.password ||
        seen.has(id) ||
        !o.buyingOptions?.includes("FIXED_PRICE") ||
        o.buyingOptions.includes("AUCTION") ||
        (o.itemEndDate && Date.parse(o.itemEndDate) <= now)
      )
        continue;
      const title = (o.title ?? "").replace(/[\r\n\t]/g, " ").slice(0, 140);
      const t = " " + norm(title) + " ";
      if (
        longer.some((other) => t.includes(other)) ||
        !t.includes(" " + name + " ") ||
        !/\b(mtg|magic|gathering)\b/i.test(t) ||
        /\b(proxy|proxies|orica|reprint proxy|oversize|chinese|japanese|italian|spanish|russian|german|korean|french|portuguese|foreign|damaged|heavily played|hp|gold border|art print|artwork|stand in|facsimile|replica|lot|set of|playset|digital|mtgo|altered?|custom|token|art card|art series|oversized|signed|repack|bulk|choose|pick|psa|cgc|bgs|graded|sleeves?|playmat|damaged|x\d+|\d+x)\b/i.test(
          t,
        ) ||
        /https?:|www\./i.test(title)
      )
        continue;
      const price = money(o.price),
        shipping = money(o.shippingOptions?.[0]?.shippingCost);
      if (price === null || price < 1) continue;
      const total = price + (shipping ?? 0);
      const matches = [...byPrinting.values()].filter(
        (h) =>
          (t.includes(" " + norm(h.setCode!) + " ") ||
            (h.setName && t.includes(" " + norm(h.setName) + " "))) &&
          t.includes(" " + norm(h.collectorNumber!) + " ") &&
          /\b(nm|near mint)\b/.test(t) &&
          /\b(en|english)\b/.test(t) &&
          /\b(nonfoil|non foil)\b/.test(t) &&
          !/\b(foil|etched|promo|showcase|borderless|extended|retro|japanese|german|french|korean|italian|russian|chinese|spanish|portuguese)\b/.test(
            t.replace(/non foil/g, ""),
          ),
      );
      const baseline = matches.length === 1 ? matches[0] : null;
      const old = baseline ? Math.round(baseline.rawUngraded! * 100) : null;
      if (old !== null && (total > old || shipping === null)) continue;
      const comparison =
        baseline && old !== null
          ? "Possible match at or below the " +
            baseline.capturedAt.slice(0, 10) +
            " PriceCharting raw reference of " +
            usd(old) +
            " (" +
            baseline.setCode +
            " #" +
            baseline.collectorNumber +
            ")."
          : "No verified pre-news comparison.";
      const line =
        title +
        "\n" +
        usd(price) +
        (shipping === null ? " plus unknown shipping" : " + " + usd(shipping) + " shipping") +
        " before tax. " +
        comparison +
        "\nhttps://www.ebay.com/itm/" +
        id;
      seen.add(id);
      found.push({ line, total, match: !!baseline });
    } catch {
      /* Ignore malformed marketplace entries. */
    }
  }
  if (!found.length) return [];
  return [
    "eBay asking prices checked " +
      new Date(now).toISOString() +
      ". Confirm printing, condition, shipping and current availability.",
    ...found
      .sort((a, b) => Number(b.match) - Number(a.match) || a.total - b.total)
      .slice(0, 3)
      .map((f) => f.line),
  ];
}
export async function findSpikeListings(signal: WizardsSignal): Promise<string[]> {
  if (
    !process.env.EBAY_CLIENT_ID ||
    !process.env.EBAY_CLIENT_SECRET ||
    !signal.cardName ||
    signal.direction !== "up"
  )
    return [];
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<string[]>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve([]);
      }, 7400);
    });
    const check = async () => {
      const token = await getEbayAccessToken(controller.signal);
      if (!token) return [];
      const query = new URLSearchParams({
        q: "MTG " + signal.cardName,
        limit: "100",
        category_ids: "183454",
        filter: "buyingOptions:{FIXED_PRICE},itemLocationCountry:US",
      });
      const res = await fetch("https://api.ebay.com/buy/browse/v1/item_summary/search?" + query, {
        headers: { Authorization: "Bearer " + token, "X-EBAY-C-MARKETPLACE-ID": "EBAY_US" },
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const data = await res.json();
      if (!Array.isArray(data.itemSummaries)) return [];
      let history: CardPriceSnapshot[] = [];
      try {
        const docs = await getAdminFirestore()
          ?.collection(COLLECTIONS.cardPriceSnapshots)
          .where("cardName", "==", signal.cardName)
          .orderBy(FieldPath.documentId())
          .endBefore(
            "pricecharting_" + new Date(Date.parse(signal.publishedAt) + 86400000).toISOString().slice(0, 10),
          )
          .limitToLast(250)
          .get();
        history = docs?.docs.map((d) => d.data() as CardPriceSnapshot) ?? [];
      } catch {
        /* History is optional. Never claim an old price without evidence. */
      }
      return listingLines(signal, data.itemSummaries, history);
    };
    return await Promise.race([timeout, check()]);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
