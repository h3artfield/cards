/**
 * A store's own look for its customer home page. Most stores have none and keep the plain dark
 * ground. This is a short list in code for now; it can become a store setting when a second store
 * wants one.
 */
export type StoreHomeTheme = "lodge-night";

const THEMES: Record<string, StoreHomeTheme> = {
  "the-game-lodge": "lodge-night",
};

export function storeHomeTheme(slug: string | null | undefined): StoreHomeTheme | null {
  return (typeof slug === "string" && Object.prototype.hasOwnProperty.call(THEMES, slug) ? THEMES[slug] : null) ?? null;
}
