"use client";

import { useId, useState } from "react";
import { NOTE_CARD_MAX_CHARS, NOTE_CARD_TOPICS, PROPOSAL_MAX_CHARS, type ChatProposal } from "@/lib/shop-assistant/chat-client";

type Kind = ChatProposal["kind"];

const WORDS: Record<Kind, { label: string; title: string; open: string; approve: string; sending: string; decline: string; help: string; done: Partial<Record<ChatProposal["status"], string>> }> = {
  discord_post: {
    label: "Discord post to review",
    title: "Discord post: draft",
    open: "Not posted",
    approve: "Approve and post",
    sending: "Posting…",
    decline: "Decline",
    help: "It posts exactly as written here, to the announcements channel, and cannot ping anyone.",
    done: {
      executed: "Posted to Discord.",
      declined: "Declined. Nothing was posted.",
      expired: "This draft has expired. Ask for a new one.",
      failed: "Discord refused the post. Nothing was posted.",
      unknown: "This may or may not have gone out. Check the channel. It will not be sent again.",
    },
  },
  store_note: {
    label: "Note for the assistant to review",
    title: "Remember this about the store?",
    open: "Not saved",
    approve: "Save",
    sending: "Saving…",
    decline: "Don't save",
    help: "The assistant will keep this and use it when it fits. Everyone on staff can read it. You can change or remove it in Settings.",
    done: {
      executed: "Saved. You can change or remove it in Settings.",
      declined: "Not saved.",
      expired: "This suggestion has expired.",
      failed: "It could not be saved.",
      unknown: "This may or may not have been saved. Check the list in Settings.",
    },
  },
};

/**
 * Something the assistant has drafted for the owner to decide on: a Discord
 * post (approved with the owner's PIN) or a note about the store (saved with
 * one press). Nothing happens until the owner presses the button.
 *
 * The PIN is held only in its field, goes straight into the one request, and
 * is cleared as soon as it is used.
 */
export function ShopProposalCard({
  proposal,
  onEdit,
  onDecide,
}: {
  proposal: ChatProposal;
  onEdit: (text: string, topic?: string) => void;
  onDecide: (action: "approve" | "decline", pin?: string) => void;
}) {
  const [pin, setPin] = useState("");
  const textId = useId();
  const pinId = useId();
  const topicId = useId();
  const noteId = useId();
  const words = WORDS[proposal.kind];
  const isPost = proposal.kind === "discord_post";
  const max = isPost ? PROPOSAL_MAX_CHARS : NOTE_CARD_MAX_CHARS;
  const open = proposal.status === "pending" || proposal.status === "sending";
  const sending = proposal.status === "sending";
  const tooLong = proposal.text.length > max;
  const ready = open && !sending && Boolean(proposal.text.trim()) && !tooLong;
  const canApprove = isPost ? ready && proposal.connected && /^\d{4,6}$/.test(pin) : ready;
  const topic = NOTE_CARD_TOPICS.some((entry) => entry.id === proposal.topic) ? proposal.topic! : "always";

  const approve = () => {
    if (!canApprove) return;
    const typed = pin;
    setPin("");
    onDecide("approve", isPost ? typed : undefined);
  };

  return (
    <section className="mt-2 rounded-xl border border-slate-300 bg-white p-3" aria-label={words.label}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{words.title}</h3>
        <span className="text-xs text-slate-500">{open ? words.open : ""}</span>
      </div>

      {open ? (
        <>
          <label htmlFor={textId} className="sr-only">
            {isPost ? "The post" : "The note"}
          </label>
          <textarea
            id={textId}
            className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            rows={Math.min(10, Math.max(isPost ? 3 : 2, Math.ceil(proposal.text.length / 60)))}
            value={proposal.text}
            disabled={sending}
            aria-describedby={noteId}
            onChange={(event) => onEdit(event.target.value, isPost ? undefined : topic)}
          />
          <p id={noteId} className={`mt-1 text-xs ${tooLong ? "font-medium text-slate-900" : "text-slate-500"}`}>
            {proposal.text.length.toLocaleString("en-US")} of {max.toLocaleString("en-US")} characters. {words.help}
          </p>
          {isPost ? null : (
            <div className="mt-2">
              <label htmlFor={topicId} className="block text-xs font-medium text-slate-700">
                Use it for
              </label>
              <select
                id={topicId}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                value={topic}
                disabled={sending}
                onChange={(event) => onEdit(proposal.text, event.target.value)}
              >
                {NOTE_CARD_TOPICS.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </>
      ) : (
        <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-800">{proposal.text}</p>
      )}

      {proposal.problems.length ? (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs font-medium text-slate-800" role="alert">
          {proposal.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}

      {open && isPost && !proposal.connected ? (
        <p className="mt-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700">
          Discord isn&apos;t connected, so this can&apos;t be posted yet.
        </p>
      ) : null}

      {open ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            approve();
          }}
        >
          {isPost ? (
            <div>
              <label htmlFor={pinId} className="block text-xs font-medium text-slate-700">
                Owner PIN
              </label>
              <input
                id={pinId}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={6}
                className="mt-1 w-28 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                value={pin}
                disabled={sending || !proposal.connected}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </div>
          ) : null}
          <button
            type="submit"
            disabled={!canApprove}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {sending ? words.sending : words.approve}
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={() => {
              setPin("");
              onDecide("decline");
            }}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            {words.decline}
          </button>
        </form>
      ) : null}

      {proposal.message || words.done[proposal.status] ? (
        <p className="mt-2 text-xs font-medium text-slate-700" role="status" aria-live="polite">
          {proposal.message ?? words.done[proposal.status]}
        </p>
      ) : null}
    </section>
  );
}
