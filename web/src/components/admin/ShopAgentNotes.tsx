"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { adminFetch } from "@/lib/api-client";
import { NOTE_CARD_TOPICS } from "@/lib/shop-assistant/chat-client";

type Note = { id: string; text: string; topic: string; problems: string[] };
type Loaded = { notes: Note[]; max: number; maxChars: number; alwaysSoftMax: number; canEdit: boolean };

const topicLabel = (id: string) => NOTE_CARD_TOPICS.find((topic) => topic.id === id)?.label ?? id;

function readLoaded(data: unknown): Loaded | null {
  const body = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  if (!body || !Array.isArray(body.notes)) return null;
  const notes: Note[] = [];
  for (const raw of body.notes) {
    const note = raw as Record<string, unknown> | null;
    if (!note || typeof note.id !== "string" || typeof note.text !== "string" || typeof note.topic !== "string") continue;
    notes.push({ id: note.id, text: note.text, topic: note.topic, problems: Array.isArray(note.problems) ? note.problems.filter((p): p is string => typeof p === "string") : [] });
  }
  return {
    notes,
    max: typeof body.max === "number" ? body.max : 25,
    maxChars: typeof body.maxChars === "number" ? body.maxChars : 240,
    alwaysSoftMax: typeof body.alwaysSoftMax === "number" ? body.alwaysSoftMax : 5,
    canEdit: body.canEdit === true,
  };
}

/**
 * "What the assistant knows about the store": the owner's notes. Everyone on
 * staff can read them; only the owner can add, change or remove one. Shows
 * nothing to anyone the route refuses.
 */
export function ShopAgentNotes() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; problems: string[] } | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [text, setText] = useState("");
  const [topic, setTopic] = useState("always");
  const textId = useId();
  const topicId = useId();

  useEffect(() => {
    let cancelled = false;
    adminFetch("/api/admin/shop-assistant/notes")
      .then(async (res) => {
        if (!res.ok) return;
        const data = readLoaded(await res.json().catch(() => null));
        if (!cancelled && data) setLoaded(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const send = useCallback((path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) => {
    setBusy(true);
    setMessage(null);
    adminFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
      .then(async (res) => {
        const data: unknown = await res.json().catch(() => null);
        const next = res.ok ? readLoaded(data) : null;
        if (next) {
          setLoaded(next);
          setEditing(null);
          return;
        }
        const error = data && typeof data === "object" ? (data as { error?: unknown; problems?: unknown }) : {};
        setMessage({
          text: typeof error.error === "string" ? error.error : "Couldn't do that just now. Try again in a moment.",
          problems: Array.isArray(error.problems) ? error.problems.filter((p): p is string => typeof p === "string") : [],
        });
      })
      .catch(() => setMessage({ text: "Couldn't reach the server. Try again in a moment.", problems: [] }))
      .finally(() => setBusy(false));
  }, []);

  if (!loaded) return null;
  const { notes, max, maxChars, alwaysSoftMax, canEdit } = loaded;
  const always = notes.filter((note) => note.topic === "always").length;
  const tooLong = text.length > maxChars;

  const start = (note: Note | null) => {
    setEditing(note ? note.id : "new");
    setText(note?.text ?? "");
    setTopic(note?.topic ?? "always");
    setMessage(null);
  };
  const save = () => {
    if (!text.trim() || tooLong || busy) return;
    if (editing === "new") send("/api/admin/shop-assistant/notes", "POST", { text, topic });
    else if (editing) send(`/api/admin/shop-assistant/notes/${editing}`, "PATCH", { text, topic });
  };

  const form = (
    <form
      className="mt-2 rounded-lg border border-slate-300 bg-white p-3"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label htmlFor={textId} className="block text-xs font-medium text-slate-700">
        The note
      </label>
      <textarea
        id={textId}
        rows={2}
        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
      />
      <p className={`mt-1 text-xs ${tooLong ? "font-medium text-slate-900" : "text-slate-500"}`}>
        {text.length} of {maxChars} characters. One thing per note, in plain words. No customer or staff names, and no links.
      </p>
      <label htmlFor={topicId} className="mt-2 block text-xs font-medium text-slate-700">
        Use it for
      </label>
      <select
        id={topicId}
        className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        value={topic}
        disabled={busy}
        onChange={(event) => setTopic(event.target.value)}
      >
        {NOTE_CARD_TOPICS.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.label}
          </option>
        ))}
      </select>
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={busy || !text.trim() || tooLong} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" disabled={busy} onClick={() => setEditing(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60">
          Cancel
        </button>
      </div>
    </form>
  );

  return (
    <section aria-label="What the assistant knows about the store">
      <h3 className="text-sm font-semibold text-slate-900">What the assistant knows about the store</h3>
      <p className="mt-1 text-sm text-slate-600">
        Things you have told it to keep, such as what you buy or when events run. It uses a note when the question is about that topic. A note changes what it says, never what it is allowed to do. {notes.length} of {max} used.
        {canEdit ? "" : " Only the owner can change these."}
      </p>
      {always > alwaysSoftMax ? (
        <p className="mt-1 text-xs font-medium text-slate-700">
          {always} notes are set to &quot;Every question&quot;, so they are sent with everything anyone asks. Give most notes a topic.
        </p>
      ) : null}

      {notes.length ? (
        <ul className="mt-3 space-y-2">
          {notes.map((note) =>
            editing === note.id ? (
              <li key={note.id}>{form}</li>
            ) : (
              <li key={note.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                <p className="text-sm text-slate-900">{note.text}</p>
                <p className="mt-1 text-xs text-slate-500">{topicLabel(note.topic)}</p>
                {note.problems.length ? (
                  <p className="mt-1 text-xs font-medium text-slate-800" role="alert">
                    Not in use: {note.problems.join(" ")}
                  </p>
                ) : null}
                {canEdit ? (
                  <div className="mt-2 flex gap-3 text-xs">
                    <button type="button" disabled={busy} className="font-medium text-indigo-600 hover:underline disabled:opacity-60" onClick={() => start(note)}>
                      Change
                    </button>
                    <button type="button" disabled={busy} className="font-medium text-slate-600 hover:underline disabled:opacity-60" onClick={() => send(`/api/admin/shop-assistant/notes/${note.id}`, "DELETE")}>
                      Remove
                    </button>
                  </div>
                ) : null}
              </li>
            ),
          )}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-slate-500">Nothing yet.</p>
      )}

      {editing === "new" ? form : null}
      {canEdit && editing === null && notes.length < max ? (
        <button type="button" disabled={busy} className="mt-3 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60" onClick={() => start(null)}>
          Add a note
        </button>
      ) : null}

      {message ? (
        <div className="mt-2 text-xs font-medium text-slate-800" role="alert">
          <p>{message.text}</p>
          {message.problems.length ? (
            <ul className="mt-1 list-disc pl-5">
              {message.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
