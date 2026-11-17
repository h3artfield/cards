/**
 * The list of customers a clerk picks from, at the Register and in the
 * Customers report: in name order, searchable, and without the accounts the
 * app's own tests left behind. Nothing here deletes anything; a hidden
 * account is only left out of a list.
 */

export type PickerCustomer = { id: string; firstName?: string; lastName?: string; email?: string };

const TEST_EMAIL = /@example\.(com|org|net)$/i;
const TEST_NAME = /^(smoke test|cos verify|d0\d*\b|guest d0\d*\b|deck editor|deck semantics|other person)/i;

export function customerName(customer: PickerCustomer): string {
  return `${customer.firstName ?? ""} ${customer.lastName ?? ""}`.replace(/\s+/g, " ").trim();
}

/**
 * An account made by an automated test, not a person: an address at
 * example.com, or one of the names the test scripts use. The rule is stated
 * here so it can be read and changed; a real customer is never matched by an
 * ordinary name or address.
 */
export function isTestCustomer(customer: PickerCustomer): boolean {
  const email = (customer.email ?? "").trim();
  if (TEST_EMAIL.test(email)) return true;
  // A test name counts only when there is no real-looking address to say otherwise.
  return TEST_NAME.test(customerName(customer)) && !email;
}

/** Real customers in name order (then email, so two people with one name keep a steady order). */
export function pickerCustomers<T extends PickerCustomer>(customers: T[]): T[] {
  const key = (c: PickerCustomer) => (customerName(c) || c.email || c.id).toLowerCase();
  return customers
    .filter((customer) => !isTestCustomer(customer))
    .sort((a, b) => key(a).localeCompare(key(b)) || (a.email ?? "").localeCompare(b.email ?? "") || a.id.localeCompare(b.id));
}

/** The customers whose name or email holds every word typed, in the order given. Nothing typed is everyone. */
export function matchCustomers<T extends PickerCustomer>(customers: T[], typed: string): T[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return customers;
  return customers.filter((customer) => {
    const text = `${customerName(customer)} ${customer.email ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** "Sam Carter · sam@…": how one customer reads in a list. Two people can share a name, so the email stays. */
export function customerLabel(customer: PickerCustomer): string {
  const name = customerName(customer);
  if (name && customer.email) return `${name} · ${customer.email}`;
  return name || customer.email || customer.id;
}
