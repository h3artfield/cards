import { getAdminFirestore } from "../firebase/admin";

/**
 * Counts that have to hold across servers: each person's turns per shop day,
 * and what the store has spent on model calls this shop month.
 *
 * Firestore when it is configured, one in-process map otherwise (the same
 * arrangement as `staff-members.ts`).
 */

export const USAGE_COLLECTION = "shopAgentUsage";
export const SPEND_COLLECTION = "shopAgentSpend";
const DAILY_DOC_DAYS = 7;

export type DailyUsageDoc = {
  storeId: string;
  staffId: string;
  /** The shop's calendar day, YYYY-MM-DD. */
  day: string;
  turns: number;
  expiresAt: Date;
};

export type MonthlySpendDoc = {
  storeId: string;
  /** The shop's calendar month, YYYY-MM. */
  month: string;
  /** Millionths of a dollar. */
  spentMicro: number;
  calls: number;
  updatedAt: string;
};

export type UsageStore = {
  /**
   * Counts one turn for this person today, unless they are at the limit.
   * Read, check and write happen together, so two tabs racing at the limit
   * cannot both get through. False means refused, and nothing was counted.
   */
  takeDailyTurn(input: { storeId: string; staffId: string; day: string; limit: number }): Promise<boolean>;
  monthSpentMicro(storeId: string, month: string): Promise<number>;
  addSpend(input: { storeId: string; month: string; micro: number; calls: number }): Promise<void>;
};

const holder = globalThis as typeof globalThis & {
  __shopAgentUsageMemory?: { daily: Map<string, DailyUsageDoc>; spend: Map<string, MonthlySpendDoc> };
};
const memory = (holder.__shopAgentUsageMemory ??= { daily: new Map(), spend: new Map() });

const dailyId = (storeId: string, staffId: string, day: string) => `${storeId}__${staffId}__${day}`;
const spendId = (storeId: string, month: string) => `${storeId}__${month}`;

/** For tests: forget everything held in memory. */
export function clearUsageMemory(): void {
  memory.daily.clear();
  memory.spend.clear();
}

export function createUsageStore(now: () => Date = () => new Date()): UsageStore {
  return {
    async takeDailyTurn({ storeId, staffId, day, limit }) {
      const id = dailyId(storeId, staffId, day);
      const fresh = (turns: number): DailyUsageDoc => ({
        storeId,
        staffId,
        day,
        turns,
        expiresAt: new Date(now().getTime() + DAILY_DOC_DAYS * 24 * 60 * 60 * 1000),
      });
      const db = getAdminFirestore();
      if (!db) {
        const used = memory.daily.get(id)?.turns ?? 0;
        if (used >= limit) return false;
        memory.daily.set(id, fresh(used + 1));
        return true;
      }
      const ref = db.collection(USAGE_COLLECTION).doc(id);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const doc = snap.data() as DailyUsageDoc | undefined;
        // A document for another store under this id would be a bug; never count against it.
        const used = doc && doc.storeId === storeId ? (doc.turns ?? 0) : 0;
        if (used >= limit) return false;
        tx.set(ref, fresh(used + 1));
        return true;
      });
    },

    async monthSpentMicro(storeId, month) {
      const id = spendId(storeId, month);
      const db = getAdminFirestore();
      const doc = db
        ? ((await db.collection(SPEND_COLLECTION).doc(id).get()).data() as MonthlySpendDoc | undefined)
        : memory.spend.get(id);
      return doc && doc.storeId === storeId ? (doc.spentMicro ?? 0) : 0;
    },

    async addSpend({ storeId, month, micro, calls }) {
      if (!(micro > 0) && !(calls > 0)) return;
      const id = spendId(storeId, month);
      const next = (prior: MonthlySpendDoc | undefined): MonthlySpendDoc => ({
        storeId,
        month,
        spentMicro: (prior && prior.storeId === storeId ? prior.spentMicro : 0) + Math.max(0, Math.ceil(micro)),
        calls: (prior && prior.storeId === storeId ? prior.calls : 0) + Math.max(0, calls),
        updatedAt: now().toISOString(),
      });
      const db = getAdminFirestore();
      if (!db) {
        memory.spend.set(id, next(memory.spend.get(id)));
        return;
      }
      const ref = db.collection(SPEND_COLLECTION).doc(id);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        tx.set(ref, next(snap.data() as MonthlySpendDoc | undefined));
      });
    },
  };
}
