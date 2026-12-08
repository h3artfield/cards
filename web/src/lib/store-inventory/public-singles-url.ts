/**
 * Canonical public host for Lodge singles SEO (sitemap, OG, card links).
 * Never fall back to the current deploy host — staging must still emit Lodge URLs.
 */
export function publicSinglesBaseUrl(): string {
  const dedicated = process.env.NEXT_PUBLIC_SINGLES_PUBLIC_URL?.trim();
  if (dedicated) return dedicated.replace(/\/+$/, "");
  return "https://kiosk.thegamelodge.store";
}
