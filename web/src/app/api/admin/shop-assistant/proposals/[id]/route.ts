import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonError } from "@/lib/api-utils";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { storeDay } from "@/lib/reports/daily-reports";
import { allowedPostHosts, createDiscordSender, discordAnnounceWebhook } from "@/lib/shop-assistant/discord-post";
import { createShopDataLoader } from "@/lib/shop-assistant/load";
import { PROPOSAL_RATE_LIMIT, PROPOSAL_RATE_WINDOW_MS, handleProposalAction } from "@/lib/shop-assistant/proposal-handle";
import { createNoteStore } from "@/lib/shop-assistant/notes";
import { createProposalStore } from "@/lib/shop-assistant/proposals";
import { createShopRedaction } from "@/lib/shop-assistant/redact-load";
import { getStaffContext } from "@/lib/staff/owner-access";
import { pinApprovalMessage, verifyStaffPinForApproval } from "@/lib/staff/pin-approval";
import { listStaffMembers } from "@/lib/staff/staff-members";
import { dataStore } from "@/lib/storage/data-store";
import { storeCustomerList } from "@/lib/trade-credit/shopify-credit";
import { calendarConnected, calendarContextFor, createCalendarEvent, flyersReady, makeEventFlyers } from "../../calendar-actions";

type RouteContext = { params: Promise<{ id: string }> };

/** Approve can create an event then make up to 8 flyers (~1 min each). Leave headroom under Cloud Run. */
export const maxDuration = 600;

// Only the customer list is needed here, to check a post names nobody.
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
const proposals = createProposalStore();
const notes = createNoteStore();

/**
 * What the owner does with a drafted post: check its text, decline it, or
 * approve it with their PIN. Body: `{ action: "check" | "decline" | "approve", text?, pin? }`.
 *
 * The conversation model has no way to call this route. It is reached only by
 * a signed-in person's browser.
 */
export async function POST(req: NextRequest, context: RouteContext) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const { id } = await context.params;
    const { staff } = await getStaffContext(req, scope.storeId);
    const body: unknown = await req.json().catch(() => null);
    const webhook = discordAnnounceWebhook();

    const result = await handleProposalAction(
      { proposalId: id, body, storeId: scope.storeId, session: auth, staff },
      {
        store: proposals,
        notes,
        // The PIN of the person signed in. A new calendar event takes any staff PIN. Everything else takes the owner's.
        verifyPin: async ({ storeId, proposalId, pin }) => {
          const existing = await proposals.get(storeId, proposalId);
          const checked = await verifyStaffPinForApproval(req, { storeId, proposalId, pin, requireOwner: existing?.kind !== "calendar_event" });
          return checked.ok
            ? { ok: true, staffId: checked.staffId }
            : { ok: false, code: checked.code, message: pinApprovalMessage(checked.code) };
        },
        redactor: (storeId) => redaction.forStore(storeId),
        allowedHosts: allowedPostHosts,
        sender: webhook ? createDiscordSender(webhook) : null,
        // The calendar: an approved event is created once, and approved flyers are made once.
        createEvent: (await calendarConnected(scope.storeId).catch(() => false)) ? createCalendarEvent : null,
        eventContext: calendarContextFor,
        makeFlyers: flyersReady() ? makeEventFlyers : null,
        currentEvents: async (storeId) => (await dataStore.listStoreEvents(storeId)).map((event) => ({ id: event.id })),
        now: () => new Date(),
        today: storeDay,
        allow: (key) => checkRateLimit(key, PROPOSAL_RATE_LIMIT, PROPOSAL_RATE_WINDOW_MS),
        audit: (line) => console.info(JSON.stringify(line)),
      },
    );
    return NextResponse.json(result.body, { status: result.status });
  } catch {
    console.warn("[shop-agent-proposal] request failed before it could be handled");
    return jsonError("Couldn't do that just now. Try again in a moment.", 500);
  }
}
