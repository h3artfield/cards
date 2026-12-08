/**
 * How well a swap fits the deck in front of you.
 *
 * Play rate says a card is popular. This says whether the mana, the colors,
 * and the text still make sense after the swap. Higher is a better fit.
 */

export type DeckFitCardV1 = {
  oracleId: string;
  name: string;
  manaValue: number;
  manaCost?: string;
  typeLine: string;
  types: string[];
  subtypes: string[];
  colorIdentity: string[];
  derivedRoles: string[];
  oracleText: string;
};

export type DeckFitScoreV1 = {
  score: number;
  notes: string[];
};

const COLORS = ["W", "U", "B", "R", "G"] as const;

function pips(cost: string | undefined): Record<string, number> {
  const counts: Record<string, number> = {};
  if (!cost) return counts;
  for (const match of cost.matchAll(/\{([^}]+)\}/g)) {
    const symbol = match[1]!.toUpperCase();
    for (const color of COLORS) {
      if (symbol.includes(color)) counts[color] = (counts[color] ?? 0) + 1;
    }
  }
  return counts;
}

function isLand(card: DeckFitCardV1): boolean {
  return card.types.includes("Land") || /\bland\b/i.test(card.typeLine);
}

function sourcesOf(deck: readonly DeckFitCardV1[], color: string): number {
  let count = 0;
  for (const card of deck) {
    if (!isLand(card)) continue;
    const name = card.name.toLowerCase();
    const basic =
      (color === "W" && name === "plains") ||
      (color === "U" && name === "island") ||
      (color === "B" && name === "swamp") ||
      (color === "R" && name === "mountain") ||
      (color === "G" && name === "forest");
    if (basic || card.colorIdentity.includes(color)) count += 1;
  }
  return count;
}

function draws(card: DeckFitCardV1): boolean {
  return (
    card.derivedRoles.some((role) => /draw/i.test(role)) ||
    /draw (a|two|three|x|cards)/i.test(card.oracleText)
  );
}

export function scoreDeckFitV1(args: {
  outgoing: DeckFitCardV1;
  incoming: DeckFitCardV1;
  deck: readonly DeckFitCardV1[];
  playRate: number | null;
  synergy: number | null;
  inclusion: number | null;
}): DeckFitScoreV1 {
  const notes: string[] = [];
  let score = 0;
  const rest = args.deck.filter((card) => card.oracleId !== args.outgoing.oracleId);

  const outMv = args.outgoing.manaValue;
  const inMv = args.incoming.manaValue;
  const atIncoming = rest.filter((card) => card.manaValue === inMv).length;
  if (inMv !== outMv) {
    const jump = Math.abs(inMv - outMv);
    if (jump >= 2) score -= jump * 4;
    if (atIncoming >= 12) score -= 6;
    notes.push(
      `Mana value ${outMv} to ${inMv}${atIncoming >= 12 ? `, and the deck already has ${atIncoming} cards at ${inMv}` : ""}.`,
    );
  } else if (atIncoming >= 14) {
    score -= 3;
    notes.push(`The deck already has ${atIncoming} cards at mana value ${inMv}.`);
  }

  const pipCounts = pips(args.incoming.manaCost);
  for (const [color, count] of Object.entries(pipCounts)) {
    if (count < 2) continue;
    const sources = sourcesOf(rest, color);
    if (sources < 8) {
      score -= (count - 1) * 5;
      notes.push(`${count} ${color} pips, and this list has ${sources} sources of that color.`);
    }
  }

  const roleCounts = new Map<string, number>();
  for (const card of rest) {
    for (const role of card.derivedRoles) roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1);
  }
  const shared = args.incoming.derivedRoles.filter((role) => args.outgoing.derivedRoles.includes(role));
  const incomingHeavy = args.incoming.derivedRoles.find((role) => (roleCounts.get(role) ?? 0) >= 10);
  if (shared.length > 0) {
    score += 8;
    notes.push(`Still does ${shared.slice(0, 2).join(" and ").replace(/_/g, " ")}.`);
  }
  if (incomingHeavy && !args.outgoing.derivedRoles.includes(incomingHeavy)) {
    score -= 6;
    notes.push(
      `The deck already has ${roleCounts.get(incomingHeavy)} cards doing ${incomingHeavy.replace(/_/g, " ")}.`,
    );
  }

  const drawCount = rest.filter(draws).length;
  if (/no maximum hand size/i.test(args.incoming.oracleText) && drawCount < 6) {
    score -= 14;
    notes.push(
      `No maximum hand size does nothing here. This deck has ${drawCount} card${drawCount === 1 ? "" : "s"} that draw.`,
    );
  }
  const graveCount = rest.filter((card) => /mill|discard|graveyard/i.test(card.oracleText)).length;
  if (/your graveyard/i.test(args.incoming.oracleText) && graveCount < 6) {
    score -= 8;
    notes.push("This card wants a graveyard, and the deck barely fills one.");
  }
  const spellCount = rest.filter((card) => card.types.includes("Instant") || card.types.includes("Sorcery")).length;
  if (/instant or sorcery/i.test(args.incoming.oracleText) && spellCount < 8) {
    score -= 8;
    notes.push(`This pays off instants and sorceries, and the deck has ${spellCount}.`);
  }

  const incomingInstant = args.incoming.types.includes("Instant");
  const outgoingInstant = args.outgoing.types.includes("Instant");
  if (incomingInstant && !outgoingInstant) {
    score += 3;
    notes.push("It can be cast on an opponent's turn.");
  }

  if (args.synergy != null && args.synergy > 0) {
    score += Math.min(12, args.synergy * 20);
    notes.push("People play this with this commander.");
  } else if (args.inclusion != null && args.inclusion >= 0.2) {
    score += 4;
  }

  if (args.playRate != null && args.playRate > 0) {
    score += Math.min(6, args.playRate * 8);
  }

  return { score, notes: notes.slice(0, 4) };
}
