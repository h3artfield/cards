import { browseInventoryItems, cardLinkKeyFromScan, countItemsNeedingImageCache, parseInventorySort } from "../src/lib/inventory/search";
import type { InventoryItem } from "../src/lib/types";

let passed = 0;
let failed = 0;

function assert(cond: boolean, msg: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ ${msg}`);
  }
}

const items: InventoryItem[] = [
  {
    id: "1",
    storeId: "s",
    source: "tcgplayer_import",
    displayName: "Pikachu",
    setName: "Base Set",
    productLine: "Pokemon",
    quantity: 2,
    listPrice: 5,
    acquiredAt: "2026-01-01",
    tcgplayerProductId: "12345",
    tcgplayerListingKey: "12345|nm",
    frontImageUrl: "https://tcgplayer-cdn.tcgplayer.com/product/12345_in_1000x1000.jpg",
  },
  {
    id: "2",
    storeId: "s",
    source: "tcgplayer_import",
    displayName: "Charizard",
    setName: "Base Set",
    productLine: "Pokemon",
    quantity: 0,
    listPrice: 500,
    acquiredAt: "2026-01-01",
    tcgplayerProductId: "99999",
    tcgplayerListingKey: "99999|nm",
  },
  {
    id: "3",
    storeId: "s",
    source: "tcgplayer_import",
    displayName: "Lightning Bolt",
    productLine: "Magic",
    quantity: 1,
    listPrice: 3,
    acquiredAt: "2026-01-01",
    status: "listed",
    shopifyListing: { productId: "p1", variantId: "v1", listedAt: "2026-01-02" },
    tcgplayerProductId: "2",
    tcgplayerListingKey: "2|nm",
  },
  {
    id: "4",
    storeId: "s",
    source: "buyback",
    displayName: "Sold card",
    quantity: 1,
    acquiredAt: "2026-01-01",
    status: "sold",
  },
];

const all = browseInventoryItems(items, {});
assert(all.total === 3, "excludes sold rows");
assert(all.items.length === 3, "returns active rows");

const search = browseInventoryItems(items, { q: "pikachu" });
assert(search.total === 1, "search by name");
assert(search.items[0]?.id === "1", "search finds pikachu");

const inStock = browseInventoryItems(items, { stock: "in_stock" });
assert(inStock.total === 2, "in_stock filter");

const catalog = browseInventoryItems(items, { stock: "catalog" });
assert(catalog.total === 1 && catalog.items[0]?.id === "2", "catalog filter");

const listed = browseInventoryItems(items, { listed: "listed" });
assert(listed.total === 1 && listed.items[0]?.id === "3", "listed filter");

const unlisted = browseInventoryItems(items, { listed: "unlisted" });
assert(unlisted.total === 2, "unlisted filter");

const page2 = browseInventoryItems(items, { limit: 1, page: 2 });
assert(page2.page === 2 && page2.items.length === 1, "pagination");

assert(countItemsNeedingImageCache(items) === 1, "counts tcgplayer cdn pending");

// Sorting the inventory sheet, and finding a card from its scanned label.
{
  const row = (id: string, name: string, more: Partial<InventoryItem>): InventoryItem => ({ id, storeId: "s", source: "tcgplayer_import", displayName: name, quantity: 1, listPrice: 1, acquiredAt: "2026-01-01", ...more });
  const stock = [
    row("a", "Sol Ring", { listPrice: 7, quantity: 2, shelfLocation: "4-1", acquiredAt: "2026-03-01", cardLinkKey: "593337-nm" }),
    row("b", "Lightning Bolt", { listPrice: 2.5, quantity: 9, shelfLocation: "2-2", acquiredAt: "2026-05-01", cardLinkKey: "8000-nm-f" }),
    row("c", "Black Lotus", { listPrice: 9000, quantity: 1, shelfLocation: "10-1", acquiredAt: "2026-01-01", lastImportBatchAt: "2026-06-01", cardLinkKey: "m-3f9a1c2b7d-lp" }),
    row("d", "Counterspell", { listPrice: 2.5, quantity: 4, shelfLocation: "Binder U", acquiredAt: "2026-02-01" }),
    row("e", "Arcane Signet", { listPrice: 1, quantity: 3, acquiredAt: "2026-04-01" }),
  ];
  const order = (query: Parameters<typeof browseInventoryItems>[1]) => browseInventoryItems(stock, query).items.map((i) => i.id).join("");
  assert(order({ sort: "name" }) === "ecdba", "name A to Z");
  assert(order({ sort: "name", dir: "desc" }) === "abdce", "name Z to A");
  assert(order({ sort: "price" }) === "cadbe", "price: dearest first, ties by name");
  assert(order({ sort: "price", dir: "asc" }) === "edba c".replace(" ", ""), "price: cheapest first, ties by name");
  assert(order({ sort: "qty" }) === "bdeac", "quantity: most first (as before)");
  assert(order({ sort: "qty", dir: "asc" }) === "caedb", "quantity: fewest first");
  assert(order({ sort: "location" }) === "bacde", "location: 2-2, 4-1, 10-1, Binder U in shelf order, and a card with no location last");
  assert(order({ sort: "location", dir: "desc" }) === "dcabe", "location reversed still leaves the unplaced card last");
  assert(order({ sort: "newest" }) === "cbead", "newest: by the last import that added copies, else when it came in");
  assert(order({ sort: "newest", dir: "asc" }) === "daebc", "oldest first");
  assert(order({}) === "bdeac", "no sort given: the older quantity order, unchanged");
  assert(parseInventorySort("price") === "price" && parseInventorySort("drop table") === null && parseInventorySort(null) === null, "only known sorts are accepted");

  assert(cardLinkKeyFromScan("https://cardscanner9000.com/s/the-game-lodge/c/593337-nm") === "593337-nm", "a scanned label's address gives its key");
  assert(cardLinkKeyFromScan("HTTPS://X.TEST/s/a/c/8000-NM-F/") === "8000-nm-f", "whatever its case, with or without a trailing slash");
  assert(cardLinkKeyFromScan("m-3f9a1c2b7d-lp") === "m-3f9a1c2b7d-lp" && cardLinkKeyFromScan("593337-nm") === "593337-nm", "a bare key works, for hand-added cards too");
  assert(cardLinkKeyFromScan("sol ring") === null && cardLinkKeyFromScan("593337") === null && cardLinkKeyFromScan("https://x.test/s/a/c/") === null && cardLinkKeyFromScan("") === null, "ordinary search text is not a label");
  assert(order({ q: "https://cardscanner9000.com/s/the-game-lodge/c/8000-nm-f" }) === "b", "scanning a label finds exactly that card");
  assert(order({ q: "m-3f9a1c2b7d-lp" }) === "c" && order({ q: "593337-nm-f" }) === "", "by key alone; and the foil key does not find the non-foil");
  assert(order({ q: "bolt", sort: "name" }) === "b", "ordinary search is unchanged");
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
