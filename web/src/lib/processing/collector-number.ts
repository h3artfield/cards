/** Reject HP values mistaken for collector numbers (e.g. "340" on a VMAX). */
export function normalizeCollectorNumber(
  cardNumber: string | null | undefined,
  category?: string,
): string | undefined {
  if (!cardNumber?.trim()) return undefined;
  const trimmed = cardNumber.trim();

  if (/\d+\s*\/\s*\d+/.test(trimmed)) {
    return trimmed.replace(/\s+/g, "");
  }

  // Promo collector codes: DP45, BW56, SVP001
  if (/^[A-Za-z]{1,4}\d+$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  if (category === "pokemon") {
    const n = parseInt(trimmed, 10);
    // Pokémon HP is often 50–340; collector numbers in modern sets are usually ≤250
    if (!Number.isNaN(n) && n > 250 && !trimmed.includes("/")) {
      return undefined;
    }
  }

  return trimmed;
}
