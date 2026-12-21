import { winningLines } from "./finishes";
import { observed } from "./observed";
import { bridges, profile, relayStories, type Story } from "./compositions";
import { expertLines } from "./expert-lines";
import type { DeckLink, DeckMapCard } from "./deck-links";
import { playLineCopy } from "./relationship-tour";
export function stories(
  cards: DeckMapCard[],
  links: DeckLink[],
  pairs: string[][] | null,
  leaders: string[] = [],
  archive: {
    a: string;
    b: string;
    seen: number;
    expected: number;
    repeated: number;
    testExpected: number;
  }[] = [],
): Story[] {
  const names = new Set(cards.map((c) => c.name));
  const available = (s: string[]) => s.length > 0 && s.every((n) => names.has(n));
  const lines: Story[] = expertLines
    .filter((s) => available(s.names))
    .map((s) => ({ ...s, source: "Table line" }));
  const paths = relayStories(cards, leaders);
  const loops: Story[] = (pairs ?? []).filter(available).map((names) => ({
    names,
    source: "Spellbook",
    title: "Check a possible two-card finish",
    steps: names.map((name, i) =>
      i === 0
        ? "Check the setup for " + name + " and its partner."
        : "Verify the loop’s costs and timing with " + name + " before counting it as a win.",
    ),
    caveat: "A match in the local combo index does not establish that its prerequisites are in play.",
  }));
  const forks: Story[] = [];
  for (const card of [...cards].sort(
    (a, b) => Number(leaders.includes(b.name)) - Number(leaders.includes(a.name)),
  )) {
    const possible = links.filter((l) => l.from === card.name && l.strength >= 0.83);
    const a = possible[0],
      b = a && possible.find((l) => l.reason !== a.reason && l.to !== a.to);
    if (!a || !b) continue;
    forks.push({
      source: "Interaction",
      names: [a.to, card.name, b.to],
      title: "Two uses for " + card.name,
      steps: [
        a.reason + ". Read the condition on " + a.to + ".",
        "Look at " + card.name + " as the shared enabler. Check each cost separately.",
        b.reason + ". Compare the return from " + b.to + " before spending the resource.",
      ],
      caveat: "Two possible uses, not a required sequence. You cannot spend the same resource twice.",
    });
  }
  const backed = archive
    .flatMap((e): Story[] => {
      const link = links.find(
        (l) => l.strength >= 0.83 && ((l.from === e.a && l.to === e.b) || (l.from === e.b && l.to === e.a)),
      );
      if (!link || !available([e.a, e.b])) return [];
      return [
        {
          source: "Archive + rules",
          names: [link.from, link.to],
          title: link.reason,
          steps: [
            link.from +
              " and " +
              link.to +
              " appeared together in " +
              e.seen +
              " public lists. Matching only commander colors predicted " +
              e.expected +
              ".",
            "In a separate sample they appeared together " +
              e.repeated +
              " times against " +
              e.testExpected +
              " expected. Check the trigger or cost on " +
              link.to +
              ".",
          ],
          caveat:
            "Shared archetypes and popularity can explain this pattern. This pairing has rules-text support but no implied win rate.",
        },
      ];
    })
    .slice(0, 2);
  const used = new Set<string>();
  const direct = links
    .filter((l) => !used.has(l.reason) && used.add(l.reason))
    .slice(0, 4)
    .map((l): Story => ({
      source: "Interaction",
      names: [l.from, l.to],
      title: l.reason,
      steps: [
        playLineCopy({ names: [l.from, l.to], title: l.reason, steps: [], caveat: "", source: "Interaction" }, cards),
        l.to + " is the card that uses what " + l.from + " makes.",
      ],
      caveat: "Inferred from the card text. Check costs, timing, and targets.",
    }));
  return [
    ...winningLines(cards, leaders),
    ...observed.filter((s) => available(s.names)),
    ...lines,
    ...paths.slice(0, 2),
    ...backed,
    ...paths.slice(2, 3),
    ...loops.slice(0, 3),
    ...forks.slice(0, 4),
    ...paths.slice(3),
    ...direct,
  ];
}
export function discoveries(cards: DeckMapCard[], options: DeckMapCard[]) {
  const profiles = cards.map(profile);
  return options.flatMap((add) =>
    bridges(profiles, profile(add)).map((route) => ({
      add: add.name,
      ...route,
    })),
  );
}
