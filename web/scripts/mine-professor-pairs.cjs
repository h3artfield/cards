process.chdir(require("path").resolve(__dirname, ".."));
const fs = require("node:fs");
// Discover noncommander pairs in public 100-card decks, conditional on commander colors.
// Keep exact deck duplicates together, and require independent held-out support.
const { createHash } = require("node:crypto");
const dir = "data/milestones/deck-rating/v1/snapshots/2026-09-25/archidekt/raw/";
const sets = new Set(),
  strata = new Map(),
  names = new Map(),
  idx = new Map(),
  counts = new Map(),
  pairs = new Map(),
  leaders = new Map();
function inc(m, k) {
  m.set(k, (m.get(k) || 0) + 1);
}
for (const file of fs.readdirSync(dir).sort()) {
  if (!file.endsWith(".json")) continue;
  const d = JSON.parse(fs.readFileSync(dir + file));
  if (d.private !== false || !d.cards) continue;
  const rows = d.cards.filter(
    (c) => !c.categories?.some((t) => /^(Maybeboard|Sideboard|Considering|Companion)$/i.test(t)),
  );
  if (rows.reduce((s, c) => s + c.quantity, 0) !== 100) continue;
  const lead = rows.filter((c) => c.categories?.includes("Commander")).map((c) => c.card?.oracleCard);
  if (lead.length !== 1 || !lead[0]?.uid || !lead[0].colorIdentity) continue;
  const library = rows
    .map((c) => c.card?.oracleCard)
    .filter((c) => c?.uid && c.uid !== lead[0].uid && !c.superTypes?.includes("Basic"));
  const key = lead[0].uid + "|" + [...new Set(library.map((c) => c.uid))].sort().join();
  if (sets.has(key) || library.length < 40) continue;
  sets.add(key);
  const held = createHash("sha256").update(key).digest()[0] < 51 ? 1 : 0;
  const group = lead[0].colorIdentity.slice().sort().join("/");
  const id = held + "|" + group;
  if (!strata.has(id)) strata.set(id, { n: 0, c: new Map(), held });
  const st = strata.get(id);
  st.n++;
  const ids = new Set();
  for (const c of library) {
    if (!idx.has(c.uid)) {
      idx.set(c.uid, idx.size);
      names.set(idx.get(c.uid), c.name);
    }
    ids.add(idx.get(c.uid));
  }
  const arr = [...ids].sort((a, b) => a - b);
  for (const a of arr) inc(st.c, a);
  for (let i = 0; i < arr.length; i++)
    for (let j = i + 1; j < arr.length; j++) {
      const k = arr[i] * 65536 + arr[j];
      if (!held) {
        inc(counts, k);
        if (counts.get(k) === 1) leaders.set(k, lead[0].uid);
        else if (leaders.get(k) !== lead[0].uid) leaders.set(k, true);
      } else inc(pairs, k);
    }
}
const keep = [];
for (const [k, n] of counts) {
  if (n < 8 || leaders.get(k) !== true) continue;
  const a = Math.floor(k / 65536),
    b = k % 65536;
  const expected = [0, 0];
  for (const { n: N, c, held } of strata.values()) expected[held] += ((c.get(a) || 0) * (c.get(b) || 0)) / N;
  const train = (n + 3) / (expected[0] + 3);
  if (train < 2) continue;
  const test = pairs.get(k) || 0;
  const replication = (test + 2) / (expected[1] + 2);
  if (test >= 3 && replication >= 1.5)
    keep.push([
      names.get(a),
      names.get(b),
      n,
      +expected[0].toFixed(2),
      test,
      +expected[1].toFixed(2),
      +Math.min(train, replication).toFixed(2),
    ]);
}
keep.sort((a, b) => b[6] - a[6] || b[4] - a[4]);
const result = {
  total: sets.size,
  held: [...strata.values()].filter((s) => s.held).reduce((sum, s) => sum + s.n, 0),
  pairs: keep,
};
console.log(result.total, result.held, keep.length, keep.slice(0, 4));
fs.writeFileSync(".cache/paired-evidence.json", JSON.stringify(result));
fs.writeFileSync(
  "src/lib/semantic-visualization/pair-index.json",
  JSON.stringify(require("node:zlib").gzipSync(JSON.stringify(result)).toString("base64")) + "\n",
);
