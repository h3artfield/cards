/**
 * Who may open the store settings page (Shopify tokens, staff, store details).
 * Roles stay on the session for everything else. Names are matched on the first
 * word so "Cody" and "Heartfield" both count.
 */
const SETTINGS_KEEPERS = ["heartfield", "cody"] as const;

function firstWord(raw: string): string {
  return raw.split(/[\s@._-]+/)[0] ?? "";
}

export function canOpenStoreSettings(input: {
  staffName?: string | null;
  email?: string | null;
}): boolean {
  const candidates = [input.staffName, input.email];
  return candidates.some((raw) => {
    const value = (raw ?? "").trim().toLowerCase();
    if (!value) return false;
    const first = firstWord(value);
    return SETTINGS_KEEPERS.some((name) => value === name || first === name || value.startsWith(`${name}@`));
  });
}
