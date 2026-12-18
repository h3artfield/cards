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

const live = process.argv.includes("--live"),
  id = process.argv[2];
if (!/^\d\d$/.test(id)) throw Error("Two digit run ID");
const root = ".cache/full";
fs.mkdirSync(root, { recursive: true });
const native = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (!live || !/^https:\/\/api\.openai\.com\/v1\/responses(?:\/resp_[a-zA-Z0-9_-]+)?$/.test(String(url)))
    throw Error("Isolated build: blocked external request");
  if (opts.method === "POST") {
    const b = JSON.parse(opts.body);
    if (
      b.model !== "gpt-5.6-luna" ||
      b.tools?.length ||
      !(b.max_output_tokens <= 128000) ||
      b.service_tier ||
      b.reasoning?.mode === "pro"
    )
      throw Error("model or tier outside cap");
    // Reserve $0.40 per call (including failed attempts). Atomic tickets shared by all runs.
    let k = 0;
    for (; k < 25; k++) {
      try {
        fs.writeFileSync(
          root + "/ticket-" + k,
          JSON.stringify({ id, limit: b.max_output_tokens, reason: b.reasoning?.effort }),
          { flag: "wx" },
        );
        break;
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
    }
    if (k === 25) throw Error("Budget exhausted");
    console.log("request", k, b.reasoning?.effort, b.max_output_tokens);
  }
  const res = await native(url, { ...opts, redirect: "error" });
  const j = await res
    .clone()
    .json()
    .catch(() => null);
  if (j?.usage)
    fs.appendFileSync(
      root + "/" + id + ".usage",
      JSON.stringify({ id: j.id, in: j.usage.input_tokens, out: j.usage.output_tokens }) + "\n",
    );
  if (!res.ok) console.log("HTTP", res.status, j?.error?.code);
  return res;
};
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
    .gunzipSync(fs.readFileSync(".cache/scryfall-bulk/oracle_cards-2026-11-03T10-02-04-085+00-00.jsonl.gz"))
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
    catalogVersion: "2026-11-03",
    loadedAt: new Date().toISOString(),
  };
};
(async () => {
  const lib = (n) => require("../src/lib/deck-synthesis/professor-" + n);
  const catalog = await require("./lib/load-deck-resolution-catalog").loadDeckResolutionCatalog();
  const { runP0SelftestV111 } = lib("sol-directed-build-worker-v1-1-1");
  const p0TruthPass = runP0SelftestV111(catalog);
  console.log("P0", p0TruthPass, catalog.cardCount);
  if (!p0TruthPass) throw Error("P0 failed");
  const cases = [
    ["Krenko, Mob Boss", "Goblin tribal with haste, token damage and a way to recover after a wipe"],
    ["Brago, King Eternal", "Blink for repeatable value and win with creatures. Avoid infinite loops."],
    ["Azusa, Lost but Seeking", "Landfall creatures and extra land drops with graveyard recovery"],
  ];
  const [commanderName, deckTheme] = cases[Number(id) % 3];
  const commander = lib("commander-catalog-v4-17-v1").resolveCommanderBlueprintFromCatalogV417({
    catalog,
    commanderName,
  });
  console.log(commanderName, commander.oracleId);
  if (!live) return;
  const start = Date.now();
  const result = await lib("sol-directed-commander-build-service-v1-1-1").runSolDirectedCommanderBuild({
    catalog,
    p0TruthPass,
    scoreDeck: true,
    storeId: "offline",
    storeSlug: "offline",
    userId: null,
    commanderName,
    commanderOracleId: commander.oracleId,
    bracket: 3,
    mode: "build",
    deckTheme,
    playstyle: "Proactive with interaction",
    winPreference: "Combat damage and synergistic finishers",
    commanderStyle: "lean into what makes this commander unique",
    onStatus: (s) => {
      const line = Math.round((Date.now() - start) / 1000) + "s " + s;
      console.log(line);
      fs.appendFileSync(root + "/" + id + ".status", line + "\n");
    },
  });
  fs.writeFileSync(root + "/" + id + ".json", JSON.stringify(result));
  console.log(result.failureCode, result.failureMessage?.slice(0, 300), Object.keys(result));
})().catch((e) => {
  console.error(e.stack?.slice(0, 820));
  process.exitCode = 1;
});
