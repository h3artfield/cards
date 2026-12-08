"use client";

import type { DeckEditOpV1 } from "@/lib/professor-deck-editor/ops-v1";
import type { DeckChangeLogEntryV1 } from "@/lib/professor-deck-editor/types-v1";

function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function DeckChangeLogV1({
  entries,
  disabled,
  onReplay,
}: {
  entries: readonly DeckChangeLogEntryV1[];
  disabled: boolean;
  onReplay: (ops: DeckEditOpV1[]) => void;
}) {
  const rows = [...entries].reverse();
  return (
    <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-[var(--mtg-stone-border)] bg-black/25">
      {rows.length === 0 ? (
        <p className="px-3 py-2 text-[12px] text-neutral-400">
          No changes yet. Edits you make to this deck show up here.
        </p>
      ) : (
        <ul>
          {rows.map((entry) => (
            <li
              key={entry.id}
              className="flex items-center justify-between gap-3 border-b border-white/5 px-3 py-2 last:border-b-0"
            >
              <p className="min-w-0 text-[12px] leading-snug text-neutral-200">
                <span className="text-neutral-500">{when(entry.at)}</span>
                {when(entry.at) ? " · " : null}
                {entry.summary}
              </p>
              {entry.actionLabel && entry.undo.length > 0 ? (
                <button
                  type="button"
                  className="deck-toolbar-chip shrink-0"
                  disabled={disabled}
                  onClick={() => onReplay(entry.undo as DeckEditOpV1[])}
                >
                  {entry.actionLabel}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
