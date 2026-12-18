import type { ThemeCard } from "./retheme";

// A narrow counterfactual, not a general game simulator. Resolve a triggered
// nontoken copy before any simultaneous damage. The entering permanent is
// already present when checking who saw the event. Ignore unrelated abilities.
// Never infer triggers from card names or from the deck's creature counts.
export function entryEvents(cards: ThemeCard[]) {
  const copy = /(?:^|\n)Whenever (?:another |a )nontoken (\w+) you control enters, create a token that's a copy of it(, except the token isn't legendary)?\.(?:\n|$)/i;
  const damage = /(?:^|\n)Whenever (this creature or another |a )(\w+) you control enters, it deals X damage to any target, where X is the number of (\w+) you control\.(?:\n|$)/i;
  const subtype = (card: ThemeCard, kind: string) =>
    !!card.types.split("—")[1]?.trim().toLowerCase().split(/\s+/).includes(kind.toLowerCase());
  const observers = cards.flatMap(card => {
    const m = card.text.match(damage);
    if (!m || m[2].toLowerCase()+"s" !== m[3].toLowerCase()) return [];
    return [{card, kind:m[2].toLowerCase()}];
  });
  if (!observers.length) return;
  const cases = cards.flatMap(source => {
    const trigger = source.text.match(copy);
    if (!trigger) return [];
    const kind = trigger[1];
    const group = observers.filter(o => o.kind===kind.toLowerCase()).map(o=>o.card);
    const incoming = group.filter(c=>subtype(c,kind) && (!/\bLegendary\b/i.test(c.types) || !!trigger[2]));
    const existing = group.filter(c=>!/\bCreature\b/i.test(c.types));
    if (!incoming.length && !existing.length) return [];
    const scenarios: (ThemeCard | undefined)[] = [...incoming];
    if (existing.length) scenarios.push(undefined);
    return scenarios.map(entrant => {
      const watchers = existing.map(c=>c.name);
      const events = [];
      for (const entry of ["original","copy"]) {
        if (entrant) watchers.push(entrant.name+" ("+entry+")");
        events.push({entry, damageSource:entry, observedBy:[...watchers]});
      }
      const triggers = events.reduce((n,event)=>n+event.observedBy.length,0);
      const initial = Number(subtype(source,kind));
      return {
        kind,
        startsWith:[source.name,...existing.map(c=>c.name)],
        initialMatchingCreatures:initial,
        entering:entrant?.name ?? "ordinary nontoken "+kind+" with no relevant abilities",
        events, triggers, damagePerTrigger:initial+2, totalDamage:triggers*(initial+2),
      };
    });
  });
  return cases.length ? {
    assumptions:"Only the listed sources apply. Put initial damage triggers on the stack first, then the copy trigger on top. Resolve the copy before any damage. No responses, other matching permanents, replacements or damage modifiers. Each entering creature deals its own damage.",
    cases:cases.slice(0,4),
  } : undefined;
}

// Emit facts from the chosen scenario itself. The language model decides
// relevance and strategic implications, never the numeric result.
export function renderEntryCase(s: NonNullable<ReturnType<typeof entryEvents>>["cases"][number]) {
  const [first, second] = s.events;
  const observers = new Map<string,number>();
  for(const event of s.events) for(const observer of event.observedBy) {
    const title = observer.replace(/ \((?:original|copy)\)$/, "");
    observers.set(title,(observers.get(title)??0)+1);
  }
  const breakdown=[...observers].map(([name,n])=>name+" × "+n).join(" + ");
  const damage = (index:number)=>s.events[index].observedBy.length*s.damagePerTrigger;
  return [
    "With "+s.startsWith.join(" and ")+" in play, let "+s.entering+" enter. Assume no other relevant effects or responses.",
    "Put the "+first.observedBy.length+" original damage trigger"+(first.observedBy.length===1?"":"s")+" on the stack first, then the copy trigger on top. Resolve the copy first. Its entry adds "+second.observedBy.length+" damage trigger"+(second.observedBy.length===1?"":"s")+".",
    breakdown+". All "+s.triggers+" damage triggers count "+s.damagePerTrigger+" "+s.kind+"s as they resolve. The token deals "+damage(1)+" and the original deals "+damage(0)+" for "+s.totalDamage+" total damage. Choose a legal target for each trigger as it goes on the stack."
  ].join(" ");
}
