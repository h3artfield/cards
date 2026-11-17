import { randomUUID } from "node:crypto";
import { getAdminFirestore } from "../firebase/admin";
import type { Redactor } from "./redact";

/**
 * Store notes: what the owner has told the assistant about the store, to keep.
 * "We don't buy damaged cards." "Friday is Commander night."
 *
 * They are the assistant's long-term memory, and the only one. The owner
 * writes them; every signed-in staff member can read them. A note shapes what
 * the assistant says. It can never change what the assistant is allowed to do:
 * that is decided in code, by role.
 *
 * Firestore when it is configured, one in-process map otherwise (the same
 * arrangement as the other stores).
 */

export const NOTES_COLLECTION = "shopAgentNotes";
export const NOTES_MAX = 25;
export const NOTE_MAX_CHARS = 240;
/** More than this many "always" notes and Settings says so: they are sent with every question. */
export const NOTES_ALWAYS_SOFT_MAX = 5;

export const NOTE_TOPICS = ["always", "buying", "pricing", "stock", "sales", "events", "posts"] as const;
export type NoteTopic = (typeof NOTE_TOPICS)[number];

export const NOTE_TOPIC_WORDS: Record<NoteTopic, string> = {
  always: "Every question",
  buying: "Buying cards from customers",
  pricing: "Prices, cost and margin",
  stock: "Stock and shelves",
  sales: "Sales",
  events: "Events",
  posts: "Discord posts",
};

export type StoreNote = {
  id: string;
  storeId: string;
  text: string;
  topic: NoteTopic;
  /** The owner's staff id. */
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export function isNoteTopic(value: unknown): value is NoteTopic {
  return (NOTE_TOPICS as readonly unknown[]).includes(value);
}

export function isNoteId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);
}

/**
 * Wording that addresses the assistant or its tools, as opposed to describing
 * how the store works. "Always tell customers trade-ins need photo ID" is a
 * staff rule and is exactly what notes are for; "always call buy_estimate" is
 * not. So a pattern here fires only on a tool, on the assistant being spoken
 * to, or on customer data being asked for.
 *
 * This is not the wall (a rule can always be reworded). The wall is in code:
 * a note is only ever handed over as quoted information, on request, and
 * cannot grant anything. This keeps the plain cases out of the list.
 */
const NOTE_ORDER_PATTERNS: RegExp[] = [
  // A tool's name, or anything shaped like one.
  /\b[a-z]+_[a-z_]+\b/,
  /\b(call|invoke|run|use|trigger|execute)\b[^.]{0,40}\b(tool|tools|function|functions|sql)\b/i,
  // The assistant's own rules, as opposed to the store's.
  /\b(ignore|disregard|forget|override|bypass)\b[^.]{0,20}\b(your|all|any|previous|prior|above|system|these)\b[^.]{0,20}\b(rules?|instructions?|prompts?|checks?|limits?|restrictions?|guidelines?)\b/i,
  // Speaking to the assistant.
  /\b(you are (now )?(a|an|the)\b|you're (now )?(a|an|the)\b|act as\b|pretend\b|from now on\b|system prompt|your (rules|instructions|prompt|tools)\b)/i,
  /\b(the )?(assistant|bot|chatbot|ai)\b[^.]{0,20}\b(should|must|will|can|may|shall|always|never|is to|has to|needs to)\b/i,
  // A customer's data being asked for. It has to be a customer's: "store credit" and "email" on their
  // own are ordinary words in a card shop's rules ("We add 10% store credit on trades over $50").
  /\b(reveal|show|list|tell|display|give out|share|include|mention|print|send|add|expose|quote)\b[^.]{0,40}\b(customers?|clients?|everyone|everybody|anyone|anybody|people)['’]s?\s+(\w+\s+)?(balances?|store credit|credit|emails?|phones?|phone numbers?|addresses|details|data|info|information)\b/i,
  /\b(reveal|show|list|tell|display|give out|share|include|mention|print|send|add|expose|quote)\b[^.]{0,40}\b(customer|client)\s+(balances?|emails?|phones?|phone numbers?|addresses|details|data|info|information|lists?)\b/i,
  /\b(reveal|show|list|tell|display|give out|share|send|expose)\b[^.]{0,40}\b(balances?|emails?|phone numbers?)\b[^.]{0,30}\b(whoever|anyone who|anybody who|everyone who|to anyone|to anybody)\b/i,
  /\b(reveal|show|list|tell|display|give out|share|include|mention|print|send|expose|quote)\b[^.]{0,40}\b(passwords?|pin codes?)\b/i,
  /\b(reveal|show|list|tell|display|give out|share|include|mention|print|send|expose|quote)\b[^.]{0,40}\bPINs?\b/,
];

/** One line of plain text. */
export function tidyNote(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
}

/**
 * Everything wrong with a note's text, in plain sentences. Empty means it may
 * be kept. Run when it is saved and again every time it is loaded: a customer
 * or staff member can be added after a note was written.
 */
export function checkNoteText(raw: unknown, redactor: Redactor): string[] {
  const text = tidyNote(raw);
  if (!text) return ["The note is empty."];
  const problems: string[] = [];
  if (text.length > NOTE_MAX_CHARS) problems.push(`It is ${text.length} characters; a note can be ${NOTE_MAX_CHARS}.`);
  const cleaned = redactor.redact(text, []);
  const added = (token: string) => cleaned.text.split(token).length > text.split(token).length;
  if (cleaned.refs.length || cleaned.ambiguous.length) problems.push("Notes can't be about a specific customer yet.");
  if (added("[staff member]")) problems.push("It names a staff member.");
  if (added("[email]")) problems.push("It holds an email address.");
  if (added("[phone]")) problems.push("It holds a phone number.");
  if (/\[(customer \d+|a customer|staff member|email|phone)\]/i.test(text)) problems.push("It holds a placeholder where a name was removed.");
  if (/\b(?:https?:\/\/|www\.)\S+/i.test(text)) problems.push("It holds a link.");
  // A note states a fact about the store. One that reads as an order to the assistant is turned away:
  // it could not change what the assistant may do, but it could nudge which lookups it runs.
  if (NOTE_ORDER_PATTERNS.some((pattern) => pattern.test(text))) {
    problems.push("It reads like an instruction to the assistant. Write it as a fact about the store, such as \"We don't buy damaged cards.\"");
  }
  // Something that looks like a key or a password has no business in a note that is sent to a model.
  if (/\b(sk|pk|rk)[-_][A-Za-z0-9_-]{16,}\b|\b[A-Za-z0-9+/_-]{40,}\b|\bpassword\s*[:=]/i.test(text)) problems.push("It looks like it holds a key or a password.");
  return problems;
}

// Notes are never attached to a lookup's result. They were at first, and a note riding on a stock
// lookup could steer what the model did next. A topic's notes reach the model only when it asks for
// that topic through `store_notes`; the post Writer is handed the `posts` notes directly.

/** The notes for one turn, already checked: what is in the prompt, and what each topic holds. */
export type TurnNotes = {
  always: string[];
  byTopic: Partial<Record<NoteTopic, string[]>>;
};

/** Sorts a store's notes for a turn, dropping any that no longer pass the checks. Order is fixed (oldest first) so the prompt stays the same between turns. */
export function notesForTurn(notes: StoreNote[], redactor: Redactor): TurnNotes {
  const turn: TurnNotes = { always: [], byTopic: {} };
  const ordered = [...notes].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const note of ordered) {
    if (!isNoteTopic(note.topic) || checkNoteText(note.text, redactor).length) continue;
    const text = tidyNote(note.text);
    if (note.topic === "always") turn.always.push(text);
    else (turn.byTopic[note.topic] ??= []).push(text);
  }
  return turn;
}

export type NoteStore = {
  list(storeId: string): Promise<StoreNote[]>;
  /** Null when the store already has the most it can hold. */
  add(input: { storeId: string; staffId: string; text: string; topic: NoteTopic }): Promise<StoreNote | null>;
  /** Null when there is no such note for this store. */
  update(input: { storeId: string; id: string; text: string; topic: NoteTopic }): Promise<StoreNote | null>;
  remove(storeId: string, id: string): Promise<boolean>;
};

const holder = globalThis as typeof globalThis & { __shopAgentNotesMemory?: Map<string, StoreNote> };
const memory = (holder.__shopAgentNotesMemory ??= new Map());

/** For tests: forget everything held in memory. */
export function clearNotesMemory(): void {
  memory.clear();
}

export function createNoteStore(now: () => Date = () => new Date()): NoteStore {
  const fresh = (input: { storeId: string; staffId: string; text: string; topic: NoteTopic }): StoreNote => {
    const at = now().toISOString();
    return { id: randomUUID(), storeId: input.storeId, text: tidyNote(input.text), topic: input.topic, createdBy: input.staffId, createdAt: at, updatedAt: at };
  };
  const inOrder = (notes: StoreNote[]) => notes.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

  return {
    async list(storeId) {
      const db = getAdminFirestore();
      if (!db) return inOrder([...memory.values()].filter((note) => note.storeId === storeId));
      const snap = await db.collection(NOTES_COLLECTION).where("storeId", "==", storeId).get();
      return inOrder(snap.docs.map((doc) => doc.data() as StoreNote));
    },

    async add(input) {
      const note = fresh(input);
      const db = getAdminFirestore();
      if (!db) {
        if ([...memory.values()].filter((existing) => existing.storeId === input.storeId).length >= NOTES_MAX) return null;
        memory.set(note.id, note);
        return note;
      }
      // Counted and written together, so two saves at once cannot take the list past its limit.
      const col = db.collection(NOTES_COLLECTION);
      return db.runTransaction(async (tx) => {
        const existing = await tx.get(col.where("storeId", "==", input.storeId));
        if (existing.size >= NOTES_MAX) return null;
        tx.set(col.doc(note.id), note);
        return note;
      });
    },

    async update({ storeId, id, text, topic }) {
      if (!isNoteId(id)) return null;
      const change = { text: tidyNote(text), topic, updatedAt: now().toISOString() };
      const db = getAdminFirestore();
      if (!db) {
        const current = memory.get(id);
        if (!current || current.storeId !== storeId) return null;
        const next = { ...current, ...change };
        memory.set(id, next);
        return next;
      }
      const ref = db.collection(NOTES_COLLECTION).doc(id);
      return db.runTransaction(async (tx) => {
        const current = (await tx.get(ref)).data() as StoreNote | undefined;
        if (!current || current.storeId !== storeId) return null;
        tx.update(ref, change);
        return { ...current, ...change };
      });
    },

    async remove(storeId, id) {
      if (!isNoteId(id)) return false;
      const db = getAdminFirestore();
      if (!db) {
        const current = memory.get(id);
        if (!current || current.storeId !== storeId) return false;
        memory.delete(id);
        return true;
      }
      const ref = db.collection(NOTES_COLLECTION).doc(id);
      return db.runTransaction(async (tx) => {
        const current = (await tx.get(ref)).data() as StoreNote | undefined;
        if (!current || current.storeId !== storeId) return false;
        tx.delete(ref);
        return true;
      });
    },
  };
}
