import { createHash, randomBytes } from "node:crypto";

/** HttpOnly cookie for the browser that made a picture. The wall stores only a hash of it. */
export const CHRISTMAS_OWNER_COOKIE = "christmasfy_maker";

/** A new maker token. Sixty-four hex characters, never written to the gallery. */
export function newChristmasOwnerToken(): string {
  return randomBytes(32).toString("hex");
}

/** Accept only a token this app issued. */
export function christmasOwnerToken(raw: string | null | undefined): string | null {
  if (!raw || !/^[a-f0-9]{64}$/.test(raw)) return null;
  return raw;
}

/** What gets stored on the painting. The cookie value itself stays in the browser. */
export function christmasOwnerKey(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
