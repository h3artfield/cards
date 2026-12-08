const MANA = new Set(["W", "U", "B", "R", "G"]);

/** WUBRG colors only, in the order they were given, with duplicates dropped. */
export function cardManaColors(colors: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of colors ?? []) {
    const color = raw.trim().toUpperCase();
    if (!MANA.has(color) || seen.has(color)) continue;
    seen.add(color);
    out.push(color);
  }
  return out;
}

/**
 * A commander can play the card when every color on the card is in the
 * commander's identity. Extra commander colors are allowed. A colorless card
 * fits any commander; a colorless commander only fits colorless cards.
 */
export function commanderCanIncludeCard(
  commanderIdentity: readonly string[] | undefined,
  cardColors: readonly string[] | undefined,
): boolean {
  const need = cardManaColors(cardColors);
  if (!need.length) return true;
  const have = new Set(cardManaColors(commanderIdentity));
  return need.every((color) => have.has(color));
}
