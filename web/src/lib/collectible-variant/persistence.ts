/**
 * Durable variant registry.
 *
 * Permanent ids are random UUIDs allocated inside a Firestore transaction.
 * The fingerprint is SHA-256 (256-bit), hex-encoded, of a versioned canonical
 * string. It is the match key, not the primary key. The alias document id is
 * that hex digest, so two servers cannot create two variants for one
 * fingerprint: the transaction reads the alias first and retries on conflict.
 *
 * An alias that already points at a different variant is rejected.
 * Unresolved scans are not passed here. Only a fully enumerated variant is.
 *
 * This module is server-only. It never reads or writes inventory, orders,
 * cards, quantities, or Shopify.
 */
import { randomUUID } from "node:crypto";
import { getAdminFirestore } from "../firebase/admin";
import type { CanonicalVariant, ManualValuation } from "./types";
import { sha256Hex } from "./resolve";

/** The only Firestore collections this module may touch. Live store data is not in this list. */
export const VARIANT_REGISTRY_COLLECTIONS = [
  "collectibleVariantRegistry",
  "collectibleVariantAliases",
  "collectibleVariantAssignments",
] as const;

const REGISTRY_COLLECTION_SET = new Set<string>(VARIANT_REGISTRY_COLLECTIONS);

export function variantRegistryWritesEnabled(): boolean {
  return process.env.COLLECTIBLE_VARIANT_REGISTRY_WRITES === "true";
}

/** Rejects every collection except the three registry collections, including a renamed constant. */
export function assertRegistryCollection(name: string): string {
  if (!REGISTRY_COLLECTION_SET.has(name)) {
    throw new Error(`Variant registry refused to use ${name}`);
  }
  return name;
}

type RegistryDb = NonNullable<ReturnType<typeof getAdminFirestore>>;

function registryCollection(firestore: RegistryDb, name: (typeof VARIANT_REGISTRY_COLLECTIONS)[number]) {
  return firestore.collection(assertRegistryCollection(name));
}

export function aliasDocId(fingerprint: string): string {
  return sha256Hex(fingerprint);
}

type StoredVariant = CanonicalVariant & { createdAt: string; updatedAt: string };

function readDb() {
  const firestore = getAdminFirestore();
  if (!firestore) throw new Error("Firestore is not configured");
  return firestore;
}

function db() {
  const firestore = readDb();
  if (!variantRegistryWritesEnabled()) throw new Error("Variant registry writes are disabled");
  return firestore;
}

export async function claimPersistentVariant(variant: CanonicalVariant): Promise<StoredVariant> {
  const firestore = db();
  const aliasRef = registryCollection(firestore, "collectibleVariantAliases").doc(aliasDocId(variant.fingerprint));
  const extraAliases = variant.aliases.map((alias) =>
    registryCollection(firestore, "collectibleVariantAliases").doc(aliasDocId(alias)),
  );
  return firestore.runTransaction(async (tx) => {
    const aliasSnap = await tx.get(aliasRef);
    const extraSnaps = await Promise.all(extraAliases.map((ref) => tx.get(ref)));
    if (aliasSnap.exists) {
      const variantId = String(aliasSnap.data()?.variantId ?? "");
      const existingRef = registryCollection(firestore, "collectibleVariantRegistry").doc(variantId);
      const existing = await tx.get(existingRef);
      if (!existing.exists) throw new Error("Alias points at a missing variant");
      return existing.data() as StoredVariant;
    }
    for (const snap of extraSnaps) {
      if (snap.exists) throw new Error("Historical alias already belongs to another variant");
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    const stored: StoredVariant = { ...variant, id, createdAt: now, updatedAt: now, revision: variant.revision || 1 };
    tx.set(registryCollection(firestore, "collectibleVariantRegistry").doc(id), stored);
    tx.set(aliasRef, { variantId: id, fingerprint: variant.fingerprint, createdAt: now });
    return stored;
  });
}

export async function correctPersistentVariant(
  variantId: string,
  next: CanonicalVariant,
  audit: { operator: string; reason: string },
): Promise<StoredVariant> {
  const firestore = db();
  const variantRef = registryCollection(firestore, "collectibleVariantRegistry").doc(variantId);
  const nextAlias = registryCollection(firestore, "collectibleVariantAliases").doc(aliasDocId(next.fingerprint));
  return firestore.runTransaction(async (tx) => {
    const currentSnap = await tx.get(variantRef);
    const nextSnap = await tx.get(nextAlias);
    if (!currentSnap.exists) throw new Error("Unknown variant");
    if (nextSnap.exists && String(nextSnap.data()?.variantId ?? "") !== variantId) {
      throw new Error("Fingerprint already belongs to a different variant");
    }
    const current = currentSnap.data() as StoredVariant;
    const now = new Date().toISOString();
    const aliases = current.aliases.includes(current.fingerprint) ? current.aliases : [...current.aliases, current.fingerprint];
    const stored: StoredVariant = {
      ...current,
      ...next,
      id: variantId,
      aliases,
      revision: current.revision + 1,
      createdAt: current.createdAt,
      updatedAt: now,
      history: [
        ...current.history,
        { revision: current.revision + 1, at: now, operator: audit.operator, reason: audit.reason, change: "correct" },
      ],
    };
    tx.set(variantRef, stored);
    tx.set(nextAlias, { variantId, fingerprint: next.fingerprint, createdAt: now });
    const oldAlias = registryCollection(firestore, "collectibleVariantAliases").doc(aliasDocId(current.fingerprint));
    tx.set(oldAlias, { variantId, fingerprint: current.fingerprint, createdAt: current.createdAt });
    return stored;
  });
}

export async function valuatePersistentVariant(variantId: string, manual: ManualValuation): Promise<StoredVariant> {
  const firestore = db();
  const variantRef = registryCollection(firestore, "collectibleVariantRegistry").doc(variantId);
  return firestore.runTransaction(async (tx) => {
    const snap = await tx.get(variantRef);
    if (!snap.exists) throw new Error("Unknown variant");
    const current = snap.data() as StoredVariant;
    const stored: StoredVariant = {
      ...current,
      revision: current.revision + 1,
      updatedAt: manual.at,
      market: current.market,
      automaticOfferEligible: current.automaticOfferEligible,
      history: [
        ...current.history,
        { revision: current.revision + 1, at: manual.at, operator: manual.operator, reason: manual.reason, change: "manual_valuation" },
      ],
    };
    tx.set(variantRef, stored);
    return stored;
  });
}

export async function saveVariantAssignment(input: {
  cardId: string;
  orderId: string;
  variantId: string;
  fingerprint: string;
  operator: string;
  manual?: ManualValuation;
}): Promise<void> {
  const firestore = db();
  await registryCollection(firestore, "collectibleVariantAssignments").doc(input.cardId).set({
    ...input,
    updatedAt: new Date().toISOString(),
  });
}

export async function readVariantAssignments(cardIds: string[]): Promise<Record<string, { variantId: string; fingerprint: string; manual?: ManualValuation }>> {
  if (!cardIds.length) return {};
  const firestore = getAdminFirestore();
  if (!firestore) return {};
  const out: Record<string, { variantId: string; fingerprint: string; manual?: ManualValuation }> = {};
  for (const cardId of cardIds.slice(0, 100)) {
    const snap = await registryCollection(firestore, "collectibleVariantAssignments").doc(cardId).get();
    if (!snap.exists) continue;
    const data = snap.data() ?? {};
    out[cardId] = {
      variantId: String(data.variantId ?? ""),
      fingerprint: String(data.fingerprint ?? ""),
      manual: data.manual as ManualValuation | undefined,
    };
  }
  return out;
}

export async function readPersistentVariantByFingerprint(fingerprint: string): Promise<StoredVariant | null> {
  const firestore = getAdminFirestore();
  if (!firestore) return null;
  const alias = await registryCollection(firestore, "collectibleVariantAliases").doc(aliasDocId(fingerprint)).get();
  if (!alias.exists) return null;
  const variantId = String(alias.data()?.variantId ?? "");
  if (!variantId) return null;
  const snap = await registryCollection(firestore, "collectibleVariantRegistry").doc(variantId).get();
  return snap.exists ? (snap.data() as StoredVariant) : null;
}

export async function reassignPersistentVariant(input: {
  fromId: string;
  toId: string;
  cardId: string;
  operator: string;
  reason: string;
  at: string;
}): Promise<{ fromId: string; toId: string; cardId: string }> {
  const firestore = db();
  const fromRef = registryCollection(firestore, "collectibleVariantRegistry").doc(input.fromId);
  const toRef = registryCollection(firestore, "collectibleVariantRegistry").doc(input.toId);
  const assignmentRef = registryCollection(firestore, "collectibleVariantAssignments").doc(input.cardId);
  await firestore.runTransaction(async (tx) => {
    const fromSnap = await tx.get(fromRef);
    const toSnap = await tx.get(toRef);
    const assignmentSnap = await tx.get(assignmentRef);
    if (!fromSnap.exists || !toSnap.exists) throw new Error("Both variants must already exist");
    if (!assignmentSnap.exists) throw new Error("Assignment is missing");
    const from = fromSnap.data() as StoredVariant;
    const to = toSnap.data() as StoredVariant;
    tx.set(fromRef, {
      ...from,
      revision: from.revision + 1,
      updatedAt: input.at,
      history: [...from.history, { revision: from.revision + 1, at: input.at, operator: input.operator, reason: input.reason, change: `reassign:${input.toId}` }],
    });
    tx.set(toRef, {
      ...to,
      revision: to.revision + 1,
      updatedAt: input.at,
      history: [...to.history, { revision: to.revision + 1, at: input.at, operator: input.operator, reason: input.reason, change: `reassign_from:${input.fromId}` }],
    });
    tx.set(assignmentRef, {
      ...assignmentSnap.data(),
      variantId: input.toId,
      previousVariantId: input.fromId,
      operator: input.operator,
      reason: input.reason,
      reassignedAt: input.at,
    });
  });
  return { fromId: input.fromId, toId: input.toId, cardId: input.cardId };
}

export async function deletePersistentTestVariant(fingerprint: string): Promise<void> {
  if (!fingerprint.includes("phase4-probe")) {
    throw new Error("Refusing to delete a variant that is not the concurrency probe");
  }
  const firestore = db();
  const aliasRef = registryCollection(firestore, "collectibleVariantAliases").doc(aliasDocId(fingerprint));
  const alias = await aliasRef.get();
  if (!alias.exists) return;
  const variantId = String(alias.data()?.variantId ?? "");
  if (variantId) await registryCollection(firestore, "collectibleVariantRegistry").doc(variantId).delete();
  await aliasRef.delete();
}
