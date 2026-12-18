import type { Piece } from "./workshop";

// Conservative, text-only screen for fixed exchanges. A permanent that stays in
// play can draw one and leave a body or be activated repeatedly. A spent spell,
// a discarded card and a permanent sacrificed to its own ability each cost one.
// Null means no known limit, not a guarantee that a conditional draw resolves.
const amounts: Record<string, number> = {
  a: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
};
const amount = (s: string) => amounts[s.toLowerCase()] ?? Number(s);
const discarded = /\bdiscard (?:up to )?(a|one|two|three|four|five|six|seven|\d+) cards?\b/i;
const draw = /\bdraw (a|one|two|three|four|five|six|seven|\d+) cards?\b/gi;
const exile =
  /\bexile the top card of your library\b.*\b(?:may|can) (?:play|cast) (?:it|that card|the exiled card)\b/i;

export function drawLimit(c: Piece): string | null {
  const text = c.oracleText.replace(/\([^()]*\)/g, "");
  const spell = /\b(?:Instant|Sorcery)\b/i.test(c.typeLine.split("//")[0]);
  const extra = text.match(/as an additional cost to cast [^.\n]*\bdiscard (a|one|two|three|\d+) cards?\b/i);
  // One printed draw can happen many times off the same card.
  if (spell && /choose the same mode more than once|copy this spell for each/i.test(text)) return null;
  let limitation: string | null = null;
  for (const ability of text.split("\n")) {
    const line = ability.replace(
      /\b(?:its controller|that player|they|each opponent|your opponents) (?:may )?draw (?:up to )?(?:a|one|two|three|four|\d+) cards?\b/gi,
      "",
    );
    if (
      /\bdraw (?:X cards|cards equal|(?:a|one|two|\d+) cards? for each|up to|an additional card)/i.test(line)
    ) {
      if (!/number of cards discarded this way/i.test(line)) return null;
      limitation = "Drawing back the number discarded filters your hand without adding cards.";
      continue;
    }
    if (/discard [^.]*draw that many cards/i.test(line)) {
      limitation = "Drawing back the number discarded filters your hand without adding cards.";
      continue;
    }
    const draws = Array.from(line.matchAll(draw), (m) => amount(m[1]));
    const temporary = exile.test(line);
    if (!draws.length && !temporary) continue;
    // Do not convert a scalable, optional or separate source into a fixed loss.
    if (/discard [^.]*unless|instead draw|\bfor each [^.\n]*\bdraw\b/i.test(line)) return null;
    const repeatable = /whenever [^.\n]*\bdraw\b/i.test(line);
    const received = draws.reduce((n, x) => n + x, 0) + Number(temporary);
    const discard = line
      .replace(/\b(?:they|opponents?|that player|target player) (?:may )?discard /gi, "")
      .match(discarded);
    const discardCount = discard ? amount(discard[1]) : extra ? amount(extra[1]) : 0;
    const putBack = line.match(
      /\bput (a|one|two|three|four|\d+) cards? from your hand (?:on (?:top|the bottom) of|into) your library/i,
    );
    const returned = putBack ? amount(putBack[1]) : 0;
    const own = c.name.split(" // ")[0];
    const self =
      /sacrifice this (?:artifact|creature|permanent|enchantment|land)\b/i.test(line) ||
      (!!own && line.toLowerCase().includes("sacrifice " + own.toLowerCase() + ":"));
    if (received > discardCount + returned + Number((spell && !repeatable) || self)) return null;
    if (temporary && discardCount)
      limitation = "Discarding one card only gives access to one exiled card. You still have to play it.";
    else if (returned)
      limitation = "Putting cards back on the library and spending the spell leaves no net extra card.";
    else if (discardCount)
      limitation =
        discardCount >= received
          ? "The listed discard offsets the draw. This filters your hand without adding cards."
          : "The extra draw replaces the discard cost. After spending the spell, hand size does not grow.";
    else if (self) limitation = "Sacrificing the permanent to draw one replaces it and ends the ability.";
    else if (temporary) limitation = "Spending a spell to access one exiled card adds no extra card.";
    else
      limitation = "Drawing one replaces the spell. It can improve selection without increasing hand size.";
  }
  return limitation;
}

export function drawSetup(card: Piece) {
  const text = card.oracleText;
  if (/each player discards (?:their|his or her) hand[^.\n]*draws/i.test(text))
    return "Everyone discards their hand and draws again. You can lose a key piece or refill an opponent who was nearly empty.";
  if (/each player (?:shuffles|puts)[^\n]*hand[^\n]*draws/i.test(text))
    return "This resets hands for everyone. It can refill opponents or cost you a card you wanted to keep.";
  if (/each player draws|each player may draw/i.test(text))
    return "Opponents can draw too. Compare your gain with the resources you give the rest of the table.";
  if (/whenever [^.\n]*deals combat damage[^.\n]*draw/i.test(text))
    return "You need combat damage to connect before you draw. A blocker or removal can stop this line.";
  if (/activate only if you created a token this turn/i.test(text))
    return "This needs a token you created on that same turn. The mana check does not verify token production.";
  if (/activate only if|activate only during/i.test(text) && /draw a card/i.test(text))
    return "The draw ability has an activation restriction. Check its timing and requirements before relying on it.";
  if (/\bIII\s*—[^\n]*exile the top[^.]*opponent.s library/i.test(text))
    return "Chapter III gives temporary access to an opponent’s cards two chapters later. The first two chapters give no immediate draw.";
  if (/exile the top [^.]*opponent.s library/i.test(text))
    return "The exiled cards come from an opponent’s library. Their usefulness and your ability to play them are uncertain.";
  if (
    /\b(?:II|III|IV)\s*—[^\n]*(?:draw |exile the top)/i.test(text) &&
    !/\bI\s*—[^\n]*(?:draw |exile the top)/i.test(text)
  )
    return "The cards arrive in a later chapter. Paying for this Saga does not make those cards available immediately.";
  return null;
}
