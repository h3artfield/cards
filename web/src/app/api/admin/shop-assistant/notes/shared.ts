import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonError } from "@/lib/api-utils";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { agentAvailableTo } from "@/lib/shop-assistant/agent-handle";
import { createShopDataLoader } from "@/lib/shop-assistant/load";
import { createNoteStore } from "@/lib/shop-assistant/notes";
import { NOTES_RATE_LIMIT, NOTES_RATE_WINDOW_MS, handleNotes } from "@/lib/shop-assistant/notes-handle";
import { createShopRedaction } from "@/lib/shop-assistant/redact-load";
import { getStaffContext, ownerAccessAllowed } from "@/lib/staff/owner-access";
import { listStaffMembers } from "@/lib/staff/staff-members";
import { dataStore } from "@/lib/storage/data-store";
import { storeCustomerList } from "@/lib/trade-credit/shopify-credit";

// Only the customer and staff names are needed here, to check a note names nobody.
const loader = createShopDataLoader({
  getInventory: (storeId) => dataStore.getInventory(storeId),
  getCustomers: async (storeId) => (await storeCustomerList(storeId)).customers,
  getTradeCreditEntries: (storeId) => dataStore.getTradeCreditEntries(storeId),
  getSettings: (storeId) => dataStore.getSettings(storeId),
  getActiveRules: (storeId) => dataStore.getActiveRules(storeId),
});
const redaction = createShopRedaction(loader, async (storeId) =>
  (await listStaffMembers(storeId)).map((member) => member.name),
);
const notes = createNoteStore();

/** One place for the notes routes: who is asking, then the handler. The store always comes from the session. */
export async function runNotesRequest(req: NextRequest, action: "list" | "add" | "edit" | "delete", id?: string): Promise<Response> {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    const { staff, setupNeeded } = await getStaffContext(req, scope.storeId);
    const body: unknown = action === "add" || action === "edit" ? await req.json().catch(() => null) : null;
    const result = await handleNotes(
      {
        action,
        id,
        body,
        storeId: scope.storeId,
        session: auth,
        staff,
        signedIn: agentAvailableTo({ session: auth, staff, setupNeeded }),
        // The app's own owner rule, the same one Settings uses.
        isOwner: ownerAccessAllowed({ role: auth.role, setupNeeded, staffRole: staff?.role }),
      },
      {
        store: notes,
        redactor: (storeId) => redaction.forStore(storeId),
        allow: (key) => checkRateLimit(key, NOTES_RATE_LIMIT, NOTES_RATE_WINDOW_MS),
        audit: (line) => console.info(JSON.stringify(line)),
      },
    );
    return NextResponse.json(result.body, { status: result.status });
  } catch {
    console.warn("[shop-agent-notes] request failed before it could be handled");
    return jsonError("Couldn't do that just now. Try again in a moment.", 500);
  }
}
