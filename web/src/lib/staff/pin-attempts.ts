import { getAdminFirestore } from "../firebase/admin";

/**
 * Wrong-PIN counts and lock-outs, per staff member, shared by sign-in and by
 * approvals. Kept in the database so every server instance sees the same count.
 *
 * Five wrong PINs within five minutes locks that person for fifteen. Each try
 * is counted before the PIN is checked, so tries sent at the same moment
 * cannot get past five. A right PIN clears the count, and so does the owner
 * setting a new PIN.
 */
export const PIN_ATTEMPTS_COLLECTION = "staffPinAttempts";
export const PIN_MAX_WRONG = 5;
export const PIN_WINDOW_MS = 5 * 60_000;
export const PIN_LOCK_MS = 15 * 60_000;

type AttemptDoc = {
  storeId: string;
  staffId: string;
  /** When each counted try was made, in ms; only those inside the window. */
  tries: number[];
  lockedUntil: number;
  /** For the database's own clean-up; nothing reads it. */
  expiresAt: Date;
};

export type PinAttemptStore = {
  /** Counts a try before the PIN is checked. `false` when the person is locked out. */
  reserve: (storeId: string, staffId: string, now: number) => Promise<{ allowed: boolean; lockedUntil: number }>;
  /** The PIN was wrong: the try stays counted, and the fifth locks. */
  wrong: (storeId: string, staffId: string, now: number) => Promise<void>;
  /** The PIN was right, or the owner set a new one. */
  clear: (storeId: string, staffId: string) => Promise<void>;
};

const STAFF_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

export function validStaffId(staffId: string): boolean {
  return STAFF_ID_PATTERN.test(staffId);
}

const docId = (storeId: string, staffId: string) => `${storeId}__${staffId}`;

function blank(storeId: string, staffId: string, now: number): AttemptDoc {
  return { storeId, staffId, tries: [], lockedUntil: 0, expiresAt: new Date(now + PIN_LOCK_MS + PIN_WINDOW_MS) };
}

function read(raw: unknown, storeId: string, staffId: string, now: number): AttemptDoc {
  const doc = raw as Partial<AttemptDoc> | undefined;
  if (!doc || doc.storeId !== storeId || doc.staffId !== staffId) return blank(storeId, staffId, now);
  return {
    storeId,
    staffId,
    tries: Array.isArray(doc.tries) ? doc.tries.filter((t) => typeof t === "number" && now - t < PIN_WINDOW_MS) : [],
    lockedUntil: typeof doc.lockedUntil === "number" ? doc.lockedUntil : 0,
    expiresAt: new Date(now + PIN_LOCK_MS + PIN_WINDOW_MS),
  };
}

/** The decisions, apart from where the record is kept. */
export function reserveTry(doc: AttemptDoc, now: number): { next: AttemptDoc | null; allowed: boolean } {
  if (doc.lockedUntil > now) return { next: null, allowed: false };
  if (doc.tries.length >= PIN_MAX_WRONG) {
    return { next: { ...doc, tries: [], lockedUntil: now + PIN_LOCK_MS }, allowed: false };
  }
  return { next: { ...doc, tries: [...doc.tries, now] }, allowed: true };
}

export function markWrong(doc: AttemptDoc, now: number): AttemptDoc {
  return doc.tries.length >= PIN_MAX_WRONG ? { ...doc, tries: [], lockedUntil: now + PIN_LOCK_MS } : doc;
}

const memoryHolder = globalThis as typeof globalThis & { __staffPinAttempts?: Map<string, AttemptDoc> };

export function createMemoryPinAttemptStore(map: Map<string, AttemptDoc> = new Map()): PinAttemptStore {
  return {
    async reserve(storeId, staffId, now) {
      const doc = read(map.get(docId(storeId, staffId)), storeId, staffId, now);
      const { next, allowed } = reserveTry(doc, now);
      if (next) map.set(docId(storeId, staffId), next);
      return { allowed, lockedUntil: (next ?? doc).lockedUntil };
    },
    async wrong(storeId, staffId, now) {
      const doc = read(map.get(docId(storeId, staffId)), storeId, staffId, now);
      map.set(docId(storeId, staffId), markWrong(doc, now));
    },
    async clear(storeId, staffId) {
      map.delete(docId(storeId, staffId));
    },
  };
}

export function createPinAttemptStore(): PinAttemptStore {
  const db = getAdminFirestore();
  if (!db) return createMemoryPinAttemptStore((memoryHolder.__staffPinAttempts ??= new Map()));
  const ref = (storeId: string, staffId: string) => db.collection(PIN_ATTEMPTS_COLLECTION).doc(docId(storeId, staffId));
  return {
    reserve: (storeId, staffId, now) =>
      db.runTransaction(async (tx) => {
        const doc = read((await tx.get(ref(storeId, staffId))).data(), storeId, staffId, now);
        const { next, allowed } = reserveTry(doc, now);
        if (next) tx.set(ref(storeId, staffId), next);
        return { allowed, lockedUntil: (next ?? doc).lockedUntil };
      }),
    wrong: (storeId, staffId, now) =>
      db.runTransaction(async (tx) => {
        const doc = read((await tx.get(ref(storeId, staffId))).data(), storeId, staffId, now);
        tx.set(ref(storeId, staffId), markWrong(doc, now));
      }),
    clear: async (storeId, staffId) => {
      await ref(storeId, staffId).delete();
    },
  };
}

export type PinCheck = { ok: true } | { ok: false; code: "WRONG_PIN" | "LOCKED" };

/**
 * Counts the try, then checks the PIN. `check` is only called when the person
 * is not locked out.
 */
export async function checkPinWithLockout(
  store: PinAttemptStore,
  input: { storeId: string; staffId: string; now?: number },
  check: () => Promise<boolean>,
): Promise<PinCheck> {
  const now = input.now ?? Date.now();
  const { allowed } = await store.reserve(input.storeId, input.staffId, now);
  if (!allowed) return { ok: false, code: "LOCKED" };
  if (await check()) {
    await store.clear(input.storeId, input.staffId);
    return { ok: true };
  }
  await store.wrong(input.storeId, input.staffId, now);
  return { ok: false, code: "WRONG_PIN" };
}
