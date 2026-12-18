import type { AdminSession } from "../types";

/** Require a current owner profile in the selected store, or the platform administrator. */
export function canOpenStoreSettings(
  session: Pick<AdminSession, "role" | "storeId"> | null,
  storeId: string | undefined,
  staffRole?: "owner" | "clerk",
): boolean {
  if (!session || !storeId) return false;
  if (session.role === "platform") return true;
  return session.role === "store" && session.storeId === storeId && staffRole === "owner";
}
