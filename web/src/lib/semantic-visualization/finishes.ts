import { replayFinishes } from "./replay-finishes";
import type { Story } from "./compositions";
import { finishesA } from "./finishes-a";
import { finishesB } from "./finishes-b";
import { finishesC } from "./finishes-c";

const patterns = [...replayFinishes, ...finishesA, ...finishesB, ...finishesC];
const cleanup = new Set([...finishesA, ...finishesB, ...finishesC].filter(p => p.cleanup).map(p => p.title));
const replays = new Set(replayFinishes.map(p => p.title));
const key = (name: string) => name.trim().toLowerCase().replaceAll("’", "'");

// Match a complete package. Keep the original labels so the graph focuses the
// right nodes even for split cards or imports with different punctuation.
export function winningLines(cards: readonly { name: string }[], leaders: readonly string[] = []): Story[] {
  const names = new Map(cards.map(c => [key(c.name), c.name]));
  const commanders = new Set(leaders.map(key));
  const usesLeader = (story: Story) => Number(story.names.some(n => commanders.has(key(n))));
  const priority = (story: Story) =>
    (replays.has(story.title) ? 4 : 0) + usesLeader(story) - (cleanup.has(story.title) ? 2 : 0);
  return patterns.filter(p => p.names.every(n => names.has(key(n))) &&
    (!p.commander || commanders.has(key(p.commander))))
    .map((p): Story => ({ ...p, names: p.names.map(n => names.get(key(n))!), source: "Win line" }))
    .sort((a,b) => priority(b) - priority(a));
}

// Show the missing piece only to the planner. The map should never advertise
// an unowned or absent card as a playable finish in the current list.
export function oneCardFinishes(cards: readonly { name: string }[], leaders: readonly string[]) {
  const have = new Set(cards.map(c => key(c.name)));
  const commanders = new Set(leaders.map(key));
  const options = new Map<string, (typeof patterns)[number]>();
  for (const pattern of patterns) {
    if (pattern.commander && !commanders.has(key(pattern.commander))) continue;
    const missing = pattern.names.filter(n => !have.has(key(n)));
    if (missing.length === 1 && !options.has(missing[0])) options.set(missing[0], pattern);
  }
  return options;
}
