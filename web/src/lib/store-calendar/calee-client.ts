/**
 * Read and write the Shopify storefront calendar (Calee / theweeapps).
 * Read is the public front endpoint. Create uses the same form the Calee
 * admin posts; we never call delete from app code.
 */

export type CaleeTag = { id: number; tag_name: string };

export type CaleeEvent = {
  event_id: number;
  event_title: string;
  start_date_time: string;
  end_date_time: string;
  event_location?: string | null;
  event_details?: string | null;
  external_url?: string | null;
  external_url_btn_text?: string | null;
  is_draft_event?: string | number | null;
  event_color?: string | null;
  event_image_s3?: string | null;
  tag_id?: number | null;
  register_max_count?: number | string | null;
  iana_timezone?: string | null;
  is_recurring?: number | null;
};

export type CaleeFrontPayload = {
  result?: string | boolean;
  event_data?: CaleeEvent[];
  tags?: CaleeTag[];
  iana_timezone?: string;
  msg?: string;
};

const CALEE_API = "https://theweeapps.com/caly-v2/api.php";

function asForm(body: Record<string, string>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(body)) params.set(key, value);
  return params;
}

/** Shopify shop hostname Calee expects, e.g. a8ye3t-su.myshopify.com */
export function normalizeCaleeShopDomain(shopDomain: string): string {
  const raw = shopDomain.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0] ?? "";
  if (!raw) throw new Error("Shopify shop domain is missing.");
  return raw.includes(".") ? raw : `${raw}.myshopify.com`;
}

export async function fetchCaleeFrontEvents(input: {
  shopDomain: string;
  calendarId?: string;
}): Promise<{ events: CaleeEvent[]; tags: CaleeTag[]; timeZone: string }> {
  const shop = normalizeCaleeShopDomain(input.shopDomain);
  const calendarId = input.calendarId?.trim() || "1";
  const res = await fetch(CALEE_API, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: asForm({
      shop,
      req_calling_method: "get_front_event_data",
      calendar_type: "original",
      calendar_id: calendarId,
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Calee calendar could not be read (${res.status}).`);
  const raw = await res.text();
  let data: CaleeFrontPayload;
  try {
    data = JSON.parse(raw) as CaleeFrontPayload;
  } catch {
    throw new Error("Calee calendar returned an unreadable response.");
  }
  if (data.result === "fail" || data.result === false) {
    throw new Error(data.msg?.trim() || "Calee calendar could not be read.");
  }
  const events = (data.event_data ?? []).filter((e) => String(e.is_draft_event ?? "0") !== "1");
  return {
    events,
    tags: data.tags ?? [],
    timeZone: data.iana_timezone?.trim() || events[0]?.iana_timezone?.trim() || "America/Chicago",
  };
}

export type CreateCaleeEventInput = {
  shopDomain: string;
  calendarId?: string;
  title: string;
  /** Local wall date YYYY-MM-DD in the store timezone. */
  startDate: string;
  endDate: string;
  /** Local wall time HH:MM (24h). */
  startTime: string;
  endTime: string;
  location?: string;
  details?: string;
  externalUrl?: string;
  externalUrlBtnText?: string;
  color?: string;
  tagId?: number | null;
};

/**
 * Creates one event on the Calee calendar. Returns the new event id when the
 * front list shows it after create (Calee's save response does not include it).
 */
export async function createCaleeEvent(input: CreateCaleeEventInput): Promise<{ eventId: number }> {
  const shop = normalizeCaleeShopDomain(input.shopDomain);
  const calendarId = input.calendarId?.trim() || "1";
  const before = await fetchCaleeFrontEvents({ shopDomain: shop, calendarId });
  const beforeIds = new Set(before.events.map((e) => e.event_id));

  const body: Record<string, string> = {
    shop,
    req_calling_method: "save_event_data",
    calendar_id: calendarId,
    event_title: input.title.trim(),
    is_draft_event: "0",
    event_location: input.location?.trim() || "The Game Lodge",
    event_details: input.details?.trim() || "",
    external_url: (input.externalUrl ?? "").replace(/^https?:\/\//i, "").trim(),
    external_url_btn_text: input.externalUrlBtnText?.trim() || "Click here to join our Discord!",
    event_color: input.color?.trim() || "#086EA1",
    is_show_time: "1",
    is_event_registration: "0",
    event_register_method: "0",
    email_btn_text: "Sign up",
    product_btn_text: "Buy ticket",
    event_image: "",
    start_date_time: input.startDate,
    end_date_time: input.endDate,
    start_time: input.startTime,
    end_time: input.endTime,
    is_recurring: "0",
    // Empty recurrence_type is rejected by MySQL; "weekly" with is_recurring=0 is a one-off.
    recurrence_type: "weekly",
  };
  if (input.tagId != null && Number.isFinite(input.tagId)) body.tag_id = String(input.tagId);

  const res = await fetch(CALEE_API, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: asForm(body),
    cache: "no-store",
  });
  const raw = await res.text();
  let parsed: { result?: string | boolean; message?: string };
  try {
    parsed = JSON.parse(raw) as { result?: string | boolean; message?: string };
  } catch {
    throw new Error("Calee did not accept the new event.");
  }
  if (parsed.result !== true && parsed.result !== "true") {
    throw new Error(parsed.message?.trim() || "Calee did not save the event.");
  }

  const after = await fetchCaleeFrontEvents({ shopDomain: shop, calendarId });
  const created = after.events
    .filter((e) => !beforeIds.has(e.event_id))
    .filter((e) => e.event_title.trim() === input.title.trim())
    .sort((a, b) => b.event_id - a.event_id)[0];
  if (!created) {
    // Fallback: newest matching title+start date
    const startLocal = `${input.startDate} ${input.startTime.length === 5 ? `${input.startTime}:00` : input.startTime}`;
    const match = after.events
      .filter((e) => e.event_title.trim() === input.title.trim() && e.start_date_time.startsWith(input.startDate))
      .sort((a, b) => b.event_id - a.event_id)[0];
    if (!match) throw new Error(`Calee saved the event but it was not found afterward (${startLocal}).`);
    return { eventId: match.event_id };
  }
  return { eventId: created.event_id };
}
