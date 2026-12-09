import { requireFirestore } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { parseStoreListCsvV1, type CombinedRowV1 } from "./combined-list";
import { cardLinkKeyV1 } from "./card-link-key";

export type IntakeJobStatus = "review" | "publishing" | "live";

export type IntakeChannels = {
  shelfAndOnline: number;
  onlineOnly: number;
  inStoreOnly: number;
};

export type IntakeJob = {
  id: string;
  createdAt: string;
  by: string;
  status: IntakeJobStatus;
  cardCount: number;
  unitCount: number;
  fileNames: string[];
  channels: IntakeChannels;
  liveAt?: string;
  publishingStartedAt?: string;
  inventoryIds: string[];
};

export type IntakeRow = {
  id: string;
  order: number;
  productLine: string;
  productName: string;
  condition: string;
  number: string;
  setName: string;
  rarity: string;
  inStore: number;
  online: number;
  storePrice: number | null;
  priceLocked: boolean;
  location: string;
  tcgplayerId: string;
  priceNote: string;
};

/** Copies that exist once. A Commander staple is counted in both columns for the same copies. */
export function intakePhysicalCopies(row: Pick<IntakeRow, "inStore" | "online">): number {
  const inStore = Math.max(0, Math.trunc(row.inStore));
  const online = Math.max(0, Math.trunc(row.online));
  if (inStore > 0 && online > 0 && inStore === online) return inStore;
  return inStore + online;
}

export function intakeChannels(rows: Pick<IntakeRow, "inStore" | "online">[]): IntakeChannels {
  const counts: IntakeChannels = { shelfAndOnline: 0, onlineOnly: 0, inStoreOnly: 0 };
  for (const row of rows) {
    if (row.inStore > 0 && row.online > 0) counts.shelfAndOnline += 1;
    else if (row.online > 0) counts.onlineOnly += 1;
    else if (row.inStore > 0) counts.inStoreOnly += 1;
  }
  return counts;
}

function jobs(storeId: string) {
  return requireFirestore().collection(COLLECTIONS.stores).doc(storeId).collection(COLLECTIONS.intakeJobs);
}

function rowsOf(storeId: string, jobId: string) {
  return jobs(storeId).doc(jobId).collection("rows");
}

function asJob(id: string, data: Record<string, unknown>): IntakeJob {
  const channels = (data.channels ?? {}) as Record<string, unknown>;
  const status: IntakeJobStatus = data.status === "live" ? "live" : data.status === "publishing" ? "publishing" : "review";
  return {
    id,
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
    by: typeof data.by === "string" ? data.by : "Store login",
    status,
    cardCount: Number(data.cardCount) || 0,
    unitCount: Number(data.unitCount) || 0,
    fileNames: Array.isArray(data.fileNames) ? data.fileNames.filter((name) => typeof name === "string") : [],
    channels: {
      shelfAndOnline: Number(channels.shelfAndOnline) || 0,
      onlineOnly: Number(channels.onlineOnly) || 0,
      inStoreOnly: Number(channels.inStoreOnly) || 0,
    },
    liveAt: typeof data.liveAt === "string" ? data.liveAt : undefined,
    publishingStartedAt: typeof data.publishingStartedAt === "string" ? data.publishingStartedAt : undefined,
    inventoryIds: Array.isArray(data.inventoryIds) ? data.inventoryIds.filter((id) => typeof id === "string") : [],
  };
}

function asRow(id: string, data: Record<string, unknown>): IntakeRow {
  return {
    id,
    order: Number(data.order) || 0,
    productLine: String(data.productLine ?? "Magic"),
    productName: String(data.productName ?? ""),
    condition: String(data.condition ?? "Near Mint"),
    number: String(data.number ?? ""),
    setName: String(data.setName ?? ""),
    rarity: String(data.rarity ?? ""),
    inStore: Number(data.inStore) || 0,
    online: Number(data.online) || 0,
    storePrice: data.storePrice == null || data.storePrice === "" ? null : Number(data.storePrice),
    priceLocked: data.priceLocked === true,
    location: String(data.location ?? ""),
    tcgplayerId: String(data.tcgplayerId ?? ""),
    priceNote: String(data.priceNote ?? ""),
  };
}

export type IntakeExtraRow = {
  productLine?: string;
  productName?: string;
  condition?: string;
  number?: string;
  setName?: string;
  rarity?: string;
  inStore?: number;
  online?: number;
  savedPrice?: number;
  location?: string;
  tcgplayerId?: string;
};

/** Cards the pipeline could not match, kept so a printing can be chosen before the batch goes live. */
export function unmatchedIntakeRows(extras: IntakeExtraRow[], startOrder: number): IntakeRow[] {
  const rows: IntakeRow[] = [];
  for (const extra of extras) {
    const productName = extra.productName?.trim() ?? "";
    if (!productName) continue;
    const order = startOrder + rows.length;
    rows.push({
      id: String(order).padStart(6, "0"),
      order,
      productLine: extra.productLine?.trim() || "Magic",
      productName,
      condition: extra.condition?.trim() || "Near Mint",
      number: extra.number?.trim() ?? "",
      setName: extra.setName?.trim() ?? "",
      rarity: extra.rarity?.trim() ?? "",
      inStore: Math.max(0, Math.trunc(Number(extra.inStore) || 0)),
      online: Math.max(0, Math.trunc(Number(extra.online) || 0)),
      storePrice: extra.savedPrice != null && Number(extra.savedPrice) > 0 ? Number(extra.savedPrice) : null,
      priceLocked: false,
      location: extra.location?.trim() ?? "",
      tcgplayerId: (extra.tcgplayerId ?? "").replace(/\D/g, ""),
      priceNote: "",
    });
  }
  return rows;
}

export function rowsFromIntakeCsv(csv: string): IntakeRow[] {
  return parseStoreListCsvV1(csv).map((row, index) => ({
    id: String(index).padStart(6, "0"),
    order: index,
    productLine: row.productLine,
    productName: row.productName,
    condition: row.condition || "Near Mint",
    number: row.number,
    setName: row.setName,
    rarity: row.rarity,
    inStore: row.inStore,
    online: row.online,
    storePrice: row.savedPrice > 0 ? row.savedPrice : null,
    priceLocked: false,
    location: row.location,
    tcgplayerId: row.tcgplayerId,
    priceNote: "",
  }));
}

export function intakeRowToCombined(row: IntakeRow): CombinedRowV1 {
  return {
    tcgplayerProductId: row.tcgplayerId,
    productLine: row.productLine,
    setName: row.setName,
    productName: row.productName,
    title: "",
    number: row.number,
    rarity: row.rarity,
    condition: row.condition,
    tcgMarketPrice: null,
    storePrice: row.storePrice,
    inStore: row.inStore,
    online: row.online,
    location: row.location,
    ingestedAt: "",
    lastSold: "",
    priceNote: row.priceNote,
    photoUrl: "",
    cardLinkKey: cardLinkKeyV1(row.tcgplayerId, row.condition),
    source: "tcgplayer",
    fileOrder: row.order,
  };
}

export async function listIntakeJobs(storeId: string): Promise<IntakeJob[]> {
  const snap = await jobs(storeId).orderBy("createdAt", "desc").limit(40).get();
  return snap.docs.map((doc) => asJob(doc.id, doc.data() as Record<string, unknown>));
}

export async function getIntakeJob(storeId: string, jobId: string): Promise<IntakeJob | null> {
  const doc = await jobs(storeId).doc(jobId).get();
  return doc.exists ? asJob(doc.id, (doc.data() ?? {}) as Record<string, unknown>) : null;
}

export async function listIntakeRows(storeId: string, jobId: string): Promise<IntakeRow[]> {
  const snap = await rowsOf(storeId, jobId).orderBy("order").get();
  return snap.docs.map((doc) => asRow(doc.id, doc.data() as Record<string, unknown>));
}

export async function createIntakeJob(
  storeId: string,
  input: { csv: string; fileNames: string[]; by: string; unmatched?: IntakeExtraRow[] },
): Promise<IntakeJob> {
  const fromFile = rowsFromIntakeCsv(input.csv);
  const parsed = [...fromFile, ...unmatchedIntakeRows(input.unmatched ?? [], fromFile.length)];
  if (!parsed.length) throw new Error("Those files did not contain any cards.");
  const createdAt = new Date().toISOString();
  const channels = intakeChannels(parsed);
  const unitCount = parsed.reduce((sum, row) => sum + intakePhysicalCopies(row), 0);
  const ref = jobs(storeId).doc();
  const db = requireFirestore();
  await ref.set({
    createdAt,
    by: input.by,
    status: "review",
    cardCount: parsed.length,
    unitCount,
    fileNames: input.fileNames.slice(0, 20),
    channels,
    inventoryIds: [],
  });
  let batch = db.batch();
  let pending = 0;
  for (const row of parsed) {
    batch.set(rowsOf(storeId, ref.id).doc(row.id), row);
    pending += 1;
    if (pending === 400) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }
  if (pending) await batch.commit();
  return {
    id: ref.id,
    createdAt,
    by: input.by,
    status: "review",
    cardCount: parsed.length,
    unitCount,
    fileNames: input.fileNames.slice(0, 20),
    channels,
    inventoryIds: [],
  };
}

/** Cards that cannot go live yet. */
export function intakePublishBlock(rows: IntakeRow[]): string | null {
  const unnamed = rows.filter((row) => !row.tcgplayerId.trim());
  if (unnamed.length) {
    const sample = unnamed
      .slice(0, 3)
      .map((row) => row.productName || "Unnamed card")
      .join(", ");
    const extra = unnamed.length > 3 ? ` and ${unnamed.length - 3} more` : "";
    return `${unnamed.length} ${unnamed.length === 1 ? "card still needs" : "cards still need"} a printing: ${sample}${extra}.`;
  }
  if (!rows.some((row) => intakePhysicalCopies(row) > 0)) return "This batch has no copies to add.";
  return null;
}

/** A publish that started more than ten minutes ago is no longer running. */
export function intakePublishIsStuck(job: IntakeJob, now = Date.now()): boolean {
  if (job.status !== "publishing") return false;
  const started = Date.parse(job.publishingStartedAt ?? "");
  return !Number.isFinite(started) || now - started > 10 * 60 * 1000;
}

export async function updateIntakeRow(
  storeId: string,
  jobId: string,
  rowId: string,
  patch: Partial<Pick<IntakeRow, "location" | "storePrice" | "priceLocked" | "inStore" | "online" | "productName" | "setName" | "number" | "tcgplayerId" | "rarity" | "condition">>,
): Promise<IntakeRow | null> {
  const ref = rowsOf(storeId, jobId).doc(rowId);
  const doc = await ref.get();
  if (!doc.exists) return null;
  const next: Record<string, unknown> = {};
  if (typeof patch.location === "string") next.location = patch.location.replace(/\s+/g, " ").trim();
  if (patch.storePrice === null || (typeof patch.storePrice === "number" && Number.isFinite(patch.storePrice))) {
    next.storePrice = patch.storePrice;
  }
  if (typeof patch.priceLocked === "boolean") next.priceLocked = patch.priceLocked;
  if (typeof patch.inStore === "number" && Number.isFinite(patch.inStore)) next.inStore = Math.max(0, Math.trunc(patch.inStore));
  if (typeof patch.online === "number" && Number.isFinite(patch.online)) next.online = Math.max(0, Math.trunc(patch.online));
  if (typeof patch.productName === "string" && patch.productName.trim()) next.productName = patch.productName.trim();
  if (typeof patch.setName === "string") next.setName = patch.setName.trim();
  if (typeof patch.number === "string") next.number = patch.number.trim();
  if (typeof patch.tcgplayerId === "string") next.tcgplayerId = patch.tcgplayerId.replace(/\D/g, "");
  if (typeof patch.rarity === "string") next.rarity = patch.rarity.trim();
  if (typeof patch.condition === "string" && patch.condition.trim()) next.condition = patch.condition.replace(/\s+/g, " ").trim();
  if (Object.keys(next).length) await ref.set(next, { merge: true });
  if ("inStore" in next || "online" in next) await refreshIntakeJobCounts(storeId, jobId);
  const saved = await ref.get();
  return asRow(saved.id, (saved.data() ?? {}) as Record<string, unknown>);
}

async function refreshIntakeJobCounts(storeId: string, jobId: string): Promise<void> {
  const rows = await listIntakeRows(storeId, jobId);
  await jobs(storeId).doc(jobId).set(
    {
      cardCount: rows.length,
      unitCount: rows.reduce((sum, row) => sum + intakePhysicalCopies(row), 0),
      channels: intakeChannels(rows),
    },
    { merge: true },
  );
}

export async function claimIntakePublish(storeId: string, jobId: string): Promise<"claimed" | "live" | "busy" | "missing"> {
  const ref = jobs(storeId).doc(jobId);
  return requireFirestore().runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) return "missing";
    const job = asJob(doc.id, (doc.data() ?? {}) as Record<string, unknown>);
    if (job.status === "live") return "live";
    if (job.status === "publishing" && !intakePublishIsStuck(job)) return "busy";
    tx.set(ref, { status: "publishing", publishingStartedAt: new Date().toISOString() }, { merge: true });
    return "claimed";
  });
}

export async function releaseIntakePublish(storeId: string, jobId: string): Promise<void> {
  await jobs(storeId).doc(jobId).set({ status: "review", publishingStartedAt: "" }, { merge: true });
}

export async function markIntakeJobLive(storeId: string, jobId: string, inventoryIds: string[]): Promise<void> {
  await jobs(storeId).doc(jobId).set(
    { status: "live", liveAt: new Date().toISOString(), inventoryIds },
    { merge: true },
  );
}
