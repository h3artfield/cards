// Offline public-deck aggregates. Do not import this module from client components.
import { gunzipSync } from "node:zlib";
type Pair = [string, string, number, number, number, number, number];
const corpus: { total: number; held: number; pairs: Pair[] } = JSON.parse(
  gunzipSync(Buffer.from(require("./pair-index.json"), "base64")).toString("utf8"),
);
const byName = new Map<string, Pair[]>();
for (const pair of corpus.pairs)
  for (const name of [pair[0], pair[1]]) {
    const list = byName.get(name) ?? [];
    list.push(pair);
    byName.set(name, list);
  }
export function associations(names: string[], allow?: Set<string>) {
  const inside = new Set(names),
    seen = new Set<Pair>();
  const choices: {
    a: string;
    b: string;
    seen: number;
    expected: number;
    repeated: number;
    testExpected: number;
    weight: number;
  }[] = [];
  for (const name of inside)
    for (const p of byName.get(name) ?? []) {
      const other = name === p[0] ? p[1] : p[0];
      if (seen.has(p) || (allow ? !allow.has(other) || inside.has(other) : !inside.has(other))) continue;
      seen.add(p);
      choices.push({
        a: name,
        b: other,
        seen: p[2],
        expected: p[3],
        repeated: p[4],
        testExpected: p[5],
        weight: p[6],
      });
    }
  return choices.sort((a, b) => b.weight - a.weight || b.repeated - a.repeated).slice(0, 12);
}
