export const personalPrints =
  /\b(?:own|owned|have in my|do i have|i (?:already |currently )?have|i (?:don['’]?t|do not|won['’]?t) have|i lack|i['’]?m missing|binder|collection|mine|not owned|unowned)\b/i;
export const storePrints = /\b(?:stores?|shops?|shelf|stock|sell|carry|available here|in hand)\b/i;
export const deckPrints = /\b(?:deck|list|library|mainboard)\b/i;
export const aggregatePrints =
  /\b(?:any (?:cards?|printings?)|which cards?|what cards?|cards? (?:in|from) (?:my|this|the)|entire deck|whole deck|deck[- ]wide)\b/i;
type Edition = { id?: string; set?: string; number?: string; quantity: number };
export function editionList(
  groups: { name: string; stock: Edition[]; owned?: Edition[] }[],
  multiple: boolean,
) {
  const result: string[] = [];
  let uncertain = 0;
  for (const { name, stock, owned } of groups) {
    const known = new Map<string, Set<string>>();
    for (const copy of stock) {
      if (!copy.set || !copy.number) {
        uncertain++;
        continue;
      }
      const label = copy.set.trim().toUpperCase() + " #" + copy.number.trim().toUpperCase();
      const ids = known.get(label) ?? new Set<string>();
      if (copy.id) ids.add(copy.id);
      known.set(label, ids);
    }
    if (known.size < (multiple ? 2 : 1)) continue;
    const labels = [...known]
      .filter(([, ids]) => {
        if (!owned) return true;
        if (owned.some((c) => !c.id) || !ids.size) {
          uncertain++;
          return false;
        }
        return !owned.some((c) => c.id && ids.has(c.id));
      })
      .map(([label]) => label);
    if (!labels.length) continue;
    result.push(
      name +
        " · " +
        known.size +
        " printing" +
        (known.size === 1 ? "" : "s") +
        " in stock" +
        (owned ? ". Missing from binder" : "") +
        " — " +
        labels.slice(0, 6).join(", ") +
        (labels.length > 6 ? " +" + (labels.length - 6) + " more" : ""),
    );
  }
  return (
    (result.length
      ? result.length +
        " deck card" +
        (result.length === 1 ? "" : "s") +
        " matched. " +
        result.slice(0, 12).join(". ") +
        (result.length > 12 ? ". Plus " + (result.length - 12) + " more" : "") +
        "."
      : "I couldn’t confirm " +
        (multiple ? "multiple store printings" : "available store printings") +
        (groups.some((g) => g.owned) ? " missing from your binder" : "") +
        " for these deck cards.") +
    " Counts use set and collector number. Copies and finishes don’t count twice." +
    (uncertain ? " Some printing details were unavailable and excluded." : "")
  );
}
