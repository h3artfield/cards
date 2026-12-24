import {createHash} from "node:crypto";
import { atlasAvailable,atlasNeighbors,placeCards,releaseAtlas } from "./atlas-server";
import overlay from "./catalog-delta.json";
import { createGunzip, gunzipSync } from "node:zlib";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import readline from "node:readline";
import type { SemanticMapClusterSummary, SemanticMapManifest, SemanticMapPoint } from "./types";
import { join } from "node:path";
import { paperCatalog } from "../deck-builder/paper-catalog";
import { SEMANTIC_VISUALIZATION_DIR, semanticMapArtifactPath } from "./artifact-paths";

type NeighborRow = {
  oracleId: string;
  neighbors: Array<{ oracleId: string; distance: number }>;
};

const overlayLabels = new Map(overlay.labels as [string,string[]][]);
const extraRows = overlay.supplement as unknown as Array<NeighborRow & {point:SemanticMapPoint}>;
const projectedIds = new Set<string>();
export function roleSource(id:string,role:string) {
  return projectedIds.has(id)||overlayLabels.get(id)?.includes(role) ? "oracle-inferred-v1" : null;
}
let cachedManifest: SemanticMapManifest | null = null;
let cachedPoints: SemanticMapPoint[] | null = null;
type NeighborIndex = Map<string, Array<{ oracleId: string; distance: number }>>;
let cachedNeighbors: Promise<NeighborIndex> | null = null;
let cachedClusters: SemanticMapClusterSummary[] | null = null;
let cachedPointsById: Map<string, SemanticMapPoint> | null = null;
let cachedNameIndex: Map<string, SemanticMapPoint[]> | null = null;

export function semanticMapArtifactsAvailable(): boolean {
  return existsSync(semanticMapArtifactPath("manifest")) && existsSync(semanticMapArtifactPath("points"));
}

export function loadSemanticMapManifest(): SemanticMapManifest {
  if (cachedManifest) return cachedManifest;
  const raw = readFileSync(semanticMapArtifactPath("manifest"), "utf8");
  cachedManifest = JSON.parse(raw) as SemanticMapManifest;
  cachedManifest.populationCount=loadSemanticMapPoints().length;
  if(atlasAvailable()){
    cachedManifest.embeddingVersion="oracle-tfidf-actions-v2";
    cachedManifest.disclaimer="3D proximity estimates local similarity among paper cards. Compare uses cosine distance across the full feature set. Gameplay links require separate rules evidence.";
    cachedManifest.label="Professor · Card atlas";
    cachedManifest.generatedAt=statSync(join(SEMANTIC_VISUALIZATION_DIR,"professor-v2-geometry.gz")).mtime.toISOString();
    cachedManifest.projectionVersion="umap-3d-refined-v2";
    cachedManifest.pca2dVersion="pca-2d-v2";
    cachedManifest.contentHash=createHash("sha256").update(JSON.stringify(loadSemanticMapPoints().map(p=>[p.oracleId,p.x,p.y,p.z]))).digest("hex");
  }else cachedManifest.disclaimer+=" Supplemental positions use weighted feature neighbors and remain under review. Supplemental roles are inferred from Oracle text.";
  return cachedManifest;
}

export function loadSemanticMapPoints(): SemanticMapPoint[] {
  if (cachedPoints) return cachedPoints;
  const buf = gunzipSync(readFileSync(semanticMapArtifactPath("points")));
  const { paper, commanders } = paperCatalog();
  cachedPoints = (JSON.parse(buf.toString("utf8")) as SemanticMapPoint[]).filter(p=>paper.has(p.oracleId));
  cachedPointsById = new Map(cachedPoints.map((p) => [p.oracleId, p]));
  for (const [id,roles] of overlayLabels) {
    const p=cachedPointsById.get(id);
    if (p && !p.structuralInvalid) p.derivedRoles=[...new Set([...p.derivedRoles,...roles])];
  }
  for(const {point} of extraRows){
    if(!paper.has(point.oracleId)||cachedPointsById.has(point.oracleId))continue;
    projectedIds.add(point.oracleId);
    cachedPoints.push(point);
    cachedPointsById.set(point.oracleId,point);
  }
  for(const p of cachedPoints)p.commanderEligible=commanders.get(p.oracleId)?.commanderClassification.canBeSoleCommander === true;
  placeCards(cachedPoints);
  cachedNameIndex = new Map();
  for (const p of cachedPoints) {
    const key = p.normalizedName;
    const bucket = cachedNameIndex.get(key) ?? [];
    bucket.push(p);
    cachedNameIndex.set(key, bucket);
  }
  return cachedPoints;
}

export function getSemanticMapPoint(oracleId: string): SemanticMapPoint | undefined {
  loadSemanticMapPoints();
  return cachedPointsById?.get(oracleId);
}

export function searchSemanticMapPoints(query: string, limit = 20): SemanticMapPoint[] {
  loadSemanticMapPoints();
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const results: SemanticMapPoint[] = [];
  for (const p of cachedPoints ?? []) {
    if (p.name.toLowerCase().includes(q) || p.normalizedName.includes(q.replace(/[^a-z0-9]/g, ""))) {
      results.push(p);
      if (results.length >= limit) break;
    }
  }
  return results;
}

export async function loadSemanticMapNeighbors(): Promise<
  Map<string, Array<{ oracleId: string; distance: number }>>
> {
  if (cachedNeighbors) return cachedNeighbors;
  const pending = readNeighbors();
  cachedNeighbors = pending;
  try {
    return await pending;
  } catch (error) {
    if (cachedNeighbors === pending) cachedNeighbors = null;
    throw error;
  }
}

async function readNeighbors(): Promise<NeighborIndex> {
  const points = new Set(loadSemanticMapPoints().map(p=>p.oracleId));
  const index = await readRawNeighbors();
  for (const [id,neighbors] of index) {
    if (!points.has(id)) index.delete(id);
    else index.set(id,neighbors.filter(n=>points.has(n.oracleId)));
  }
  return index;
}

async function readRawNeighbors(): Promise<NeighborIndex> {
  if(atlasAvailable())return atlasNeighbors();
  const index: NeighborIndex = new Map();
  for(const {point,neighbors} of extraRows)index.set(point.oracleId,neighbors);
  const path = semanticMapArtifactPath("neighbors");
  if (!existsSync(path)) return index;

  const input = createReadStream(path).pipe(createGunzip());
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as NeighborRow;
    index.set(row.oracleId, row.neighbors);
  }
  return index;
}

export function loadSemanticMapClusters(): SemanticMapClusterSummary[] {
  if (cachedClusters) return cachedClusters;
  // Recount both projections after paper filtering, including representatives.
  {
    const groups=new Map<number,SemanticMapPoint[]>();
    for(const p of loadSemanticMapPoints()){
      const g=groups.get(p.clusterId)??[];g.push(p);groups.set(p.clusterId,g);
    }
    const top=(items:string[])=>{
      const freq=new Map<string,number>();
      for(const x of items)freq.set(x,(freq.get(x)??0)+1);
      return [...freq].sort((a,b)=>b[1]-a[1]).slice(0,8);
    };
    cachedClusters=[...groups].map(([clusterId,g])=>({
      clusterId,size:g.length,
      topActions:top(g.flatMap(p=>p.topActions)).map(([action,count])=>({action,count})),
      topDerivedRoles:top(g.flatMap(p=>p.derivedRoles)).map(([role,count])=>({role,count})),
      topAbilityTypes:top(g.flatMap(p=>p.abilityTypes)).map(([abilityType,count])=>({abilityType,count})),
      representativeCards:g.slice(0,5).map(({name,oracleId})=>({name,oracleId}))
    }));
    return cachedClusters;
  }
}

export function clearSemanticMapArtifactCache(): void {
  releaseAtlas();
  projectedIds.clear();
  cachedManifest = null;
  cachedPoints = null;
  cachedNeighbors = null;
  cachedClusters = null;
  cachedPointsById = null;
  cachedNameIndex = null;
}
