/** Shop calendar for collection drop-offs. Cloud Run is UTC; the counter is not. */
export const SELL_DROP_OFF_TIME_ZONE = "America/Chicago";
export const SELL_DROP_OFF_HORIZON_DAYS = 7;

export function chicagoTodayIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SELL_DROP_OFF_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function utcDay(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year!, month! - 1, day);
}

export function addIsoDays(iso: string, days: number): string {
  return new Date(utcDay(iso) + days * 86_400_000).toISOString().slice(0, 10);
}

export function dropOffHorizonIso(now = new Date()): string {
  return addIsoDays(chicagoTodayIso(now), SELL_DROP_OFF_HORIZON_DAYS);
}

export function sellArrivalNote(label: string): string {
  return `Bringing these cards in on ${label}.`;
}

export function formatDropOffDate(iso: string): string {
  return new Date(utcDay(iso)).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function parseDropOffDate(
  value: string,
  now = new Date(),
): { ok: true; iso: string; label: string } | { ok: false; message: string } {
  const iso = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return { ok: false, message: "Pick a date to bring the cards in." };
  }
  const today = chicagoTodayIso(now);
  if (iso < today) {
    return { ok: false, message: "That date has already passed. Pick today or a later day." };
  }
  const horizon = dropOffHorizonIso(now);
  if (iso > horizon) {
    return { ok: false, message: "Pick a day from today through the next 7 days." };
  }
  return { ok: true, iso, label: formatDropOffDate(iso) };
}
