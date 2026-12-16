import type { StoreEvent, StoreEventPublic } from "./types";

// This imported Lodge notice has ordinary event hours but represents a store closure.
// Match its stable calendar ID so unrelated events and stores are unaffected.
export function isStoreClosure(event: Pick<StoreEvent, "storeId" | "id">): boolean {
  return event.storeId === "the-game-lodge" && event.id === "calee-65007";
}

export function spotsRemaining(
  event: Pick<StoreEvent, "capacity">,
  signupCount: number,
): number | null {
  if (event.capacity == null || event.capacity <= 0) return null;
  return Math.max(0, event.capacity - signupCount);
}

export function eventAcceptsSignups(
  event: Pick<StoreEvent, "capacity" | "storeId" | "id">,
  signupCount: number,
): boolean {
  if (isStoreClosure(event)) return false;
  const remaining = spotsRemaining(event, signupCount);
  return remaining === null || remaining > 0;
}

export function toPublicStoreEvent(
  event: StoreEvent,
  signupCount: number,
): StoreEventPublic {
  const { flyer: _flyer, ...publicFields } = event;
  return {
    ...publicFields,
    signupCount,
    spotsRemaining: spotsRemaining(event, signupCount),
  };
}
