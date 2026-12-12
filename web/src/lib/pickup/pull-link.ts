import { signSessionPayload, sessionSignatureMatches } from "../auth/admin-session";

/** How long a phone scan of the pickup-screen code keeps working. */
const PULL_LINK_MS = 16 * 60 * 60 * 1000;

export function pickupPullToken(slug: string, now = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify({ purpose: "pickup-pull", slug, exp: now + PULL_LINK_MS }),
  ).toString("base64url");
  return `${payload}.${signSessionPayload(payload)}`;
}

/** The store slug this scan is for, or null when the code is wrong or old. */
export function pickupPullTokenSlug(token: string, now = Date.now()): string | null {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!sessionSignatureMatches(payload, sig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      purpose?: string;
      slug?: string;
      exp?: number;
    };
    if (parsed.purpose !== "pickup-pull" || !parsed.slug || typeof parsed.exp !== "number") return null;
    if (now > parsed.exp) return null;
    return parsed.slug;
  } catch {
    return null;
  }
}

export function pickupPullPageUrl(baseUrl: string, slug: string, now = Date.now()): string {
  const base = baseUrl.replace(/\/+$/, "");
  const token = pickupPullToken(slug, now);
  return `${base}/s/${encodeURIComponent(slug)}/pull?t=${encodeURIComponent(token)}`;
}
