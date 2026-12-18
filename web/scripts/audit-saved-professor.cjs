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
// Read-only audit: do not persist account data, customer card lists or proprietary notes.
const app = require("firebase-admin/app");
const dbApp = app.initializeApp({
  credential: app.cert(
    JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_KEY, "base64").toString()),
  ),
});
const db = require("firebase-admin/firestore").getFirestore(dbApp);
const store = "the-game-lodge";
async function main() {
  const [ed, stored] = await Promise.all([
    db
      .collection("customerEditableDecks")
      .where("storeSlug", "==", store)
      .select("buildId", "commander.name", "partner.name", "cards", "bracket")
      .get(),
    db.collection("customerSavedDecks").where("storeSlug", "==", store).select("buildId", "bracket").get(),
  ]);
  const samples=[];
  const rows = ed.docs.map((d) => d.data());
  const materialized = new Set(rows.map((d) => d.buildId).filter(Boolean));
  const totals = {
    edited: ed.size,
    saved: stored.size,
    linked: 0,
    artifactRead: 0,
    errors: 0,
    duplicates: 0,
    incomplete: 0,
    unmatched: 0,
    complete: 0,
    conflicts: 0,
    links: 0,
    zeroLines: 0,
    zeroEvents: 0,
    withProbableSwap: 0,
    withReplay: 0,
    archive: 0,
    poorMana: 0,
  };
  const bucket = require("firebase-admin/storage")
    .getStorage(dbApp)
    .bucket(
      process.env.MTG_RAG_BUCKET ||
        process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
        process.env.FIREBASE_PROJECT_ID + ".firebasestorage.app",
    );
  for (const doc of stored.docs) {
    const { buildId, bracket } = doc.data();
    if (materialized.has(buildId)) {
      totals.linked++;
      continue;
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(buildId)) {
      totals.errors++;
      continue;
    }
    try {
      const [buf] = await bucket.file("deck-build-runs/" + buildId + "/canonicalized-deck.json").download();
      const d = JSON.parse(buf.toString());
      rows.push({
        commander: d.commander,
        bracket,
        cards: [...d.nonlands, ...d.lands].map((c) => ({
          name: c.name,
          copies: c.copies ?? 1,
          board: "mainboard",
        })),
      });
      totals.artifactRead++;
    } catch {
      totals.errors++;
    }
  }
  const { diagnose, planChanges } = require("../src/lib/professor-deck-editor/workshop");
  const { stories } = require("../src/lib/semantic-visualization/route-finder");
  const { accessReport } = require("../src/lib/semantic-visualization/access");
  const { workshopEvidence } = require("../src/lib/professor-deck-editor/workshop-server");
  const { lookupGoldenByName } = gold;
  const { lanes, matchup, finish, legacyFinish } = require("../src/lib/professor-deck-editor/matchup");
  const seen = new Set();
  totals.expected = {};
  totals.noMatch = {};
  totals.workedFinishes = 0;
  totals.partner = 0;
  totals.aliasFailures = 0;
  const cat = await require("./lib/load-deck-resolution-catalog").loadDeckResolutionCatalog();
  const { normalizeCardName } = require("../src/lib/collection/owned-index");
  const lookup = new Map();
  for (const c of cat.byOracleId.values()) {
    const key = normalizeCardName(c.canonicalName);
    lookup.set(key, lookup.has(key) ? null : c);
  }
  totals.aliasCards = 0;
  totals.missingCards = 0;
  for (const d of rows) {
    try {
      const get = (c) => {
        const g = cat.byOracleId.get(c.oracleId) || lookupGoldenByName(cat, c.name);
        const match = g || lookup.get(normalizeCardName(c.name));
        if (!g && match) totals.aliasCards++;
        if (!match) totals.missingCards++;
        return {
          name: match?.canonicalName ?? c.name,
          oracleId: g?.oracleId,
          colorIdentity: match?.colorIdentity ?? [],
          copies: c.copies || 1,
          board: "mainboard",
          cardKey: match?.oracleId,
          markerIds: [],
        };
      };
      const cards = d.cards.filter((c) => c.board === "mainboard").map(get);
      const deck = {
        commander: get(d.commander),
        partner: d.partner?.name ? get(d.partner) : null,
        cards,
        revision: 1,
        markers: [],
      };
      const leads = [deck.commander, deck.partner].filter(Boolean);
      const key =
        leads
          .map((c) => c.name)
          .sort()
          .join("|") +
        ";" +
        cards
          .map((c) => c.copies + " " + c.name)
          .sort()
          .join("|");
      if (seen.has(key)) {
        totals.duplicates++;
        continue;
      }
      seen.add(key);
      if (cards.reduce((n, c) => n + c.copies, leads.length) !== 100) {
        totals.incomplete++;
        continue;
      }
      if ([...leads, ...cards].some((c) => !c.oracleId && !lookup.get(normalizeCardName(c.name)))) {
        totals.unmatched++;
        continue;
      }
      const data = await workshopEvidence(deck, cat);
      if (data.cards.some((c) => c.unknown)) {
        totals.aliasFailures++;
        continue;
      }
      totals.partner += Number(leads.length > 1);
      for (const lane of lanes) {
        const r = matchup(data.cards, lane, 4);
        totals.expected[lane] = (totals.expected[lane] || 0) + (r.prob ?? 0);
        totals.noMatch[lane] = (totals.noMatch[lane] || 0) + Number(!r.num);
      }
      totals.workedFinishes += Number(finish(data.cards, 40, 3).length > 0);
      const t = [1, 2, 3, 4, 5].includes(d.bracket) ? d.bracket : 3;
      const report = diagnose(data.cards, t, data.pairs);
      const lines = stories(
        data.cards,
        report.links,
        data.pairs,
        leads.map((c) => c.name),
        data.archive,
      );
      const plans = planChanges(data, t, "Balance", [], "");
      const access = accessReport(data.cards, 100 - leads.length);
      if(process.argv.includes("--playtest")&&!legacyFinish(data.cards,40,3).length){
        samples.push({id:String(samples.length+1).padStart(2,"0"),cards:data.cards,pool:data.pool,pairs:data.pairs,target:t,plans:plans.map(p=>[p.out?.name,p.add.name])})
      }
      totals.complete++;
      totals.links += report.links.length;
      totals.conflicts += Number(!!report.conflicts.length);
      totals.zeroLines += Number(!lines.length);
      totals.zeroEvents += Number(!access.length);
      totals.withReplay += Number(lines.some((l) => l.source === "Forge replay"));
      totals.archive += Number(lines.some((l) => l.source === "Archive + rules"));
      totals.withProbableSwap += Number(plans.length > 0);
      totals.poorMana += Number(report.lands < 33);
    } catch {
      totals.errors++;
    }
  }
  if(process.argv.includes("--playtest")){
    fs.mkdirSync(".cache/local-playtests",{recursive:true});
    fs.writeFileSync(".cache/local-playtests/lists.json",JSON.stringify(samples),{mode:0o600,flag:"wx"})
  }
  console.log(JSON.stringify(totals));
}
main()
  .catch((e) => console.log("Audit failed", Number(e.code) || "read"))
  .finally(async () => {
    await db.terminate();
    await app.deleteApp(dbApp);
  });
