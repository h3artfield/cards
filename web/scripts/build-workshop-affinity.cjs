// Offline build. Only aggregate co-occurrence leaves the public snapshot.
const fs = require("node:fs"),
  path = require("node:path");
process.chdir(path.resolve(__dirname, ".."));
const dir = "data/milestones/deck-rating/v1/snapshots/2026-09-25/archidekt/raw/";
const holdout = new Set(JSON.parse(fs.readFileSync(".cache/workshop-holdout.json", "utf8")));
const ids = new Map(),
  counts = [],
  edges = [],
  seen = new Set();
function index(id) {
  if (!ids.has(id)) {
    ids.set(id, ids.size);
    edges.push(new Map());
    counts.push(0);
  }
  return ids.get(id);
}
for (const f of fs.readdirSync(dir).sort()) {
  if (!f.endsWith(".json") || holdout.has(f.slice(0, -5))) continue;
  const raw = JSON.parse(fs.readFileSync(dir + f, "utf8"));
  if (raw.private !== false || !raw.cards) continue;
  const cards = raw.cards.filter(
    (c) => !c.categories?.some((t) => /^(Maybeboard|Sideboard|Considering|Companion)$/i.test(t)),
  );
  if (cards.reduce((s, c) => s + c.quantity, 0) !== 100) continue;
  const list = [
    ...new Set(
      cards
        .map((c) => c.card?.oracleCard)
        .filter((c) => c?.uid && !c.superTypes?.includes("Basic"))
        .map((c) => c.uid),
    ),
  ].sort();
  if (list.length < 45 || seen.has(list.join())) continue;
  seen.add(list.join());
  const keys = list.map(index);
  for (const i of keys) {
    counts[i]++;
    const e = edges[i];
    for (const j of keys) if (i !== j) e.set(j, (e.get(j) || 0) + 1);
  }
}
const affinity = {
  size: seen.size,
  ids: [...ids.keys()],
  counts,
  links: edges.map((e, i) =>
    [...e]
      .filter(([j, n]) => n >= 3 && n * seen.size > 2 * counts[j] * counts[i])
      .map(([j, n]) => [j, n, Math.round((100 * n) / Math.sqrt((counts[i] + 6) * (counts[j] + 6)))])
      .sort((a, b) => b[2] - a[2])
      .slice(0, 18),
  ),
};
console.log(affinity.size, ids.size, affinity.links.flat().length);
if (affinity.size < 100) throw Error("Insufficient corpus");
fs.writeFileSync(
  "src/lib/professor-deck-editor/affinity.json",
  JSON.stringify(require("node:zlib").gzipSync(JSON.stringify(affinity)).toString("base64")) + "\n",
);
