import { manaFits, isLand, sampleSize } from "./experiments";
import { matchedHands } from "./matched-hands";
import type { Piece, Plan } from "./workshop";

// Check the actual order for a simple two-permanent engine. Do not count
// prospective token copies, buffs, lands used as spells or unmodeled ramp.
export function triggerAccess(cards: Piece[], plan: Plan, turn: number) {
  const text = plan.add.oracleText;
  const magecraft = /whenever you cast (?:or copy )?an instant or sorcery spell, draw/i.test(text);
  const commander = /commander creatures you own have [^\n]*enters[^\n]*draw/i.test(text);
  const threshold = text.match(
    /whenever (?:another |a )?creature you control with power (\d+) or greater enters[^.\n]*draw/i,
  );
  const type = text.match(
    /whenever (?:another |an? )?([a-z]+) you control enters[^.\n]*(?:draw|put a [a-z]+ counter)/i,
  )?.[1];
  if (!commander && !threshold && !type && !magecraft) return;
  const eligible = cards.filter(
    (c) =>
      c.key !== plan.out?.key &&
      !isLand(c) &&
      (magecraft
        ? /\b(?:Instant|Sorcery)\b/.test(c.typeLine)
        : commander
          ? c.isCommander && /\bCreature\b/.test(c.typeLine)
          : threshold
            ? /\bCreature\b/.test(c.typeLine) && c.power != null && c.power >= +threshold[1]
            : c.typeLine
                .toLowerCase()
                .split(/[^a-z]+/)
                .includes(type!.toLowerCase())),
  );
  const supports = new Set(eligible);
  const leaders = eligible.filter((c) => c.isCommander);
  let ready = 0,
    paired = 0;
  const uses = new Map<string, number>();
  for (let seed = 17; seed < 17 + sampleSize; seed++) {
    const hand = matchedHands(cards, [plan], seed)
      .slice(0, 7 + turn)
      .map((x) => x.next);
    const index = hand.indexOf(plan.add);
    if (index === -1) continue;
    const lands = hand.filter(isLand);
    if (!manaFits(plan.add, lands, turn)) continue;
    ready++;
    const next = [...hand.filter((c) => supports.has(c)), ...leaders].filter((c) => manaFits(c, lands, turn));
    const early =
      turn > 1 && index < 6 + turn && manaFits(plan.add, hand.slice(0, -1).filter(isLand), turn - 1);
    const triggers = next.filter(
      (c) =>
        early ||
        manaFits(
          {
            ...plan.add,
            mv: (c.mv ?? 99) + (plan.add.mv ?? 99),
            manaCost: plan.add.manaCost?.split("//")[0] + (c.manaCost?.split("//")[0] ?? ""),
          },
          lands,
          turn,
        ),
    );
    if (triggers.length) paired++;
    for (const name of new Set(triggers.map((c) => c.name))) uses.set(name, (uses.get(name) ?? 0) + 1);
  }
  const example = [...uses].sort((a, b) => b[1] - a[1])[0]?.[0];
  const label = magecraft
    ? "an instant or sorcery"
    : commander
      ? "your commander"
      : threshold
        ? "a power " + threshold[1] + "+ creature"
        : "a " + type;
  const proof = ready
    ? "Of " +
      ready +
      " deals with mana for " +
      plan.add.name +
      ", " +
      paired +
      " also supported casting " +
      label +
      " afterward by turn " +
      turn +
      (example ? " (for example, " + example + ")" : "") +
      "."
    : "No deals paid for this engine by turn " + turn + ".";
  return {
    ready,
    paired,
    proof: proof + " Land mana only. This checks the casting sequence, not a resolved trigger.",
  };
}
