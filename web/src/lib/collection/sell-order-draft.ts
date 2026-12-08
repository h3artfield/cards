const keyFor = (slug: string) => `tgl-sell-order:${slug}`;

export function readSellDraft(slug: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = sessionStorage.getItem(keyFor(slug));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

export function writeSellDraft(slug: string, ids: string[]): string[] {
  const next = [...new Set(ids)];
  sessionStorage.setItem(keyFor(slug), JSON.stringify(next));
  return next;
}

export function addSellDraft(slug: string, ids: string[]): string[] {
  return writeSellDraft(slug, [...readSellDraft(slug), ...ids]);
}

export function removeSellDraft(slug: string, id: string): string[] {
  return writeSellDraft(
    slug,
    readSellDraft(slug).filter((row) => row !== id),
  );
}

export function clearSellDraft(slug: string): void {
  sessionStorage.removeItem(keyFor(slug));
}
