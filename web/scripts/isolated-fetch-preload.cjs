/**
 * Installed only in the isolated Next process via NODE_OPTIONS.
 * Live network is closed. OpenAI, Scryfall, and the mock Shopify shop are fixtures.
 */
const fs = require("node:fs");
const { MockAgent, setGlobalDispatcher } = require("undici");

if (process.env.ISOLATED_APP_TEST !== "1") {
  throw new Error("Isolated fetch preload requires ISOLATED_APP_TEST=1");
}
const emulator = process.env.FIRESTORE_EMULATOR_HOST || "";
if (!/^(127\.0\.0\.1|localhost):\d+$/.test(emulator)) {
  throw new Error("Isolated fetch preload refused a non-loopback Firestore host");
}

const logFile = process.env.ISOLATED_FETCH_LOG;
function note(host) {
  if (logFile) fs.appendFileSync(logFile, `${host}\n`);
}

const aerith = {
  object: "card",
  id: "d041a51c-9a28-4b32-9da3-0f06807959f1",
  oracle_id: "oracle-aerith",
  name: "Aerith, Last Ancient",
  set: "fic",
  set_name: "Final Fantasy Commander",
  collector_number: "76",
  finishes: ["nonfoil", "foil"],
  promo_types: ["surgefoil"],
  frame_effects: [],
  games: ["paper"],
  tcgplayer_id: 631118,
  prices: { usd: "0.30", usd_foil: null },
  image_uris: { normal: "https://fixture.isolated.test/aerith.jpg", small: "https://fixture.isolated.test/aerith.jpg" },
  legalities: { commander: "legal" },
  type_line: "Legendary Creature — Human Cleric",
  colors: ["W"],
  color_identity: ["W"],
  keywords: [],
};
const counter = {
  object: "card",
  id: "b5b2b5c6-7c7a-4e3a-9c1a-counterspell49",
  oracle_id: "oracle-counterspell",
  name: "Counterspell",
  set: "2x2",
  set_name: "Double Masters 2022",
  collector_number: "49",
  finishes: ["nonfoil"],
  promo_types: [],
  frame_effects: [],
  games: ["paper"],
  tcgplayer_id: 285681,
  prices: { usd: "1.25", usd_foil: null },
  image_uris: { normal: "https://fixture.isolated.test/counterspell.jpg", small: "https://fixture.isolated.test/counterspell.jpg" },
  legalities: { commander: "legal" },
  type_line: "Instant",
  colors: ["U"],
  color_identity: ["U"],
  keywords: [],
};

function cardFor(text) {
  const value = String(text).toLowerCase();
  if (value.includes("counterspell") || value.includes("2x2") || value.includes("285681") || value.includes("b5b2b5c6")) return counter;
  return aerith;
}

function visionFor(body) {
  const value = String(body).toLowerCase();
  if (value.includes("counterspell")) {
    return { category: "magic", cardName: "Counterspell", setName: "Double Masters 2022", setCode: "2x2", cardNumber: "49", confidence: 0.95 };
  }
  if (value.includes("unknown-card")) {
    return { category: "magic", cardName: "Unknown Card", confidence: 0.2 };
  }
  return { category: "magic", cardName: "Aerith, Last Ancient", setName: "Final Fantasy Commander", setCode: "fic", cardNumber: "76", confidence: 0.96 };
}

function shopifyData(query) {
  if (query.includes("productCreate")) {
    return {
      productCreate: {
        product: {
          id: "gid://shopify/Product/9001",
          handle: "isolated-card",
          variants: { nodes: [{ id: "gid://shopify/ProductVariant/9002", inventoryItem: { id: "gid://shopify/InventoryItem/9003" } }] },
        },
        userErrors: [],
      },
    };
  }
  if (query.includes("productVariantsBulkUpdate")) {
    return { productVariantsBulkUpdate: { productVariants: [{ id: "gid://shopify/ProductVariant/9002", inventoryItem: { id: "gid://shopify/InventoryItem/9003" } }], userErrors: [] } };
  }
  if (query.includes("inventorySetQuantities")) return { inventorySetQuantities: { userErrors: [] } };
  if (query.includes("publications")) return { publications: { nodes: [{ id: "gid://shopify/Publication/1", name: "Point of Sale" }] } };
  if (query.includes("publishablePublish")) return { publishablePublish: { userErrors: [] } };
  if (query.includes("productDelete")) return { productDelete: { userErrors: [] } };
  return { shop: { name: "Isolated" } };
}

const agent = new MockAgent();
agent.disableNetConnect();
agent.enableNetConnect(/127\.0\.0\.1|localhost/);
setGlobalDispatcher(agent);

const headers = { headers: { "content-type": "application/json" } };

const openai = agent.get("https://api.openai.com");
openai.intercept({ path: /\/v1\/chat\/completions/, method: "POST" }).reply(200, (opts) => {
  note("api.openai.com");
  return JSON.stringify({ choices: [{ message: { content: JSON.stringify(visionFor(opts.body)) } }] });
}, headers).persist();

const scryfall = agent.get("https://api.scryfall.com");
scryfall.intercept({ path: /.*/, method: "GET" }).reply(200, (opts) => {
  note("api.scryfall.com");
  const path = String(opts.path);
  if (path.includes("/cards/search") || path.includes("/cards/autocomplete") || path.includes("/cards/named")) {
    const card = cardFor(decodeURIComponent(path));
    if (path.includes("autocomplete")) return JSON.stringify({ data: [card.name] });
    return JSON.stringify({ data: [card], has_more: false, total_cards: 1 });
  }
  return JSON.stringify(cardFor(path));
}, headers).persist();
scryfall.intercept({ path: /.*/, method: "POST" }).reply(200, (opts) => {
  note("api.scryfall.com");
  return JSON.stringify({ data: [cardFor(opts.body)] });
}, headers).persist();

const shop = agent.get("https://mock-shop.myshopify.com");
shop.intercept({ path: /.*/, method: "POST" }).reply(200, (opts) => {
  note("mock-shop.myshopify.com");
  const raw = String(opts.body ?? "");
  let query = raw;
  try { query = JSON.parse(raw).query ?? raw; } catch { /* form body */ }
  if (String(opts.path).includes("access_token")) {
    return JSON.stringify({ access_token: "isolated-mock-token", expires_in: 86400 });
  }
  return JSON.stringify({ data: shopifyData(query) });
}, headers).persist();
