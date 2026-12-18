// Run from web with node scripts/refresh-professor-preview-pools.cjs.
// Pass --refresh to replace the card data, candidate pools and combo evidence
// in the three local shelf demos after checking their original deck lists.
// Uses the production workshop pipeline with the local Dec 16 oracle snapshot.
global.fetch = () => {
  throw Error("Offline only");
};
require("node:net").Socket.prototype.connect = global.fetch;
process.chdir(require("path").resolve(__dirname, ".."));
const fs = require("fs"),
  ts = require("typescript"),
  m = require("module"),
  res = m._resolveFilename,
  path = require("path");
m._resolveFilename = function (n, ...a) {
  return res.call(this, n.startsWith("@/") ? path.join(process.cwd(), "src", n.slice(2)) : n, ...a);
};
require.extensions[".ts"] = (mod, f) =>
  mod._compile(
    ts.transpileModule(fs.readFileSync(f, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText,
    f,
  );

const admin = require.resolve("../src/lib/firebase/admin");
require.cache[admin] = {
  loaded: true,
  exports: {
    getAdminFirestore: () => null,
    getAdminStorage: () => null,
    isAdminConfigured: () => false,
    ensureFirebaseAdmin: () => false,
  },
};
const gold = require("./lib/load-golden-catalog-index");
gold.loadGoldenCatalogIndex = async () => {
  const byOracleId = new Map(),
    byNormalizedName = new Map(),
    byOracleTextHash = new Map();
  const { normalizeOracleName } = require("../src/lib/deck-builder/golden-catalog/normalize-name");
  const bulk = require("zlib")
    .gunzipSync(fs.readFileSync(".cache/local-playtests/oracle-dec16.jsonl.gz"))
    .toString()
    .trim()
    .split(/\r?\n/);
  const push = (m, k, c) => m.set(k, [...(m.get(k) || []), c]);
  for (const line of bulk) {
    const r = JSON.parse(line);
    if (
      !r.oracle_id ||
      ["art_series", "token", "double_faced_token", "emblem", "reversible_card"].includes(r.layout)
    )
      continue;
    const face = (f) => ({
      name: f.name,
      power: f.power,
      toughness: f.toughness,
      manaCost: f.mana_cost,
      typeLine: f.type_line,
      oracleText: f.oracle_text,
      colors: f.colors,
    });
    const c = {
      ...face(r),
      canonicalName: r.name,
      oracleId: r.oracle_id,
      oracleText: r.oracle_text ?? "",
      manaValue: r.cmc,
      producedMana: r.produced_mana ?? [],
      colorIdentity: r.color_identity,
      layout: r.layout,
      legalities: r.legalities,
      keywords: r.keywords,
      cardFaces: r.card_faces?.map(face) ?? [],
      normalizedName: normalizeOracleName(r.name),
      colors: r.colors ?? [],
    };
    byOracleId.set(c.oracleId, c);
    push(byNormalizedName, c.normalizedName, c);
    push(byOracleTextHash, gold.goldenOracleTextHash(c.oracleText), c);
  }
  return {
    byOracleId,
    byNormalizedName,
    byOracleTextHash,
    cardCount: byOracleId.size,
    catalogVersion: "2026-12-16",
    loadedAt: new Date().toISOString(),
  };
};

const { planChanges } = require("../src/lib/professor-deck-editor/workshop");
const { workshopEvidence } = require("../src/lib/professor-deck-editor/workshop-server");
const assert = require("node:assert/strict");
if (require.main === module)
  (async () => {
    const catalog = await require("../scripts/lib/load-deck-resolution-catalog").loadDeckResolutionCatalog();
    for (const index of [0, 1, 2]) {
      const dst = ".cache/card-studio/src/app/lab-full-shelf-" + index + "/sample.json";
      const sample = JSON.parse(fs.readFileSync(dst));
      const data = await workshopEvidence(sample.deck, catalog);
      assert.deepEqual(
        data.cards.map((c) => [c.name, c.quantity, c.key]),
        sample.data.cards.map((c) => [c.name, c.quantity, c.key]),
      );
      assert(data.pool.length > 0);
      for (const candidate of data.pool) {
        const c = catalog.byOracleId.get(candidate.oracleId);
        assert(c && c.colorIdentity.every((ci) => sample.deck.commander.colorIdentity.includes(ci)));
        assert(!data.cards.some((other) => other.oracleId === candidate.oracleId));
      }
      const choices = planChanges(data, 3, "Balance", [], "");
      console.log(index, data.cards.length, data.pool.length, data.pairs?.length, choices.length);
      if (process.argv.includes("--refresh"))
        fs.writeFileSync(
          dst,
          JSON.stringify({
            ...sample,
            data: { ...sample.data, cards: data.cards, pool: data.pool, pairs: data.pairs },
          }),
        );
    }
  })();
