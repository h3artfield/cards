import { useBracketCheck } from "../ProfessorDeckBracketPanel";
import type { Piece, Plan } from "@/lib/professor-deck-editor/workshop";
import type { summarizeBracket } from "./bracket-summary";

export function BracketChange({
  slug,
  cards,
  plans,
  before,
  goal,
}: {
  slug: string;
  cards: Piece[];
  plans: Plan[];
  before: ReturnType<typeof summarizeBracket>;
  goal: number;
}) {
  const next = plans.reduce((list, p) => [...list.filter((c) => c.key !== p.out?.key), p.add], cards);
  const leaders = next.filter((c) => c.isCommander);
  const check = useBracketCheck({
    storeSlug: slug,
    commanderName: leaders[0]?.name ?? "",
    partnerName: leaders[1]?.name,
    cards: next.filter((c) => !c.isCommander).map((c) => ({ name: c.name, copies: c.quantity })),
  });
  const result = check.reply?.result;
  const after = result?.bracket.assignedBracket;
  const flags = result?.bracket.determiningSignals.map((s) => s.label).join(", ");
  if (!check.valid || check.count !== 100) return <p>Complete the list to check this change.</p>;
  if (!check.reply) return <p role="status">Estimating bracket impact… You can still edit the deck.</p>;
  if (!after)
    return (
      <p role="alert">
        Bracket comparison unavailable.{" "}
        <button type="button" className="pw-chip" onClick={check.retry}>
          Retry
        </button>
      </p>
    );
  const tentative =
    result?.provisional || result?.unresolved.length || before.label.startsWith("Provisional");
  return (
    <p className={after > goal ? "pw-flag" : "dr-comparison"} role="status">
      <b>
        {tentative ? "Provisional" : "Estimated"} minimum bracket ·{" "}
        {before.number ? before.number + " → " : ""}
        {after}
      </b>
      {after > goal ? " · Above your Bracket " + goal + " goal." : ""}{" "}
      {flags ? "Based on " + flags + "." : ""}
      {tentative ? " Some card or combo evidence is missing." : ""}
    </p>
  );
}
