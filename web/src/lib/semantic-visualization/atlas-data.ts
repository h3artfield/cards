import { loadSemanticMapPoints, getSemanticMapPoint, loadSemanticMapNeighbors } from "./artifact-loader";
import { atlasAvailable, localProjection, sharedSignals, vectorDistance } from "./atlas-server";
import type { AtlasData, NearData } from "./atlas-types";

let memo: AtlasData | undefined;
export function atlasOverview(): AtlasData {
  if (memo) return memo;
  const metrics = atlasAvailable();
  const points = loadSemanticMapPoints();
  const rows: AtlasData["rows"] = [];
  for (const p of points) {
    if (![p.x, p.y, p.z].every(Number.isFinite)) continue;
    rows.push([
      p.oracleId,
      p.name,
      Math.round(p.x * 1000),
      Math.round(p.y * 1000),
      Math.round(p.z * 1000),
      p.clusterId,
    ]);
  }
  return (memo = { rows, metrics });
}

export async function atlasFocus(
  id: string,
  read: (id: string) => { text: string; legal?: boolean } | undefined,
): Promise<NearData | null> {
  const p = getSemanticMapPoint(id);
  if (!p) return null;
  const near = ((await loadSemanticMapNeighbors()).get(id) ?? []).filter(
    (n) => n.oracleId !== id && !!getSemanticMapPoint(n.oracleId),
  );
  const projection = atlasAvailable() ? localProjection(id, near) : undefined;
  const describe = (oracleId: string) => {
    const pt = getSemanticMapPoint(oracleId)!;
    const facts = read(oracleId);
    return {
      id: oracleId,
      name: pt.name,
      type: pt.typeLine,
      mv: pt.manaValue,
      cost: pt.manaCost ?? "",
      colors: pt.colorIdentity,
      roles: pt.derivedRoles,
      actions: pt.topActions,
      text: facts?.text ?? "",
      legal: facts?.legal,
    };
  };
  const cards = near
    .map((n) => ({
      ...describe(n.oracleId),
      distance: vectorDistance(id, n.oracleId),
      offset: projection?.offsets[n.oracleId],
      common: sharedSignals(id, n.oracleId).map((t) => t.feature),
    }))
    .sort((a, b) => (a.distance ?? 2) - (b.distance ?? 2));
  return { center: describe(id), cards, stress: projection?.stress };
}
