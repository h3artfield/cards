import { getStaffContext } from "../staff/owner-access";
import type { AdminSession } from "../types";

/** The person saving an inventory change: their staff name, or the store login when no PIN is in use. */
export async function inventoryChangeAuthor(
  req: Request,
  storeId: string,
  session: AdminSession,
): Promise<string> {
  const { staff } = await getStaffContext(req, storeId);
  const name = staff?.name.trim();
  if (name) return name;
  const email = session.email?.trim();
  if (email) return email;
  return "Store login";
}
