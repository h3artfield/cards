import { gunzipSync } from "node:zlib";
// Keep the large generated numeric table out of TypeScript literal inference.
const corpus: { ids: string[]; counts: number[]; links: number[][][] } = JSON.parse(
  gunzipSync(Buffer.from(require("./affinity.json"), "base64")).toString("utf8"),
);
import type { Piece } from "./workshop";
const index = new Map(corpus.ids.map((id, i) => [id, i]));
// Similarity shrinks small samples and discounts staples. No player identifiers or deck rows.
export function peerEvidence(cards: Pick<Piece, "oracleId" | "name" | "land" | "isCommander">[]) {
  const scores = new Map<
    string,
    { score: number; with: string; shared: number; total: number; direct: boolean }
  >();
  for (const card of cards) {
    const i = index.get(card.oracleId);
    if (i == null || card.land) continue;
    for (const [j, n, similarity] of corpus.links[i]) {
      const id = corpus.ids[j],
        old = scores.get(id);
      const direct = card.isCommander;
      const best = !old || direct || (!old.direct && n / corpus.counts[i] > old.shared / old.total);
      scores.set(id, {
        score: (old?.score ?? 0) + similarity * (direct ? 4 : 1),
        with: best ? card.name : old.with,
        shared: best ? n : old.shared,
        total: best ? corpus.counts[i] : old.total,
        direct: direct || !!old?.direct,
      });
    }
  }
  return scores;
}

export const popular = (id: string) => corpus.counts[index.get(id) ?? -1] ?? 0;
