import { createHash, randomUUID } from "node:crypto";
import { getAdminFirestore } from "../firebase/admin";
import type { EventDraft, FlyerRequest } from "./calendar-event";

/**
 * Proposals: things the assistant has drafted and a person must approve.
 *
 * The model can only cause one to be created. Approving, editing, declining
 * and sending happen through a separate route the model cannot call.
 *
 * Firestore when it is configured, one in-process map otherwise (the same
 * arrangement as `staff-members.ts` and `usage-store.ts`).
 */

export const PROPOSALS_COLLECTION = "shopAgentProposals";
export const POST_DAYS_COLLECTION = "shopAgentPostDays";
export const PUBLIC_PROPOSAL_HOURS = 24;

export type ProposalKind = "discord_post" | "store_note" | "calendar_event" | "event_flyers";

/** Kinds that leave the store when approved. They need the owner's PIN and take a place in a day's count. */
export const isPublicKind = (kind: ProposalKind): boolean => kind === "discord_post" || kind === "calendar_event" || kind === "event_flyers";
export type ProposalStatus = "pending" | "executing" | "executed" | "failed" | "unknown" | "declined" | "expired";

export type Proposal = {
  id: string;
  storeId: string;
  /** Who was talking to the assistant when it was drafted. */
  staffId: string;
  kind: ProposalKind;
  /** "public" leaves the store (a post) and needs the owner's PIN. "internal" changes only what the assistant is told. */
  risk: "public" | "internal";
  /** For a suggested note: what it is about. The owner may change it before saving. */
  topic?: string;
  /** What would be posted or saved. A person may edit it while it is pending. For a calendar event: its one-line summary. */
  text: string;
  /** For a calendar event: the fields as drafted, then as the owner approved them. */
  event?: EventDraft;
  /** For event flyers: which events, and portrait, landscape or both. */
  flyers?: FlyerRequest;
  /** What the assistant first drafted, kept for the record. */
  draftText: string;
  status: ProposalStatus;
  createdAt: string;
  expiresAt: string;
  decidedBy?: string;
  decidedAt?: string;
  executedAt?: string;
  /** "ok" or a short code. Never text from the outside service. */
  result?: string;
};

export type BeginResult =
  | { ok: true; proposal: Proposal }
  | { ok: false; reason: "not_found" | "not_pending" | "expired" | "daily_limit" };

export type ProposalStore = {
  /**
   * Creates the proposal for a turn. The id comes from the turn, so a turn
   * that is retried gets the proposal it already made, not a second one.
   */
  create(input: { storeId: string; staffId: string; kind: ProposalKind; text: string; turnKey: string; topic?: string; event?: EventDraft; flyers?: FlyerRequest }): Promise<Proposal>;
  get(storeId: string, id: string): Promise<Proposal | null>;
  /** Saves edited text while the proposal is still pending. Null when it no longer is. */
  saveText(storeId: string, id: string, text: string): Promise<Proposal | null>;
  decline(storeId: string, id: string, staffId: string): Promise<Proposal | null>;
  /**
   * pending → executing, the final text stored, and one of the day's public
   * posts taken, all together. Two approvals at once cannot both get through,
   * and neither can a fourth post in a day.
   */
  begin(input: { storeId: string; id: string; staffId: string; text: string; day: string; dailyLimit: number; /** False for what is not a public post: the day's count is neither checked nor taken. */ counts?: boolean; topic?: string; /** The event as approved, for a calendar event. */ event?: EventDraft }): Promise<BeginResult>;
  /** Records how the send ended. A send Discord refused gives its place in the day's count back. */
  finish(input: { storeId: string; id: string; status: "executed" | "failed" | "unknown"; result: string; day: string }): Promise<Proposal | null>;
  postsToday(storeId: string, day: string): Promise<number>;
};

/** `expiresAt` is for Firestore's TTL: a day's count is of no use a week later. Proposals themselves are kept. */
type PostDayDoc = { storeId: string; day: string; count: number; expiresAt?: Date };
export const POST_DAY_KEEP_DAYS = 7;

/** A week after the day itself (noon UTC of that day, so the shop's time zone cannot make it early). */
export function dayExpiry(day: string): Date {
  const start = Date.parse(`${day}T12:00:00Z`);
  return new Date((Number.isFinite(start) ? start : Date.now()) + POST_DAY_KEEP_DAYS * 24 * 60 * 60 * 1000);
}

const holder = globalThis as typeof globalThis & {
  __shopAgentProposalMemory?: { proposals: Map<string, Proposal>; days: Map<string, PostDayDoc> };
};
const memory = (holder.__shopAgentProposalMemory ??= { proposals: new Map(), days: new Map() });

/** For tests: forget everything held in memory. */
export function clearProposalMemory(): void {
  memory.proposals.clear();
  memory.days.clear();
}

/** A proposal's id: the store, then a hash of who asked and which turn. Safe as a document id and in a URL. */
export function proposalIdFor(storeId: string, staffId: string, turnKey: string): string {
  return createHash("sha256").update(`${storeId}\u0000${staffId}\u0000${turnKey}`).digest("hex").slice(0, 32);
}

export function isProposalId(id: unknown): id is string {
  return typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
}

const dayId = (storeId: string, day: string) => `${storeId}__${day}`;

function withExpiry(proposal: Proposal, now: Date): Proposal {
  return proposal.status === "pending" && Date.parse(proposal.expiresAt) <= now.getTime() ? { ...proposal, status: "expired" } : proposal;
}

/** Firestore refuses `undefined`; optional fields are left off instead. */
function clean<T extends object>(doc: T): T {
  return Object.fromEntries(Object.entries(doc).filter(([, value]) => value !== undefined)) as T;
}

export function createProposalStore(now: () => Date = () => new Date()): ProposalStore {
  const fresh = (input: { storeId: string; staffId: string; kind: ProposalKind; text: string; turnKey: string; topic?: string; event?: EventDraft; flyers?: FlyerRequest }): Proposal => {
    const created = now();
    return {
      id: proposalIdFor(input.storeId, input.staffId, input.turnKey || randomUUID()),
      storeId: input.storeId,
      staffId: input.staffId,
      kind: input.kind,
      risk: isPublicKind(input.kind) ? "public" : "internal",
      topic: input.topic,
      event: input.event,
      flyers: input.flyers,
      text: input.text,
      draftText: input.text,
      status: "pending",
      createdAt: created.toISOString(),
      expiresAt: new Date(created.getTime() + PUBLIC_PROPOSAL_HOURS * 60 * 60 * 1000).toISOString(),
    };
  };
  const own = (proposal: Proposal | undefined, storeId: string): Proposal | null =>
    proposal && proposal.storeId === storeId ? withExpiry(proposal, now()) : null;

  return {
    async create(input) {
      const proposal = fresh(input);
      const db = getAdminFirestore();
      if (!db) {
        const existing = memory.proposals.get(proposal.id);
        if (existing) return withExpiry(existing, now());
        memory.proposals.set(proposal.id, proposal);
        return proposal;
      }
      const ref = db.collection(PROPOSALS_COLLECTION).doc(proposal.id);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists) return withExpiry(snap.data() as Proposal, now());
        tx.set(ref, clean(proposal));
        return proposal;
      });
    },

    async get(storeId, id) {
      if (!isProposalId(id)) return null;
      const db = getAdminFirestore();
      if (!db) return own(memory.proposals.get(id), storeId);
      const snap = await db.collection(PROPOSALS_COLLECTION).doc(id).get();
      return own(snap.data() as Proposal | undefined, storeId);
    },

    async saveText(storeId, id, text) {
      if (!isProposalId(id)) return null;
      const db = getAdminFirestore();
      if (!db) {
        const current = own(memory.proposals.get(id), storeId);
        if (!current || current.status !== "pending") return null;
        const next = { ...current, text };
        memory.proposals.set(id, next);
        return next;
      }
      const ref = db.collection(PROPOSALS_COLLECTION).doc(id);
      return db.runTransaction(async (tx) => {
        const current = own((await tx.get(ref)).data() as Proposal | undefined, storeId);
        if (!current || current.status !== "pending") return null;
        tx.update(ref, { text });
        return { ...current, text };
      });
    },

    async decline(storeId, id, staffId) {
      if (!isProposalId(id)) return null;
      const change = { status: "declined" as const, decidedBy: staffId, decidedAt: now().toISOString() };
      const db = getAdminFirestore();
      if (!db) {
        const current = own(memory.proposals.get(id), storeId);
        if (!current || current.status !== "pending") return null;
        const next = { ...current, ...change };
        memory.proposals.set(id, next);
        return next;
      }
      const ref = db.collection(PROPOSALS_COLLECTION).doc(id);
      return db.runTransaction(async (tx) => {
        const current = own((await tx.get(ref)).data() as Proposal | undefined, storeId);
        if (!current || current.status !== "pending") return null;
        tx.update(ref, change);
        return { ...current, ...change };
      });
    },

    async begin({ storeId, id, staffId, text, day, dailyLimit, counts = true, topic, event }) {
      if (!isProposalId(id)) return { ok: false, reason: "not_found" };
      const decide = (current: Proposal | null, count: number): BeginResult => {
        if (!current) return { ok: false, reason: "not_found" };
        if (current.status === "expired") return { ok: false, reason: "expired" };
        if (current.status !== "pending") return { ok: false, reason: "not_pending" };
        if (counts && count >= dailyLimit) return { ok: false, reason: "daily_limit" };
        return { ok: true, proposal: { ...current, text, topic: topic ?? current.topic, event: event ?? current.event, status: "executing", decidedBy: staffId, decidedAt: now().toISOString() } };
      };
      const db = getAdminFirestore();
      if (!db) {
        const count = memory.days.get(dayId(storeId, day))?.count ?? 0;
        const result = decide(own(memory.proposals.get(id), storeId), count);
        if (result.ok) {
          memory.proposals.set(id, result.proposal);
          if (counts) memory.days.set(dayId(storeId, day), { storeId, day, count: count + 1, expiresAt: dayExpiry(day) });
        }
        return result;
      }
      const ref = db.collection(PROPOSALS_COLLECTION).doc(id);
      const dayRef = db.collection(POST_DAYS_COLLECTION).doc(dayId(storeId, day));
      return db.runTransaction(async (tx) => {
        const [snap, daySnap] = await Promise.all([tx.get(ref), tx.get(dayRef)]);
        const count = (daySnap.data() as PostDayDoc | undefined)?.count ?? 0;
        const result = decide(own(snap.data() as Proposal | undefined, storeId), count);
        if (result.ok) {
          tx.set(ref, clean(result.proposal));
          if (counts) tx.set(dayRef, { storeId, day, count: count + 1, expiresAt: dayExpiry(day) });
        }
        return result;
      });
    },

    async finish({ storeId, id, status, result, day }) {
      if (!isProposalId(id)) return null;
      const change = { status, result: result.slice(0, 40), executedAt: now().toISOString() };
      const db = getAdminFirestore();
      if (!db) {
        const current = memory.proposals.get(id);
        if (!current || current.storeId !== storeId || current.status !== "executing") return null;
        const next = { ...current, ...change };
        memory.proposals.set(id, next);
        // Only what is public took a place in the day's count, so only that gives it back.
        if (status === "failed" && isPublicKind(current.kind)) {
          const dayDoc = memory.days.get(dayId(storeId, day));
          if (dayDoc) memory.days.set(dayId(storeId, day), { ...dayDoc, count: Math.max(0, dayDoc.count - 1) });
        }
        return next;
      }
      const ref = db.collection(PROPOSALS_COLLECTION).doc(id);
      const dayRef = db.collection(POST_DAYS_COLLECTION).doc(dayId(storeId, day));
      return db.runTransaction(async (tx) => {
        const [snap, daySnap] = await Promise.all([tx.get(ref), tx.get(dayRef)]);
        const current = snap.data() as Proposal | undefined;
        if (!current || current.storeId !== storeId || current.status !== "executing") return null;
        tx.update(ref, change);
        // Only what is public took a place in the day's count, so only that gives it back.
        if (status === "failed" && isPublicKind(current.kind)) {
          const count = (daySnap.data() as PostDayDoc | undefined)?.count ?? 0;
          tx.set(dayRef, { storeId, day, count: Math.max(0, count - 1), expiresAt: dayExpiry(day) });
        }
        return { ...current, ...change };
      });
    },

    async postsToday(storeId, day) {
      const db = getAdminFirestore();
      if (!db) return memory.days.get(dayId(storeId, day))?.count ?? 0;
      const snap = await db.collection(POST_DAYS_COLLECTION).doc(dayId(storeId, day)).get();
      return (snap.data() as PostDayDoc | undefined)?.count ?? 0;
    },
  };
}
