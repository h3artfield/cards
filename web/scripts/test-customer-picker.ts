/** The customer picker's rules. No network.  npx tsx scripts/test-customer-picker.ts */
import assert from "node:assert/strict";
import { customerLabel, isTestCustomer, matchCustomers, pickerCustomers } from "../src/lib/shop-tickets/customer-picker";

const c = (id: string, firstName: string, lastName: string, email?: string) => ({ id, firstName, lastName, email });
const all = [
  c("1", "Sam", "Carter", "sam.carter@gmail.com"),
  c("2", "Ana", "Diaz", "ana@thegamelodge.store"),
  c("3", "Smoke", "Test", "smoke-test-20260708123104@example.com"),
  c("4", "Cos", "Verify", "cos-verify-20260904160735@example.com"),
  c("5", "D013", "Staging", "d013-staging-20260708023830@example.com"),
  c("6", "Deck", "Editor", "deck-editor-e2e-1788582493@example.com"),
  c("7", "Sam", "Carter", "s.carter@work.test"),
  c("8", "a", "b", "someone@gmail.com"),
  c("9", "Guest", "D013", "d013-guest-20260708012914@example.com"),
  c("10", "Smoke", "Test"),
  c("11", "", "", "nameless@gmail.com"),
];

// Which accounts are the tests' own.
assert.deepEqual(all.filter(isTestCustomer).map((x) => x.id), ["3", "4", "5", "6", "9", "10"], "addresses at example.com, and a test name with no address");
assert.equal(isTestCustomer(c("x", "Smoke", "Test", "smoke@gmail.com")), false, "a test-like name with a real address is a person: never hidden on the name alone");
assert.equal(isTestCustomer(c("x", "Dee", "Oh", "dee@gmail.com")), false);
assert.equal(isTestCustomer(c("x", "Example", "Person", "person@example.co.uk")), false, "only the reserved example.com / .org / .net addresses");

// The list a clerk sees.
assert.deepEqual(pickerCustomers(all).map((x) => x.id), ["8", "2", "11", "7", "1"], "real people only, in name order; two with one name ordered by email; a nameless account by its email");
assert.equal(pickerCustomers(all).length + all.filter(isTestCustomer).length, all.length, "nothing is lost: every account is either shown or a test account");
assert.deepEqual(all.map((x) => x.id), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"], "the list given is not reordered in place");

// Type to find.
const shown = pickerCustomers(all);
assert.deepEqual(matchCustomers(shown, "carter").map((x) => x.id), ["7", "1"]);
assert.deepEqual(matchCustomers(shown, "  SAM  gmail ").map((x) => x.id), ["1"], "every word must match, in the name or the email, whatever the case");
assert.deepEqual(matchCustomers(shown, "gamelodge").map((x) => x.id), ["2"]);
assert.deepEqual(matchCustomers(shown, "zzz"), []);
assert.equal(matchCustomers(shown, "").length, shown.length, "nothing typed is everyone");

assert.equal(customerLabel(all[0]!), "Sam Carter · sam.carter@gmail.com");
assert.equal(customerLabel(all[10]!), "nameless@gmail.com");
assert.equal(customerLabel(c("z", "Solo", "")), "Solo");

console.log("customer picker: all assertions passed");
