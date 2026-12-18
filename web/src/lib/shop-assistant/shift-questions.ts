/** Explicit shortcuts shared by search and chat. Never infer an action from arbitrary text. */
export const SHIFT_QUESTIONS = {
  shift_brief: { label: "Shift briefing", question: "What needs attention today?" },
  shift_restock: { label: "What should we restock?", question: "What should we restock?" },
  shift_orders: { label: "Which orders stopped?", question: "Show stopped buybacks" },
  shift_moves: { label: "What needs moving?", question: "Show suggested shelf moves" },
  shift_slow: { label: "What has sat for 60 days?", question: "Show stock idle for 60 days" },
} as const;

export type ShiftQuestion = keyof typeof SHIFT_QUESTIONS;

function normalize(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[?.!]+$/, "");
}

export function shiftQuestion(text: string): ShiftQuestion | null {
  const q = normalize(text)
    .replace(/^(?:please |(?:can|could|would) you (?:please )?)/, "")
    .replace(/(?:,? please)$/, "");
  // Whole requests only. A time qualifier, named card or a second intent must not be dropped.
  if (
    /^(?:what|which (?:cards|items|listings)) (?:should (?:we|i)|do (?:we|i) need to) (?:restock|reorder)(?: (?:first|today|this week))?$/.test(
      q,
    ) ||
    /^(?:what|which (?:items|cards)) (?:needs? restocking|is running low|are running low)$/.test(q) ||
    /^(?:(?:show|give) (?:me )?(?:the |a )?)?(?:restock|reorder) (?:review|list|priorities|report)$/.test(
      q,
    ) ||
    /^(?:compare (?:the )?(?:last two weeks of sales|sales for the last two weeks)|what sold more than we have left)$/.test(
      q,
    )
  )
    return "shift_restock";
  if (
    /^(?:(?:give|show) (?:me )?(?:a |the |my )?)?(?:daily|morning|opening|shift) (?:brief|briefing|priorities|checklist)$/.test(
      q,
    ) ||
    /^(?:what (?:should (?:we|i) (?:tackle|do|prioritize|focus on)(?: first| today| this shift)|needs (?:my |our )?attention(?: first| today| this shift)?)|how should i start my shift)$/.test(
      q,
    )
  )
    return "shift_brief";
  if (/^which (?:buybacks|orders) (?:are stuck|stopped)$/.test(q)) return "shift_orders";
  if (q === "what needs moving") return "shift_moves";
  if (q === "what has sat for 60 days") return "shift_slow";
  return (
    (Object.keys(SHIFT_QUESTIONS) as ShiftQuestion[]).find(
      (key) => normalize(SHIFT_QUESTIONS[key].question) === q,
    ) ?? null
  );
}
