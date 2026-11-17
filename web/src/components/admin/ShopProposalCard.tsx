"use client";

import { useId, useState } from "react";
import { PROPOSAL_MAX_CHARS, type ChatProposal } from "@/lib/shop-assistant/chat-client";

const DONE_WORDS: Partial<Record<ChatProposal["status"], string>> = {
  executed: "Posted to Discord.",
  declined: "Declined. Nothing was posted.",
  expired: "This draft has expired. Ask for a new one.",
  failed: "Discord refused the post. Nothing was posted.",
  unknown: "This may or may not have gone out. Check the channel. It will not be sent again.",
};

/**
 * A drafted Discord post, for the owner to read, edit and approve.
 *
 * Nothing is posted until Approve is pressed with the owner's PIN. The PIN is
 * held only in this field, goes straight into the one request, and is cleared
 * as soon as it is used.
 */
export function ShopProposalCard({
  proposal,
  onEdit,
  onDecide,
}: {
  proposal: ChatProposal;
  onEdit: (text: string) => void;
  onDecide: (action: "approve" | "decline", pin?: string) => void;
}) {
  const [pin, setPin] = useState("");
  const textId = useId();
  const pinId = useId();
  const noteId = useId();
  const open = proposal.status === "pending" || proposal.status === "sending";
  const sending = proposal.status === "sending";
  const tooLong = proposal.text.length > PROPOSAL_MAX_CHARS;
  const canApprove = open && !sending && proposal.connected && /^\d{4,6}$/.test(pin) && Boolean(proposal.text.trim()) && !tooLong;

  const approve = () => {
    if (!canApprove) return;
    const typed = pin;
    setPin("");
    onDecide("approve", typed);
  };

  return (
    <section className="mt-2 rounded-xl border border-slate-300 bg-white p-3" aria-label="Discord post to review">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Discord post: draft</h3>
        <span className="text-xs text-slate-500">{open ? "Not posted" : ""}</span>
      </div>

      {open ? (
        <>
          <label htmlFor={textId} className="sr-only">
            The post
          </label>
          <textarea
            id={textId}
            className="mt-2 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            rows={Math.min(10, Math.max(3, Math.ceil(proposal.text.length / 60)))}
            value={proposal.text}
            disabled={sending}
            aria-describedby={noteId}
            onChange={(event) => onEdit(event.target.value)}
          />
          <p id={noteId} className={`mt-1 text-xs ${tooLong ? "font-medium text-slate-900" : "text-slate-500"}`}>
            {proposal.text.length.toLocaleString("en-US")} of {PROPOSAL_MAX_CHARS.toLocaleString("en-US")} characters. It posts exactly as written here, to the announcements channel, and cannot ping anyone.
          </p>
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

      {open && !proposal.connected ? (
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
          <button
            type="submit"
            disabled={!canApprove}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {sending ? "Posting…" : "Approve and post"}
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
            Decline
          </button>
        </form>
      ) : null}

      {proposal.message || DONE_WORDS[proposal.status] ? (
        <p className="mt-2 text-xs font-medium text-slate-700" role="status" aria-live="polite">
          {proposal.message ?? DONE_WORDS[proposal.status]}
        </p>
      ) : null}
    </section>
  );
}
