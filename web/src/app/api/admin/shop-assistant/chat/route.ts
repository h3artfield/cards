import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { storeDay } from "@/lib/reports/daily-reports";
import {
  SHOP_AGENT_RATE_LIMIT,
  SHOP_AGENT_RATE_WINDOW_MS,
  agentAvailableTo,
  handleShopAgent,
  type ShopAgentDeps,
  staffAgentDailyTurns,
  staffAgentModel,
} from "@/lib/shop-assistant/agent-handle";
import { STREAM_HEADERS, streamAgentTurn } from "@/lib/shop-assistant/agent-stream";
import { allowedPostHosts, discordAnnounceWebhook } from "@/lib/shop-assistant/discord-post";
import { createSaleRecordStore } from "@/lib/inventory/sale-records";
import { createShopDataLoader, type StoredSale } from "@/lib/shop-assistant/load";
import { createNoteStore } from "@/lib/shop-assistant/notes";
import { createProposalStore } from "@/lib/shop-assistant/proposals";
import { runSql } from "@/lib/shop-assistant/sql/run";
import { createOpenAiAgentModel } from "@/lib/shop-assistant/openai-tools";
import { createShopRedaction } from "@/lib/shop-assistant/redact-load";
import { createUsageStore } from "@/lib/shop-assistant/usage-store";
import { getStaffContext } from "@/lib/staff/owner-access";
import { listStaffMembers } from "@/lib/staff/staff-members";
import { dataStore } from "@/lib/storage/data-store";
import { storeCustomerList } from "@/lib/trade-credit/shopify-credit";
import { customerSources } from "../customer/sources";
import { calendarConnected, calendarContextFor, flyersReady, storeEventsFor } from "../calendar-actions";
import { lookupCards } from "../card-lookup";
import { openOrdersFor } from "../open-orders";

const sales = createSaleRecordStore();

// The store id is always passed explicitly, as in the question route.
const loader = createShopDataLoader({
  getInventory: (storeId) => dataStore.getInventory(storeId),
  getCustomers: async (storeId) => (await storeCustomerList(storeId)).customers,
  getTradeCreditEntries: (storeId) => dataStore.getTradeCreditEntries(storeId),
  getSettings: (storeId) => dataStore.getSettings(storeId),
  getActiveRules: (storeId) => dataStore.getActiveRules(storeId),
  // The permanent sale records. The loader keeps only the fields a lookup may read.
  getSales: async (storeId) => (await sales.list(storeId)) as unknown as StoredSale[],
  // Open buyback orders, for "what's stuck?". The loader keeps only the number, the status and the times.
  getOpenOrders: openOrdersFor,
  // The store's event calendar as the app holds it. Reading it never syncs with Shopify.
  getStoreEvents: storeEventsFor,
  getOfferPriceNotes: (storeId) => dataStore.listOfferPriceNotes(storeId),
  getInventoryRemovals: (storeId) => dataStore.listInventoryRemovals(storeId),
});

// Names are taken out of typed text before any model sees it.
const redaction = createShopRedaction(loader, async (storeId) =>
  (await listStaffMembers(storeId)).map((member) => member.name),
);

const usage = createUsageStore();
const proposals = createProposalStore();
const notes = createNoteStore();

/**
 * Whether the assistant is available to whoever is asking. The admin uses this
 * to decide whether to show it at all: `{ enabled: false }` until a model is
 * set, and for a screen with no person signed in.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;
    if (!staffAgentModel()) return jsonOk({ enabled: false });
    const { staff, setupNeeded } = await getStaffContext(req, scope.storeId);
    return jsonOk({ enabled: agentAvailableTo({ session: auth, staff, setupNeeded }) });
  } catch {
    return jsonOk({ enabled: false });
  }
}

/**
 * One turn of a conversation with the store agent.
 * Body: `{ message: string, history?: { role: "user" | "assistant", text: string }[] }`.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const { staff, setupNeeded } = await getStaffContext(req, scope.storeId);
    const body: unknown = await req.json().catch(() => null);
    const modelName = staffAgentModel();

    const input = { body, storeId: scope.storeId, session: auth, staff, setupNeeded };
    const deps: ShopAgentDeps = {
        model: modelName ? createOpenAiAgentModel({ model: modelName }) : null,
        modelName,
        usage,
        dailyLimit: staffAgentDailyTurns(),
        loader,
        redaction,
        now: () => new Date(),
        today: storeDay,
        allow: (key) => checkRateLimit(key, SHOP_AGENT_RATE_LIMIT, SHOP_AGENT_RATE_WINDOW_MS),
        audit: (line) => console.info(JSON.stringify(line)),
        // Drafting a public post. Only the owner is ever offered it (decided in the handler from `staff.role`).
        posts: { store: proposals, connected: () => Boolean(discordAnnounceWebhook()), allowedHosts: allowedPostHosts },
        // The owner's notes about the store; a suggested one waits as a proposal until the owner saves it.
        notes: { store: notes, proposals },
        // Calendar events and flyers: drafted here as cards, done only by the proposal route after the owner's PIN.
        calendar: { proposals, context: calendarContextFor, allowedHosts: allowedPostHosts, connected: calendarConnected, flyersReady },
        // One picked customer's credit, purchases and buybacks. Whether the model sees the figures is a constant in customer-lookups.ts.
        customers: { sources: customerSources },
        // Questions about Magic cards themselves ("is there a card that makes bananas?"): Scryfall's card database. Only search words go out.
        cardLookup: lookupCards,
        // SQL questions: off unless SHOP_AGENT_SQL=1, and then for the owner only (decided in the handler).
        sql: { enabled: () => process.env.SHOP_AGENT_SQL === "1", run: runSql, audit: (line) => console.info(JSON.stringify(line)) },
      };

    // A browser that asks for a stream gets one; anything else gets JSON as before.
    if ((req.headers.get("accept") ?? "").includes("text/event-stream")) {
      const turn = await streamAgentTurn((events) => handleShopAgent(input, deps, events), req.signal);
      if (turn.kind === "stream") return new Response(turn.body, { status: 200, headers: STREAM_HEADERS });
      return turn.result.status === 200
        ? jsonOk(turn.result.body)
        : jsonError(turn.result.body.error, turn.result.status);
    }
    const result = await handleShopAgent(input, deps, { signal: req.signal });
    return result.status === 200 ? jsonOk(result.body) : jsonError(result.body.error, result.status);
  } catch {
    console.warn("[shop-agent] request failed before it could be answered");
    return jsonError("Couldn't work that out just now. Try again in a moment.", 500);
  }
}
