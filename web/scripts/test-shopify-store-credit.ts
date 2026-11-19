/**
 * Store credit kept in Shopify: balances read from it, and buys, spends, and
 * reopened orders written to it. Shopify is faked in memory; the made-up
 * customers below are not real people.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { BuybackOrder, BuybackTransaction, Customer } from "../src/lib/types";

let passed = 0;
let failed = 0;
async function check(name: string, fn: () => unknown | Promise<unknown>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`  ✗ ${name}\n    ${err instanceof Error ? err.message : String(err)}`);
  }
}

type FakeCustomer = {
  id: string;
  displayName: string;
  email?: string;
  phone?: string;
  balance: number;
  txns: Array<{ __typename: string; amount: { amount: string }; createdAt: string }>;
};

const shop = { customers: [] as FakeCustomer[], calls: [] as string[], down: false, next: 100 };

function fakeCustomerNode(c: FakeCustomer) {
  return {
    id: c.id,
    displayName: c.displayName,
    defaultEmailAddress: c.email ? { emailAddress: c.email } : null,
    defaultPhoneNumber: c.phone ? { phoneNumber: c.phone } : null,
  };
}

function search(query: string): FakeCustomer[] {
  const email = query.match(/^email:"(.*)"$/)?.[1];
  if (email) return shop.customers.filter((c) => c.email?.toLowerCase() === email);
  const phone = query.match(/^phone:"(.*)"$/)?.[1];
  if (phone) return shop.customers.filter((c) => c.phone === phone);
  const text = query.toLowerCase();
  return shop.customers.filter((c) => `${c.displayName} ${c.email ?? ""} ${c.phone ?? ""}`.toLowerCase().includes(text));
}

function adjust(id: string, amount: number) {
  const c = shop.customers.find((x) => x.id === id);
  if (!c) return { storeCreditAccountTransaction: null, userErrors: [{ field: ["id"], message: "Owner does not exist" }] };
  if (c.balance + amount < -0.001) {
    return {
      storeCreditAccountTransaction: null,
      userErrors: [{ field: ["debitInput"], message: "The store credit account does not have sufficient funds to satisfy the request" }],
    };
  }
  c.balance = Math.round((c.balance + amount) * 100) / 100;
  c.txns.push({
    __typename: amount > 0 ? "StoreCreditAccountCreditTransaction" : "StoreCreditAccountDebitTransaction",
    amount: { amount: amount.toFixed(2) },
    createdAt: new Date(Date.now() + c.txns.length).toISOString(),
  });
  return { storeCreditAccountTransaction: { account: { balance: { amount: c.balance.toFixed(2) } } }, userErrors: [] };
}

function answer(query: string, v: Record<string, any>): unknown {
  if (query.includes("CreditCustomers")) return { customers: { nodes: search(v.query).slice(0, v.first).map(fakeCustomerNode) } };
  if (query.includes("CreditCustomer(")) {
    const c = shop.customers.find((x) => x.id === v.id);
    return { customer: c ? fakeCustomerNode(c) : null };
  }
  if (query.includes("CustomerStoreCredit")) {
    const c = shop.customers.find((x) => x.id === v.id);
    return {
      shop: { currencyCode: "USD" },
      customer: c
        ? {
            storeCreditAccounts: {
              nodes: c.txns.length
                ? [{
                    id: `gid://shopify/StoreCreditAccount/${c.id.split("/").pop()}`,
                    balance: { amount: c.balance.toFixed(2), currencyCode: "USD" },
                    transactions: { nodes: [...c.txns].reverse().slice(0, v.first), pageInfo: { hasNextPage: c.txns.length > v.first } },
                  }]
                : [],
            },
          }
        : null,
    };
  }
  if (query.includes("CreditStoreCredit")) return { storeCreditAccountCredit: adjust(v.id, Number(v.creditInput.creditAmount.amount)) };
  if (query.includes("DebitStoreCredit")) return { storeCreditAccountDebit: adjust(v.id, -Number(v.debitInput.debitAmount.amount)) };
  if (query.includes("FindCustomer")) return { customers: { nodes: search(v.query).slice(0, 1).map((c) => ({ id: c.id })) } };
  if (query.includes("CreateCustomer")) {
    const c: FakeCustomer = {
      id: `gid://shopify/Customer/${shop.next++}`,
      displayName: `${v.input.firstName} ${v.input.lastName}`,
      email: v.input.email,
      phone: v.input.phone,
      balance: 0,
      txns: [],
    };
    shop.customers.push(c);
    return { customerCreate: { customer: { id: c.id }, userErrors: [] } };
  }
  if (query.includes("shop { currencyCode }")) return { shop: { currencyCode: "USD" } };
  throw new Error(`fake Shopify has no answer for: ${query.slice(0, 80)}`);
}

globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
  const { query, variables } = JSON.parse(init?.body ?? "{}") as { query: string; variables?: Record<string, unknown> };
  shop.calls.push(query.match(/(query|mutation)\s+(\w+)/)?.[2] ?? "shop");
  if (shop.down) return new Response("unavailable", { status: 503 });
  return new Response(JSON.stringify({ data: answer(query, variables ?? {}) }), { status: 200 });
}) as typeof fetch;

const STORE_ID = "test-store";
const now = new Date().toISOString();

function customer(id: string, extra: Partial<Customer> = {}): Customer {
  return {
    id,
    role: "customer",
    firstName: "Pat",
    lastName: "Example",
    email: `${id}@example.test`,
    phone: "",
    storeId: STORE_ID,
    emailVerified: true,
    authProviders: [],
    createdAt: now,
    updatedAt: now,
    ...extra,
  } as Customer;
}

function shopifyCustomer(n: number, email?: string, phone?: string, balance = 0): FakeCustomer {
  const c: FakeCustomer = { id: `gid://shopify/Customer/${n}`, displayName: `Shopify Person ${n}`, email, phone, balance: 0, txns: [] };
  shop.customers.push(c);
  if (balance) adjust(c.id, balance);
  return c;
}

function order(id: string, customerId: string): BuybackOrder {
  return { id, orderNumber: `BB-${id}`, customerId, storeId: STORE_ID, status: "paid", createdAt: now, manualReviewCount: 0 } as BuybackOrder;
}

function trade(id: string, orderId: string, customerId: string, amount: number): BuybackTransaction {
  return { id, storeId: STORE_ID, orderId, orderNumber: `BB-${orderId}`, customerId, type: "trade", amount, cardCount: 1, createdAt: now };
}

async function main() {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "shopify-credit-"));
  process.chdir(tmp);
  const { getStorageMode, dataStore } = await import("../src/lib/storage/data-store");
  assert.equal(getStorageMode(), "memory", "this test needs the in-memory store (no Firebase env)");
  const { encryptSecret } = await import("../src/lib/crypto/secret-encryption");
  const { issueTradeCreditForBuyback } = await import("../src/lib/trade-credit/trade-credit-ledger");
  const credit = await import("../src/lib/trade-credit/shopify-credit");
  const { pickStoreCreditAccount, hasShopifyStoreCreditScopes, SHOPIFY_STORE_CREDIT_SCOPES } = await import("../src/lib/shopify/store-credit");

  const settings = await dataStore.getSettings(STORE_ID);
  const connected = {
    enabled: true,
    authMethod: "legacy_admin_token",
    shopDomain: "example-shop.myshopify.com",
    accessTokenEncrypted: encryptSecret("fake-token-for-tests"),
    lastTestScopes: [...SHOPIFY_STORE_CREDIT_SCOPES, "read_products"],
  };
  await dataStore.saveSettings({ ...settings, id: STORE_ID, shopifyIntegration: connected as never });

  console.log("scopes and account picking");
  await check("all four scopes are needed", () => {
    assert.equal(hasShopifyStoreCreditScopes([...SHOPIFY_STORE_CREDIT_SCOPES]), true);
    assert.equal(hasShopifyStoreCreditScopes(["read_customers", "read_store_credit_accounts"]), false);
    assert.equal(hasShopifyStoreCreditScopes(undefined), false);
  });
  await check("the shop's currency account is the balance", () => {
    const tx = { nodes: [], pageInfo: { hasNextPage: false } };
    const picked = pickStoreCreditAccount(
      [
        { id: "a", balance: { amount: "5.00", currencyCode: "CAD" }, transactions: tx },
        { id: "b", balance: { amount: "675.27", currencyCode: "USD" }, transactions: tx },
      ],
      "USD",
    );
    assert.equal(picked.balance, 675.27);
    assert.equal(pickStoreCreditAccount([], "USD").balance, 0);
  });

  console.log("reading a balance kept in Shopify");
  const match = shopifyCustomer(1, "alex@example.test", undefined, 675.27);
  await dataStore.upsertCustomer(customer("alex", { email: "Alex@Example.test" }));
  await check("matched by email, Shopify's balance shows", async () => {
    const result = await credit.getCustomerStoreCredit(STORE_ID, "alex");
    assert.equal(result.source, "shopify");
    assert.equal(result.balance.balance, 675.27);
    assert.equal(result.shopifyCustomer?.id, match.id);
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0]!.type, "issued");
  });
  await check("the match is saved on the customer", async () => {
    const saved = await dataStore.getCustomer("alex");
    assert.equal(saved?.shopifyCustomerId, match.id);
    assert.equal(saved?.shopifyCustomerLinkedBy, "match");
  });

  shopifyCustomer(2, "other@example.test", "+16155550100", 40);
  await dataStore.upsertCustomer(customer("sam", { email: "sam-staff@example.test", phone: "(615) 555-0100" }));
  await check("matched by phone when the email differs", async () => {
    const result = await credit.getCustomerStoreCredit(STORE_ID, "sam");
    assert.equal(result.balance.balance, 40);
  });

  await dataStore.upsertCustomer(customer("nobody"));
  await check("no match: no balance, and says so", async () => {
    const result = await credit.getCustomerStoreCredit(STORE_ID, "nobody");
    assert.equal(result.shopifyCustomer, null);
    assert.equal(result.balance.balance, 0);
  });

  const picked = shopifyCustomer(3, "pick@example.test", undefined, 12.5);
  await dataStore.upsertCustomer(customer("alex2", { email: "alex@example.test", shopifyCustomerId: picked.id, shopifyCustomerLinkedBy: "staff" }));
  await check("a staff pick wins over an email match", async () => {
    const result = await credit.getCustomerStoreCredit(STORE_ID, "alex2");
    assert.equal(result.shopifyCustomer?.id, picked.id);
    assert.equal(result.linkedBy, "staff");
    assert.equal(result.balance.balance, 12.5);
  });

  console.log("a trade buy adds credit in Shopify");
  const entry = await issueTradeCreditForBuyback({ order: order("o1", "alex"), transaction: trade("t1", "o1", "alex", 30), storeId: STORE_ID });
  await check("credit added once", async () => {
    const r = await credit.sendIssuedCreditToShopify(STORE_ID, entry!);
    assert.equal(r.warning, undefined);
    assert.equal(match.balance, 705.27);
    const saved = await dataStore.getTradeCreditEntry(entry!.id);
    assert.equal(saved?.shopify?.status, "sent");
    await credit.sendIssuedCreditToShopify(STORE_ID, saved!);
    assert.equal(match.balance, 705.27, "sending the saved entry again adds nothing");
  });

  await dataStore.upsertCustomer(customer("newbie", { firstName: "Riley", lastName: "New" }));
  const newEntry = await issueTradeCreditForBuyback({ order: order("o2", "newbie"), transaction: trade("t2", "o2", "newbie", 8), storeId: STORE_ID });
  await check("no Shopify customer yet: one is made and credited", async () => {
    const before = shop.customers.length;
    await credit.sendIssuedCreditToShopify(STORE_ID, newEntry!);
    assert.equal(shop.customers.length, before + 1);
    assert.equal(shop.customers[shop.customers.length - 1]!.balance, 8);
  });

  const downEntry = await issueTradeCreditForBuyback({ order: order("o3", "alex"), transaction: trade("t3", "o3", "alex", 5), storeId: STORE_ID });
  await check("Shopify down: a warning, and the entry says it failed", async () => {
    shop.down = true;
    const r = await credit.sendIssuedCreditToShopify(STORE_ID, downEntry!);
    shop.down = false;
    assert.match(r.warning ?? "", /not added in Shopify/);
    assert.equal((await dataStore.getTradeCreditEntry(downEntry!.id))?.shopify?.status, "failed");
    assert.equal(match.balance, 705.27);
  });

  console.log("reopening the order takes it back");
  await check("the credit comes off in Shopify", async () => {
    const r = await credit.reverseStoreCreditForOrder({ orderId: "o1", storeId: STORE_ID });
    assert.equal(r.warnings.length, 0);
    assert.equal(match.balance, 675.27);
  });
  await check("credit that never reached Shopify is not taken from it", async () => {
    const r = await credit.reverseStoreCreditForOrder({ orderId: "o3", storeId: STORE_ID });
    assert.equal(r.reversals.length, 1);
    assert.equal(match.balance, 675.27);
  });
  await check("already spent: Shopify refuses, staff is told", async () => {
    const riley = shop.customers.find((c) => c.displayName === "Riley New")!;
    adjust(riley.id, -6);
    const r = await credit.reverseStoreCreditForOrder({ orderId: "o2", storeId: STORE_ID });
    assert.equal(r.warnings.length, 1);
    assert.match(r.warnings[0]!, /could not be taken back/);
    assert.equal(riley.balance, 2);
  });

  console.log("spending credit on a ticket");
  await check("taken from Shopify, once per ticket", async () => {
    const r = await credit.spendStoreCreditOnTicket({ storeId: STORE_ID, customerId: "alex", ticketId: "k1", ticketNumber: "T-1", amount: 25 });
    assert.equal(r.ok, true);
    assert.equal(match.balance, 650.27);
    await credit.spendStoreCreditOnTicket({ storeId: STORE_ID, customerId: "alex", ticketId: "k1", ticketNumber: "T-1", amount: 25 });
    assert.equal(match.balance, 650.27);
  });
  await check("more than the balance is refused", async () => {
    const r = await credit.spendStoreCreditOnTicket({ storeId: STORE_ID, customerId: "sam", ticketId: "k2", amount: 41 });
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.balance, 40);
  });
  await check("no Shopify customer: refused with a way to fix it", async () => {
    const r = await credit.spendStoreCreditOnTicket({ storeId: STORE_ID, customerId: "nobody", ticketId: "k3", amount: 1 });
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.error : "", /Link them/);
  });

  console.log("a store without the Shopify scopes");
  await dataStore.saveSettings({ ...settings, id: STORE_ID, shopifyIntegration: { ...connected, lastTestScopes: ["read_products"] } as never });
  await check("keeps the app's own ledger", async () => {
    const calls = shop.calls.length;
    const result = await credit.getCustomerStoreCredit(STORE_ID, "alex");
    assert.equal(result.source, "app");
    assert.equal(shop.calls.length, calls, "Shopify is not called");
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
