import snapshot from "./sld-products.json";

// TCGplayer Magic / Secret Lair Drop Series. Only product identities are
// stored here. Prices always come from the existing condition-specific feed.
export const sldCatalogUrl = "https://tcgcsv.com/tcgplayer/1/2576/products";
type Product = {
  productId: number;
  name: string;
  groupId: number;
  extendedData?: { name: string; value: string }[];
};
type Index = Record<string, string[]>; // [regular id or "", rainbow id or ""]
const numberKey = (value: string) => value.trim().replace(/^0+(?=\d)/, "");
const rainbow = / \(Rainbow Foil\)$/i;

export function buildSldIndex(products: Product[]): Index {
  const groups = new Map<string, Product[]>();
  for (const row of products) {
    if (row.groupId !== 2576 || !Number.isSafeInteger(row.productId) || row.productId <= 0) continue;
    const n = numberKey(row.extendedData?.find((d) => d.name === "Number")?.value ?? "");
    if (!/^\d+$/.test(n)) continue;
    const group = groups.get(n) ?? [];
    group.push(row);
    groups.set(n, group);
  }
  const index: Index = {};
  for (const [n, rows] of groups) {
    const foil = rows.filter((p) => rainbow.test(p.name));
    const plain = rows.filter((p) => !rainbow.test(p.name));
    if (foil.length > 1 || plain.length > 1) continue;
    if (foil.length && plain.length && foil[0].name.replace(rainbow, "") !== plain[0].name) continue;
    index[n] = [
      plain.length ? String(plain[0].productId) : "",
      foil.length ? String(foil[0].productId) : "",
    ];
  }
  return index;
}

let cached: Promise<Index> | undefined;
let retryAt = 0;
async function refresh(): Promise<Index> {
  if (!cached || Date.now() > retryAt) {
    retryAt = Date.now() + 6 * 3600_000;
    cached = (async () => {
      const res = await fetch(sldCatalogUrl, {
        headers: { Accept: "application/json", "User-Agent": "CardScanner9000-Inventory/1.0" },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) throw Error("Catalog unavailable");
      return buildSldIndex((await res.json()).results);
    })().catch(() => {
      retryAt = Date.now() + 300_000;
      return {};
    });
  }
  return cached;
}

type Printing = {
  setCode: string;
  collectorNumber: string;
  tcgplayerId?: string;
  tcgplayerRainbowId?: string;
};
export async function enrichSld<T extends Printing>(hit: T): Promise<T> {
  if (hit.setCode.toLowerCase() !== "sld") return hit;
  const number = numberKey(hit.collectorNumber);
  if (!/^\d+$/.test(number)) return hit;
  let pair = (snapshot as Index)[number];
  if (!pair || (hit.tcgplayerId && !pair.includes(hit.tcgplayerId))) pair = (await refresh())[number];
  // Require the same collector number and agreement with the Scryfall
  // product when present. Never infer an id by adding one to the other.
  if (!pair?.[1] || (hit.tcgplayerId && !pair.includes(hit.tcgplayerId))) return hit;
  return { ...hit, tcgplayerId: pair[0] || undefined, tcgplayerRainbowId: pair[1] };
}
