import type { Piece } from "./workshop";
// Scrollrack section format. Copy text only. No credentials or account data.
export function tournamentList(
  cards: Pick<Piece, "name" | "quantity" | "isCommander" | "unknown" | "oracleId">[],
) {
  const leaders = cards.filter((c) => c.isCommander);
  if (leaders.length < 1 || leaders.length > 2 || leaders.some((c) => c.quantity !== 1)) return null;
  if (
    cards.some(
      (c) =>
        !c.name.trim() ||
        /[\r\n\u2028\u2029]|~~/.test(c.name) ||
        c.unknown ||
        !c.oracleId ||
        !Number.isSafeInteger(c.quantity) ||
        c.quantity <= 0,
    )
  )
    return null;
  if (cards.reduce((sum, c) => sum + c.quantity, 0) !== 100) return null;
  const lines = (rows: typeof cards) => rows.map((c) => c.quantity + " " + c.name.trim()).join("\n");
  return (
    "~~Commanders~~\n" + lines(leaders) + "\n\n~~Mainboard~~\n" + lines(cards.filter((c) => !c.isCommander))
  );
}
export function topdeckEvent(raw: unknown) {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw);
    if (
      u.origin !== "https://topdeck.gg" ||
      u.username ||
      u.password ||
      !/^\/event\/[\w-]+\/?$/.test(u.pathname)
    )
      return null;
    return u.origin + u.pathname;
  } catch {
    return null;
  }
}
