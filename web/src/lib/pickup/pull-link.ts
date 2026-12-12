import { signSessionPayload, sessionSignatureMatches } from "../auth/admin-session";

/** How long a phone scan of an order's code keeps working. */
const PULL_LINK_MS = 16 * 60 * 60 * 1000;

/** reservationId.exp.signature — short enough for a small code on the order row. */
export function pickupPullToken(reservationId: string, now = Date.now()): string {
  const payload = `${reservationId}.${now + PULL_LINK_MS}`;
  return `${payload}.${signSessionPayload(payload)}`;
}

/** The order this scan is for, or null when the code is wrong or old. */
export function pickupPullTokenReservation(token: string, now = Date.now()): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [reservationId, expText, sig] = parts;
  if (!reservationId || !expText || !/^\d+$/.test(expText)) return null;
  const payload = `${reservationId}.${expText}`;
  if (!sessionSignatureMatches(payload, sig)) return null;
  if (now > Number(expText)) return null;
  return reservationId;
}

export function pickupPullPageUrl(baseUrl: string, slug: string, reservationId: string, now = Date.now()): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `${base}/s/${encodeURIComponent(slug)}/pull?t=${pickupPullToken(reservationId, now)}`;
}
