"use client";

import { useId, useState } from "react";
import {
  EVENT_CARD_CATEGORIES,
  EVENT_CARD_DESCRIPTION_MAX,
  EVENT_CARD_TITLE_MAX,
  NOTE_CARD_MAX_CHARS,
  NOTE_CARD_TOPICS,
  PROPOSAL_MAX_CHARS,
  type ChatEventDraft,
  type ChatProposal,
} from "@/lib/shop-assistant/chat-client";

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
  calendar_event: {
    label: "Calendar event to review",
    title: "New calendar event: draft",
    open: "Not on the calendar",
    approve: "Approve and add",
    sending: "Adding it and making flyers…",
    decline: "Decline",
    help: "It goes on the Shopify calendar and the Events tab with the store's Discord link, and portrait and landscape flyers are made. Times are the store's own.",
    done: {
      executed: "Added to the calendar.",
      declined: "Declined. Nothing was added.",
      expired: "This draft has expired. Ask for a new one.",
      failed: "The calendar refused the event. Nothing was added.",
      unknown: "This may or may not be on the calendar. Check the Events tab. It will not be added again.",
    },
  },
  event_flyers: {
    label: "Event flyers to approve",
    title: "Make flyers for these events?",
    open: "None made yet",
    approve: "Approve and make flyers",
    sending: "Making the flyers. This can take a few minutes…",
    decline: "Decline",
    help: "Each flyer is made by the picture service and saved on its event, replacing a flyer of the same shape if there is one.",
    done: {
      executed: "The flyers were made. They are on the Events tab.",
      declined: "Declined. No flyers were made.",
      expired: "This card has expired. Ask again.",
      failed: "None of the flyers could be made. Nothing was saved.",
      unknown: "Some flyers may have been made and some not. Check the Events tab. This card will not run again.",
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
  onEdit: (text: string, topic?: string, event?: ChatEventDraft) => void;
  onDecide: (action: "approve" | "decline", pin?: string) => void;
}) {
  const [pin, setPin] = useState("");
  const textId = useId();
  const pinId = useId();
  const topicId = useId();
  const noteId = useId();
  const words = WORDS[proposal.kind];
  const isPost = proposal.kind === "discord_post";
  const isEvent = proposal.kind === "calendar_event";
  const isFlyers = proposal.kind === "event_flyers";
  /** Everything that leaves the store or costs money takes the owner's PIN. A note does not. */
  const needsPin = isPost || isEvent || isFlyers;
  const event = proposal.event;
  const max = isPost ? PROPOSAL_MAX_CHARS : NOTE_CARD_MAX_CHARS;
  const open = proposal.status === "pending" || proposal.status === "sending";
  const sending = proposal.status === "sending";
  const tooLong = !isEvent && !isFlyers && proposal.text.length > max;
  const eventReady =
    !isEvent ||
    Boolean(
      event &&
        event.title.trim() &&
        event.title.length <= EVENT_CARD_TITLE_MAX &&
        /^\d{4}-\d{2}-\d{2}$/.test(event.date) &&
        /^\d{2}:\d{2}$/.test(event.startTime) &&
        /^\d{2}:\d{2}$/.test(event.endTime) &&
        event.endTime > event.startTime &&
        event.description.length <= EVENT_CARD_DESCRIPTION_MAX,
    );
  const ready = open && !sending && Boolean(proposal.text.trim()) && !tooLong && eventReady;
  const canApprove = needsPin ? ready && proposal.connected && /^\d{4,6}$/.test(pin) : ready;
  const editEvent = (change: Partial<ChatEventDraft>) => {
    if (event) onEdit(proposal.text, undefined, { ...event, ...change });
  };
  const fieldClass = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
  const flyerDay = (iso: string) => {
    const at = new Date(iso);
    return Number.isNaN(at.getTime()) ? "" : new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at);
  };
  const topic = NOTE_CARD_TOPICS.some((entry) => entry.id === proposal.topic) ? proposal.topic! : "always";

  const approve = () => {
    if (!canApprove) return;
    const typed = pin;
    setPin("");
    onDecide("approve", needsPin ? typed : undefined);
  };

  return (
    <section className="mt-2 rounded-xl border border-slate-300 bg-white p-3" aria-label={words.label}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{words.title}</h3>
        <span className="text-xs text-slate-500">{open ? words.open : ""}</span>
      </div>

      {isEvent && event ? (
        open ? (
          <div className="mt-2 space-y-2">
            <div>
              <label htmlFor={`${textId}-title`} className="block text-xs font-medium text-slate-700">
                Event name
              </label>
              <input id={`${textId}-title`} type="text" className={fieldClass} value={event.title} maxLength={EVENT_CARD_TITLE_MAX} disabled={sending} onChange={(e) => editEvent({ title: e.target.value })} />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div>
                <label htmlFor={`${textId}-date`} className="block text-xs font-medium text-slate-700">
                  Day
                </label>
                <input id={`${textId}-date`} type="date" className={fieldClass} value={event.date} disabled={sending} onChange={(e) => editEvent({ date: e.target.value })} />
              </div>
              <div>
                <label htmlFor={`${textId}-start`} className="block text-xs font-medium text-slate-700">
                  Starts
                </label>
                <input id={`${textId}-start`} type="time" className={fieldClass} value={event.startTime} disabled={sending} onChange={(e) => editEvent({ startTime: e.target.value })} />
              </div>
              <div>
                <label htmlFor={`${textId}-end`} className="block text-xs font-medium text-slate-700">
                  Ends
                </label>
                <input id={`${textId}-end`} type="time" className={fieldClass} value={event.endTime} disabled={sending} onChange={(e) => editEvent({ endTime: e.target.value })} />
              </div>
            </div>
            {event.endTime && event.startTime && event.endTime <= event.startTime ? (
              <p className="text-xs font-medium text-slate-900">It has to end later the same day than it starts.</p>
            ) : null}
            <div>
              <label htmlFor={`${textId}-category`} className="block text-xs font-medium text-slate-700">
                Category
              </label>
              <select id={`${textId}-category`} className={fieldClass} value={event.category} disabled={sending} onChange={(e) => editEvent({ category: e.target.value })}>
                {(EVENT_CARD_CATEGORIES.some((entry) => entry.id === event.category) ? EVENT_CARD_CATEGORIES : [...EVENT_CARD_CATEGORIES, { id: event.category, label: event.category }]).map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${textId}-description`} className="block text-xs font-medium text-slate-700">
                Description (optional)
              </label>
              <textarea id={`${textId}-description`} className={fieldClass} rows={3} value={event.description} disabled={sending} onChange={(e) => editEvent({ description: e.target.value })} />
              <p className={`mt-1 text-xs ${event.description.length > EVENT_CARD_DESCRIPTION_MAX ? "font-medium text-slate-900" : "text-slate-500"}`}>
                {event.description.length} of {EVENT_CARD_DESCRIPTION_MAX} characters.
              </p>
            </div>
            <p className="text-xs text-slate-500">{words.help}</p>
          </div>
        ) : (
          <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-800">{proposal.text}</p>
        )
      ) : isFlyers && proposal.flyers ? (
        <div className="mt-2">
          <p className="text-sm text-slate-800">
            {proposal.flyers.orientations.length === 1 ? (proposal.flyers.orientations[0] === "landscape" ? "Landscape" : "Portrait") : "Portrait and landscape"} for {proposal.flyers.events.length}{" "}
            {proposal.flyers.events.length === 1 ? "event" : "events"} ({proposal.flyers.events.length * Math.max(1, proposal.flyers.orientations.length)} pictures):
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-800">
            {proposal.flyers.events.map((entry) => (
              <li key={`${entry.title}-${entry.startAt}`}>
                {entry.title}
                {flyerDay(entry.startAt) ? <span className="text-slate-500"> · {flyerDay(entry.startAt)}</span> : null}
              </li>
            ))}
          </ul>
          {open ? <p className="mt-2 text-xs text-slate-500">{words.help}</p> : null}
        </div>
      ) : open ? (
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

      {open && needsPin && !proposal.connected ? (
        <p className="mt-2 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700">
          {isPost
            ? "Discord isn't connected, so this can't be posted yet."
            : isEvent
              ? "Shopify isn't connected for this store, so this can't be added to the calendar yet."
              : "The picture service isn't set up, so flyers can't be made here yet. Use the Events tab."}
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
          {needsPin ? (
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
