import type { AdminSession } from "../types";
import {
  NOTES_ALWAYS_SOFT_MAX,
  NOTES_MAX,
  NOTE_MAX_CHARS,
  NOTE_TOPICS,
  checkNoteText,
  isNoteId,
  isNoteTopic,
  tidyNote,
  type NoteStore,
  type NoteTopic,
  type StoreNote,
} from "./notes";
import type { Redactor } from "./redact";

/**
 * The Settings side of store notes: the list every staff member can read, and
 * the owner's add, edit and delete. The conversation model reaches none of
 * this; it can only cause a suggestion card, which the owner saves or not.
 */

export const NOTES_RATE_LIMIT = 30;
export const NOTES_RATE_WINDOW_MS = 60_000;

/** One line per change. Never the note's text. */
export type NotesAudit = {
  severity: "INFO" | "WARNING";
  event: "shop_agent_note";
  userId: string;
  staffId: string | null;
  storeId: string;
  action: "list" | "add" | "edit" | "delete" | null;
  topic: NoteTopic | null;
  outcome: "ok" | "bad_request" | "not_owner" | "sign_in_needed" | "text_problems" | "full" | "not_found" | "rate_limited" | "error";
  ok: boolean;
};

export type NoteView = {
  id: string;
  text: string;
  topic: NoteTopic;
  updatedAt: string;
  /** Why the assistant is not using this note right now (a customer added since it was written, say). Empty when it is in use. */
  problems: string[];
};

export type NotesInput = {
  /** "list", or a change with its body: `{ text, topic }` for add and edit. */
  action: unknown;
  id?: unknown;
  body?: unknown;
  /** From the signed-in session's store scope. Never from the body. */
  storeId: string;
  session: Pick<AdminSession, "userId" | "role">;
  staff: { staffId: string } | null;
  /** A person is signed in (or the store has no staff profiles yet). A display screen is not. */
  signedIn: boolean;
  /** Decided by the route with the app's own owner rule. */
  isOwner: boolean;
};

export type NotesDeps = {
  store: NoteStore;
  redactor: (storeId: string) => Promise<Redactor>;
  allow: (key: string) => boolean;
  audit: (line: NotesAudit) => void;
};

export type NotesResult =
  | { status: 200; body: { notes: NoteView[]; max: number; maxChars: number; topics: readonly NoteTopic[]; alwaysSoftMax: number; canEdit: boolean } }
  | { status: 400 | 403 | 404 | 409 | 422 | 429 | 500; body: { error: string; problems?: string[] } };

export async function handleNotes(input: NotesInput, deps: NotesDeps): Promise<NotesResult> {
  const action = input.action === "list" || input.action === "add" || input.action === "edit" || input.action === "delete" ? input.action : null;
  let topic: NoteTopic | null = null;
  const done = (outcome: NotesAudit["outcome"], result: NotesResult): NotesResult => {
    // Reading the list is not worth a line each time; every change and every refusal is.
    if (!(action === "list" && outcome === "ok")) {
      deps.audit({
        severity: outcome === "ok" ? "INFO" : "WARNING",
        event: "shop_agent_note",
        userId: input.session.userId,
        staffId: input.staff?.staffId ?? null,
        storeId: input.storeId,
        action,
        topic,
        outcome,
        ok: outcome !== "error",
      });
    }
    return result;
  };

  try {
    if (!action) return done("bad_request", { status: 400, body: { error: "That request isn't one I understand." } });
    if (!input.signedIn) return done("sign_in_needed", { status: 403, body: { error: "Sign in with your PIN to see this." } });
    const who = input.staff?.staffId ?? input.session.userId;
    if (!deps.allow(`shop-agent-notes:${who}`)) return done("rate_limited", { status: 429, body: { error: "Too many changes at once. Wait a minute and try again." } });

    const redactor = await deps.redactor(input.storeId);
    const list = async (): Promise<NotesResult> => {
      const notes = await deps.store.list(input.storeId);
      return {
        status: 200,
        body: {
          notes: notes.filter((note): note is StoreNote & { topic: NoteTopic } => isNoteTopic(note.topic)).map((note) => ({ id: note.id, text: note.text, topic: note.topic, updatedAt: note.updatedAt, problems: checkNoteText(note.text, redactor) })),
          max: NOTES_MAX,
          maxChars: NOTE_MAX_CHARS,
          topics: NOTE_TOPICS,
          alwaysSoftMax: NOTES_ALWAYS_SOFT_MAX,
          canEdit: input.isOwner,
        },
      };
    };
    if (action === "list") return done("ok", await list());

    if (!input.isOwner) return done("not_owner", { status: 403, body: { error: "Only the owner can change what the assistant knows about the store." } });

    if (action === "delete") {
      if (!isNoteId(input.id) || !(await deps.store.remove(input.storeId, input.id))) return done("not_found", { status: 404, body: { error: "That note isn't on file for this store." } });
      return done("ok", await list());
    }

    const body = input.body && typeof input.body === "object" && !Array.isArray(input.body) ? (input.body as Record<string, unknown>) : {};
    if (!isNoteTopic(body.topic)) return done("bad_request", { status: 400, body: { error: "Choose what the note is about." } });
    topic = body.topic;
    const text = tidyNote(body.text);
    const problems = checkNoteText(text, redactor);
    if (problems.length) return done("text_problems", { status: 422, body: { error: "This note can't be saved as written.", problems } });

    if (action === "add") {
      const added = await deps.store.add({ storeId: input.storeId, staffId: who, text, topic });
      if (!added) return done("full", { status: 409, body: { error: `The assistant can hold ${NOTES_MAX} notes. Remove one to add another.` } });
      return done("ok", await list());
    }
    if (!isNoteId(input.id) || !(await deps.store.update({ storeId: input.storeId, id: input.id, text, topic }))) {
      return done("not_found", { status: 404, body: { error: "That note isn't on file for this store." } });
    }
    return done("ok", await list());
  } catch {
    return done("error", { status: 500, body: { error: "Couldn't do that just now. Try again in a moment." } });
  }
}
