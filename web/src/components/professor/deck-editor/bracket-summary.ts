import { type CommanderBracketRubricResult } from "@/lib/commander-bracket-rubric/v1/types";

type State = {
  count: number;
  current: boolean;
  legal: boolean;
  alert: boolean;
  failed: boolean;
  provisional?: boolean;
  unresolved?: string[];
  bracket?: CommanderBracketRubricResult;
};
export function summarizeBracket({
  count,
  current,
  legal,
  alert,
  failed,
  provisional,
  unresolved,
  bracket,
}: State) {
  function pending(title: string, detail: string) {
    return { number: null, label: "Commander bracket", title, detail, description: detail };
  }
  if (count !== 100) {
    const n = Math.abs(100 - count);
    return pending(
      "Incomplete list",
      (count < 100 ? "Add " : "Remove ") + n + " card" + (n === 1 ? "" : "s") + " to check your bracket.",
    );
  }
  if (!current) return pending("Updating…", "Waiting for the latest deck changes.");
  if (!legal || alert)
    return pending(
      "Review needed",
      alert ? "Check the ban notice before playing." : "Resolve the legality warnings first.",
    );
  if (failed) return pending("Unavailable", "Open Bracket to retry the check.");
  if (!bracket) return pending("Checking…", "Checking the current cards and combo evidence.");
  const number = bracket.assignedBracket;
  const title = bracket.assignedBracketName;
  const partial = provisional || !!unresolved?.length;
  const reasons = bracket.determiningSignals.map((s) => s.label);
  const cards = [...new Set(bracket.determiningSignals.flatMap((s) => s.evidence.map((c) => c.name)))];
  const detail = unresolved?.length
    ? "Unmatched cards include " + unresolved.slice(0, 2).join(", ") + "."
    : reasons.length
      ? reasons.join(" and ") +
        (cards.length
          ? " · " +
            cards.slice(0, 3).join(", ") +
            (cards.length > 3 ? " and " + (cards.length - 3) + " more" : "")
          : "")
      : number === 1
        ? "Declared theme-first intent."
        : "No detected card signal raises the baseline.";
  const label = partial ? "Provisional bracket" : "Estimated bracket";
  const description =
    label +
    " " +
    number +
    " · " +
    title +
    ". " +
    detail +
    (partial ? " Some evidence is unavailable." : "") +
    " This is a minimum. Discuss pace and intent with the table.";
  return { number, title, detail, label, description };
}
