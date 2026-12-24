/**
 * Persistence for edited decks.
 *
 * Edits go through a transaction that checks the client's revision against the
 * stored one. Without that check, two tabs open on the same deck quietly
 * overwrite each other: both read revision 4, both write revision 5, and the
 * slower write wins with a card list that never saw the faster one's change.
 * Moxfield handles this by locking the deck to one editor; a revision check
 * gets the same safety without taking the deck away from its owner.
 */
import { COLLECTIONS } from "../firebase/collections";
import type { ReviewProgress } from "./review-swap-v1";
import { getAdminFirestore } from "../firebase/admin";
import { applyDeckEditOpsV1 } from "./ops-v1";
import type { DeckEditOpV1, DeckEditRejectionV1 } from "./ops-v1";
import { normalizeDeckCardNameV1 } from "./types-v1";
import { repairDeckIdentities, excludedLeader, excludedCard, excludedPrint } from "./repair-identities-server";
import type { DeckProfessorReviewV1, EditableDeckCommanderV1, EditableDeckV1 } from "./types-v1";

export const PROFESSOR_DECK_EDITOR_STORE_V1_VERSION = "professor-deck-editor-store-v1";

const EDITABLE_DECKS_COLLECTION_V1 = COLLECTIONS.customerEditableDecks;

/**
 * Same fallback shape as the rest of the Professor stores: Firestore when
 * credentials are present, memory otherwise, so local development and tests
 * work without a service account.
 */
const memoryDecks = new Map<string, EditableDeckV1>();

function collection() {
  const db = getAdminFirestore();
  return db ? db.collection(EDITABLE_DECKS_COLLECTION_V1) : null;
}

function normalizeEditableDeckV1(deck: EditableDeckV1): EditableDeckV1 {
  deck=repairDeckIdentities(deck).deck;
  return {
    ...deck,
    commander: {
      ...deck.commander,
      colorIdentity: [...(deck.commander?.colorIdentity ?? [])],
    },
    partner: deck.partner
      ? { ...deck.partner, colorIdentity: [...(deck.partner.colorIdentity ?? [])] }
      : null,
    cards: (deck.cards ?? []).map((card) => ({
      ...card,
      markerIds: Array.isArray(card.markerIds) ? card.markerIds : [],
      professor: card.professor
        ? {
            ...card.professor,
            secondaryRoles: card.professor.secondaryRoles ?? [],
            packageMembership: card.professor.packageMembership ?? [],
          }
        : null,
    })),
    markers: Array.isArray(deck.markers) ? deck.markers : [],
    baselineCards: Array.isArray(deck.baselineCards) ? deck.baselineCards : [],
  };
}

export async function getEditableDeckV1(deckId: string): Promise<EditableDeckV1 | null> {
  const col = collection();
  if (!col) {
    const deck = memoryDecks.get(deckId);
    return deck && !excludedLeader(deck) ? normalizeEditableDeckV1(deck) : null;
  }

  const snap = await col.doc(deckId).get();
  if (!snap.exists) return null;
  const stored=snap.data() as EditableDeckV1;
  return excludedLeader(stored)?null:normalizeEditableDeckV1(stored);
}

/** First write for a deck. Never overwrites, so a re-open cannot wipe edits. */
export async function createEditableDeckIfAbsentV1(
  deck: EditableDeckV1,
): Promise<EditableDeckV1> {
  deck=normalizeEditableDeckV1(deck);
  const col = collection();
  if (!col) {
    const existing = memoryDecks.get(deck.deckId);
    if (existing) return normalizeEditableDeckV1(existing);
    memoryDecks.set(deck.deckId, deck);
    return deck;
  }

  const ref = col.doc(deck.deckId);
  const db = getAdminFirestore();
  if (!db) return deck;

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) return normalizeEditableDeckV1(snap.data() as EditableDeckV1);
    tx.set(ref, deck);
    return deck;
  });
}

/**
 * Records what the deck measured, which is not an edit to the deck.
 *
 * Deliberately outside `mutateEditableDeckV1`: measuring must not bump the
 * revision or set `editedByUser`, or checking a bracket would itself make the
 * deck look edited and invalidate the very measurement being stored.
 */
export async function recordMeasuredBracketV1(args: {
  deckId: string;
  customerId: string;
  bracket: number;
  storeId?: string;
  verified?: boolean;
  /** The revision the measurement was taken against. */
  atRevision: number;
  now?: string;
}): Promise<EditableDeckV1 | null> {
  const measuredBracket = {
    bracket: args.bracket,
    atRevision: args.atRevision,
    ...(args.verified ? { verified: true } : {}),
    measuredAt: args.now ?? new Date().toISOString(),
  };

  const stamp = (current: EditableDeckV1 | null): EditableDeckV1 | null => {
    if (!current || current.customerId !== args.customerId || (args.storeId && current.storeId !== args.storeId)) return null;
    // A measurement of a list that has already moved on is not worth keeping.
    if (current.revision !== args.atRevision) return current;
    if (args.verified && current.measuredBracket?.verified && current.measuredBracket.atRevision===args.atRevision && current.measuredBracket.bracket===args.bracket) return current;
    return { ...current, measuredBracket };
  };

  const col = collection();
  if (!col) {
    const next = stamp(memoryDecks.get(args.deckId) ?? null);
    if (next) memoryDecks.set(args.deckId, next);
    return next;
  }

  const db = getAdminFirestore();
  if (!db) return null;

  const ref = col.doc(args.deckId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists ? (snap.data() as EditableDeckV1) : null;
    const next = stamp(current);
    if (next && next !== current) tx.set(ref, next);
    return next;
  });
}

/**
 * Records the Professor review state. Like a measured bracket, a review is not
 * an edit, so it never bumps the revision. A later review supersedes an older
 * one; a stale job finishing late must not overwrite it.
 */
export async function recordProfessorReviewV1(args: {
  deckId: string;
  review: DeckProfessorReviewV1;
}): Promise<EditableDeckV1 | null> {
  const stamp = (current: EditableDeckV1 | null): EditableDeckV1 | null => {
    if (!current) return null;
    const existing = current.professorReview;
    if (existing && existing.buildId !== args.review.buildId && args.review.status !== "running") {
      return current;
    }
    return { ...current, professorReview: args.review };
  };

  const col = collection();
  if (!col) {
    const next = stamp(memoryDecks.get(args.deckId) ?? null);
    if (next) memoryDecks.set(args.deckId, next);
    return next;
  }

  const db = getAdminFirestore();
  if (!db) return null;

  const ref = col.doc(args.deckId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const next = stamp(snap.exists ? (snap.data() as EditableDeckV1) : null);
    if (next) tx.set(ref, next);
    return next;
  });
}

/**
 * Puts a different commander at the head of the deck.
 *
 * The 99 stay as they are, so the legality report can show what no longer fits
 * the new colours. A partner belongs to the old commander and goes with it. If
 * the new commander was one of the 99 it leaves the list, since it now sits in
 * the command zone. An edit like any other: it bumps the revision.
 */
export async function swapEditableDeckCommanderV1(args: {
  deckId: string;
  customerId: string;
  commander: EditableDeckCommanderV1;
  now?: string;
}): Promise<EditableDeckV1 | null> {
  const now = args.now ?? new Date().toISOString();
  if(excludedCard(args.commander)||excludedPrint(args.commander.printing))return null;
  const swap = (current: EditableDeckV1 | null): EditableDeckV1 | null => {
    if (!current || current.customerId !== args.customerId) return null;
    const oldLabel = current.partner
      ? `${current.commander.name} & ${current.partner.name}`
      : current.commander.name;
    // A review was of the old commander's deck; it says nothing about this one.
    const { professorReview: _review, ...rest } = current;
    return {
      ...rest,
      commander: args.commander,
      partner: null,
      cards: current.cards.filter(
        (card) =>
          card.oracleId !== args.commander.oracleId &&
          normalizeDeckCardNameV1(card.name) !== normalizeDeckCardNameV1(args.commander.name),
      ),
      deckName: current.deckName === oldLabel ? args.commander.name : current.deckName,
      editedByUser: true,
      revision: current.revision + 1,
      updatedAt: now,
    };
  };

  const col = collection();
  if (!col) {
    const next = swap(memoryDecks.get(args.deckId) ?? null);
    if (next) memoryDecks.set(args.deckId, next);
    return next;
  }

  const db = getAdminFirestore();
  if (!db) return null;

  const ref = col.doc(args.deckId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const next = swap(snap.exists ? normalizeEditableDeckV1(snap.data() as EditableDeckV1) : null);
    if (next) tx.set(ref, next);
    return next;
  });
}

export type EditableDeckMutationV1 =
  | {
      ok: true;
      deck: EditableDeckV1;
      applied: number;
      rejected: DeckEditRejectionV1[];
    }
  | { ok: false; failure: "NOT_FOUND"; message: string }
  | { ok: false; failure: "FORBIDDEN"; message: string }
  | {
      ok: false;
      failure: "REVISION_CONFLICT";
      message: string;
      /** Returned so a client can reconcile without a second round trip. */
      deck: EditableDeckV1;
    }
  | { ok: false; failure: "ALL_REJECTED"; message: string; rejected: DeckEditRejectionV1[] };

/**
 * Applies an edit batch under a revision check.
 *
 * `expectedRevision` is optional: a client that genuinely does not care — a
 * one-shot marker toggle from a list view, say — can omit it and take
 * last-write-wins. The editor always sends it.
 */
export async function mutateEditableDeckV1(args: {
  deckId: string;
  customerId: string;
  ops: readonly DeckEditOpV1[];
  expectedRevision?: number;
  atomic?: boolean;
  reviewSwap?: { buildId: string; atRevision: number; index: number; storeId: string; storeSlug: string };
  now?: string;
}): Promise<EditableDeckMutationV1> {
  const now = args.now ?? new Date().toISOString();

  const attempt = (current: EditableDeckV1 | null): EditableDeckMutationV1 => {
    if (!current) {
      return { ok: false, failure: "NOT_FOUND", message: "That deck does not exist" };
    }
    if (current.customerId !== args.customerId) {
      return { ok: false, failure: "FORBIDDEN", message: "That deck belongs to someone else" };
    }
    const layout = args.ops[0]?.op === "setArrangement" ? args.ops[0].layout : null;
    if ((layout && layout.version !== (current.arrangement?.version ?? 0) + 1) ||
        (args.expectedRevision !== undefined && args.expectedRevision !== current.revision)) {
      return {
        ok: false,
        failure: "REVISION_CONFLICT",
        message: "This deck changed somewhere else. Reload to pick up the latest version.",
        deck: current,
      };
    }

    // Starting another review does not change the deck revision.
    let progress: ReviewProgress | undefined;
    if (args.reviewSwap) {
      const next = args.reviewSwap;
      const stamp: ReviewProgress | null | undefined = current.professorReview;
      const done = stamp?.appliedSwapIndices ?? [];
      if (
        current.storeId !== next.storeId || current.storeSlug !== next.storeSlug ||
        !stamp || stamp.status !== "complete" || stamp.buildId !== next.buildId ||
        stamp.atRevision !== next.atRevision || current.revision !== stamp.atRevision + done.length ||
        args.expectedRevision !== current.revision || done.includes(next.index)
      ) {
        return {
          ok: false,
          failure: "REVISION_CONFLICT",
          message: "The saved review changed. Refresh this deck.",
          deck: current,
        };
      }
      progress = { ...stamp, appliedSwapIndices: [...done, next.index] };
    }
    const rejected:DeckEditRejectionV1[]=[];
    args.ops.forEach((op,index)=>{
      if(("name" in op&&excludedCard(op))||("printing" in op&&excludedPrint(op.printing))){
        rejected.push({index,op:op.op,reason:"Choose a card and printing available in paper."});
      }
    });
    if(rejected.length)return {ok:false,failure:"ALL_REJECTED",message:rejected[0].reason,rejected};
    const outcome = applyDeckEditOpsV1({ deck: current, ops: args.ops, now });
    if (!outcome.changed || ((args.atomic || progress) && outcome.rejected.length)) {
      return {
        ok: false,
        failure: "ALL_REJECTED",
        message: "None of those changes could be applied",
        rejected: outcome.rejected,
      };
    }
    return {
      ok: true,
      deck: progress ? { ...outcome.deck, professorReview: progress } : outcome.deck,
      applied: outcome.applied,
      rejected: outcome.rejected,
    };
  };

  const db = getAdminFirestore();
  if (!db) {
    const stored = memoryDecks.get(args.deckId);
    const result = attempt(stored ? normalizeEditableDeckV1(stored) : null);
    if (result.ok) memoryDecks.set(args.deckId, result.deck);
    return result;
  }

  const ref = db.collection(EDITABLE_DECKS_COLLECTION_V1).doc(args.deckId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const result = attempt(
      snap.exists ? normalizeEditableDeckV1(snap.data() as EditableDeckV1) : null,
    );
    if (result.ok) {
      if (args.ops.length === 1 && args.ops[0].op === "setArrangement")
        tx.update(ref, {arrangement: result.deck.arrangement!});
      else tx.set(ref, result.deck);
    }
    return result;
  });
}

export async function listEditableDecksV1(args: {
  customerId: string;
  storeSlug?: string;
  limit?: number;
}): Promise<EditableDeckV1[]> {
  const limit = args.limit ?? 50;
  const col = collection();

  if (!col) {
    return [...memoryDecks.values()]
      .filter(deck=>!excludedLeader(deck))
      .map(normalizeEditableDeckV1)
      .filter(
        (deck) =>
          deck.customerId === args.customerId &&
          (!args.storeSlug || deck.storeSlug === args.storeSlug),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit);
  }

  // Filtered in memory rather than with a second `where`, to avoid needing a
  // composite index for what is at most a few dozen decks per customer.
  const snap = await col
    .where("customerId", "==", args.customerId)
    .orderBy("updatedAt", "desc")
    .limit(limit * 2)
    .get();

  return snap.docs
    .map(doc=>doc.data() as EditableDeckV1)
    .filter(deck=>!excludedLeader(deck))
    .map(normalizeEditableDeckV1)
    .filter((deck) => !args.storeSlug || deck.storeSlug === args.storeSlug)
    .slice(0, limit);
}

export async function deleteEditableDeckV1(args: {
  deckId: string;
  customerId: string;
}): Promise<"deleted" | "not_found" | "forbidden"> {
  const col = collection();
  if (!col) {
    const deck = memoryDecks.get(args.deckId);
    if (!deck) return "not_found";
    if (deck.customerId !== args.customerId) return "forbidden";
    memoryDecks.delete(args.deckId);
    return "deleted";
  }

  const ref = col.doc(args.deckId);
  const snap = await ref.get();
  if (!snap.exists) return "not_found";
  const deck = snap.data() as EditableDeckV1;
  if (deck.customerId !== args.customerId) return "forbidden";
  await ref.delete();
  return "deleted";
}

/** Test hook. Firestore-backed runs never touch the memory map. */
export function __resetEditableDeckMemoryV1(): void {
  memoryDecks.clear();
}
