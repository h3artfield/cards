/**
 * Pickup holds need a store account with name, email, and phone so staff can
 * match the person at the counter and the confirmation email has a real contact.
 */
export function pickupContactProblem(
  contact: {
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    phone?: string | null;
  },
  options?: { requirePhone?: boolean },
): string | null {
  const first = contact.firstName?.trim() ?? "";
  const last = contact.lastName?.trim() ?? "";
  const name = `${first} ${last}`.trim();
  if (name.length < 2) {
    return "Add your name to your account before placing a pickup hold, so staff know who to hand the cards to.";
  }
  if (!contact.email?.trim()) {
    return "Add an email to your account before placing a pickup hold.";
  }
  if (options?.requirePhone === false) return null;
  const phoneDigits = (contact.phone ?? "").replace(/\D/g, "");
  if (phoneDigits.length < 10) {
    return "Add a phone number to your account before placing a pickup hold, so staff can reach you about the order.";
  }
  return null;
}
