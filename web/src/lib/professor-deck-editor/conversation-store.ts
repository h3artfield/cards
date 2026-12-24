import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { requireFirestore } from "../firebase/admin";
import { getStorageMode } from "../storage/data-store";
import { readConversationMemory, type ConversationMemory } from "./conversation-memory";

const retention = 30 * 86_400_000;
type RecordState = { revision: number; expiresAt: number; memory: ConversationMemory | null };
type Snapshot = { revision: number; scope: string; memory: ConversationMemory | null };
type Update = Snapshot;

function ownerKey(storeId: string, customerId: string, deckId?:string) {
  return createHash("sha256")
    .update(JSON.stringify(deckId?["professor-deck-memory",storeId,customerId,deckId]:["professor-memory", storeId, customerId]))
    .digest("hex");
}

// An account-switch guard, never a substitute for authentication. Changing the
// session signing key invalidates old browser scopes without orphaning storage.
export function conversationScope(storeId: string, customerId: string, deckId?:string): string {
  const secret =
    process.env.CUSTOMER_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SECRET?.trim() ||
    "local-professor-scope";
  return createHmac("sha256", secret)
    .update("professor-scope:v1:" + ownerKey(storeId, customerId, deckId))
    .digest("base64url");
}

function decide(current: RecordState | undefined, scope: string, update?: Update) {
  let row = current ?? { revision: 0, expiresAt: 0, memory: null };
  if (!Number.isSafeInteger(row.revision) || row.revision < 0 || !Number.isSafeInteger(row.expiresAt))
    throw new Error("Invalid conversation record");
  const now = Date.now();
  const expired = row.expiresAt !== 0 && row.expiresAt <= now;
  // Never reset a revision. A late save from a sleeping tab must not bring a
  // deleted or expired conversation back, including when deleting an empty one.
  if (expired) row = { revision: row.revision + 1, expiresAt: 0, memory: null };
  if (update && (expired || update.revision !== row.revision)) {
    return { snapshot: null, write: expired ? row : undefined };
  }
  if (update) {
    row = {
      revision: row.revision + 1,
      expiresAt: update.memory ? now + retention : 0,
      memory: update.memory,
    };
  }
  const memory = row.expiresAt ? readConversationMemory(row.memory) : null;
  if (row.expiresAt && !memory) throw new Error("Invalid stored conversation");
  const snapshot = { scope, revision: row.revision, memory: memory ?? null };
  return { snapshot, write: expired || update ? { ...row, memory: snapshot.memory } : undefined };
}

const hasCode = (e: unknown, code: string) => (e as NodeJS.ErrnoException)?.code === code;

// The local app may have multiple Next workers. An exclusive per-account file
// serializes read/compare/replace, and an atomic rename keeps partial writes private.
async function localAccess(key: string, scope: string, update?: Update) {
  const directory = resolve(process.env.PROFESSOR_MEMORY_DIR?.trim() || ".data/professor-memory");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, key + ".json");
  const lock = file + ".lock";
  const until = Date.now() + 3_000;
  for (;;) {
    try {
      const handle = await open(lock, "wx", 0o600);
      await handle.close();
      break;
    } catch (error) {
      if (!hasCode(error, "EEXIST") || Date.now() >= until) throw error;
      try {
        // Recover after a crashed dev worker. A normal critical section reads
        // and replaces a single small file and makes no network calls.
        if (Date.now() - (await stat(lock)).mtimeMs > 120_000) await unlink(lock);
      } catch (e) {
        if (!hasCode(e, "ENOENT")) throw e;
      }
      await delay(12);
    }
  }
  try {
    let current: RecordState | undefined;
    try {
      current = JSON.parse(await readFile(file, "utf8"));
    } catch (error) {
      if (!hasCode(error, "ENOENT")) throw error;
    }
    const { snapshot, write } = decide(current, scope, update);
    if (write) {
      const temp = file + "." + randomUUID();
      try {
        await writeFile(temp, JSON.stringify(write), { flag: "wx", mode: 0o600 });
        await rename(temp, file);
      } catch (error) {
        await unlink(temp).catch(() => undefined);
        throw error;
      }
    }
    return snapshot;
  } finally {
    await unlink(lock);
  }
}

/** Returns null on a stale account or revision. Never expose the current account on a conflict. */
export async function accessConversation(
  storeId: string,
  customerId: string,
  update?: Update,
  deckId?: string,
): Promise<Snapshot | null> {
  const scope = conversationScope(storeId, customerId, deckId);
  if (update && update.scope !== scope) return null;
  const key = ownerKey(storeId, customerId, deckId);
  if (getStorageMode() === "memory") return localAccess(key, scope, update);
  const db = requireFirestore();
  // Keep the revision outside the expiring payload. Firestore TTL can purge
  // professorConversationContents.expiresAt without reviving stale tabs.
  const head = db.collection("professorConversationVersions").doc(key);
  const body = db.collection("professorConversationContents").doc(key);
  return db.runTransaction(async (tx) => {
    const metadata = (await tx.get(head)).data();
    let current: RecordState | undefined;
    if (metadata) {
      const { revision, expiresAt } = metadata;
      let memory = null;
      if (expiresAt > Date.now() && !update) {
        const payload = (await tx.get(body)).data();
        memory = JSON.parse(payload?.encoded ?? "null");
      }
      current = { revision, expiresAt, memory };
    }
    const { snapshot, write } = decide(current, scope, update);
    if (write) {
      tx.set(head, { revision: write.revision, expiresAt: write.expiresAt });
      if (write.memory) {
        tx.set(body, { encoded: JSON.stringify(write.memory), expiresAt: new Date(write.expiresAt) });
      } else {
        tx.delete(body);
      }
    }
    return snapshot;
  });
}
