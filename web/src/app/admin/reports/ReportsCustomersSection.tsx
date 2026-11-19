"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { adminFetch } from "@/lib/api-client";
import { useAdmin } from "@/context/AdminContext";
import { isTestCustomer, matchCustomers, pickerCustomers } from "@/lib/shop-tickets/customer-picker";
import { isShopifyCustomerId } from "@/lib/shopify/customer-id";
import { askAssistantAbout, assistantIsListening, watchAssistantListening } from "@/lib/shop-assistant/open-request";
import type {
  Customer,
  TradeCreditBalance,
  TradeCreditEntry,
} from "@/lib/types";

function creditEntryLabel(entry: TradeCreditEntry): string {
  if (entry.type === "issued") {
    return entry.orderNumber ? `Order ${entry.orderNumber}` : "Credit added";
  }
  if (entry.type === "spent") return entry.note ?? "Spent in store";
  return entry.note ?? "Adjustment";
}

/**
 * Opens the store assistant with this customer picked. Shown only while the assistant is on the page.
 * It sends nothing: the assistant opens and the person types the question.
 */
function AskAssistantButton({ customerId }: { customerId: string }) {
  const listening = useSyncExternalStore(watchAssistantListening, assistantIsListening, () => false);
  if (!listening) return null;
  return (
    <button
      type="button"
      className="mt-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-slate-50"
      onClick={() => {
        askAssistantAbout(customerId);
      }}
    >
      Ask the assistant about this customer
    </button>
  );
}

type ShopifyCreditCustomerView = { id: string; name: string; email?: string; phone?: string };
type ShopifyCreditInfo = {
  customer: ShopifyCreditCustomerView | null;
  linkedBy?: "match" | "staff";
  more: boolean;
};

function shopifyCustomerText(customer: ShopifyCreditCustomerView): string {
  return [customer.name, customer.email, customer.phone].filter(Boolean).join(" · ");
}

/** Which Shopify customer the balance is read from, and a way to pick another. */
function ShopifyCreditLink({
  customerId,
  info,
  onLinked,
}: {
  customerId: string;
  info: ShopifyCreditInfo;
  onLinked: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ShopifyCreditCustomerView[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/admin/customers/${encodeURIComponent(customerId)}/shopify-customer`;
  const fromShopify = isShopifyCustomerId(customerId);

  useEffect(() => {
    const query = q.trim();
    if (!open || query.length < 2) return;
    let active = true;
    const timer = setTimeout(() => {
      adminFetch(`${base}?q=${encodeURIComponent(query)}`)
        .then(async (res) => {
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "Shopify search failed");
          if (active) {
            setHits(data.customers ?? []);
            setError(null);
          }
        })
        .catch((err) => {
          if (active) setError(err instanceof Error ? err.message : "Shopify search failed");
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, q, base]);

  async function pick(hit: ShopifyCreditCustomerView) {
    setBusy(true);
    setError(null);
    try {
      const res = await adminFetch(base, { method: "PUT", body: JSON.stringify({ shopifyCustomerId: hit.id }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not link the customer");
      setOpen(false);
      onLinked();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not link the customer");
    } finally {
      setBusy(false);
    }
  }

  if (fromShopify) {
    return (
      <p className="mb-2 text-xs text-slate-600">
        {info.customer ? "Store credit from Shopify." : "This customer is no longer in Shopify."}
      </p>
    );
  }

  return (
    <div className="mb-2 text-xs text-slate-600">
      {info.customer ? (
        <p>
          Store credit from Shopify: <span className="font-medium text-slate-800">{shopifyCustomerText(info.customer)}</span>
          {info.linkedBy === "staff" ? " (picked by staff)" : " (matched by email or phone)"}
        </p>
      ) : (
        <p className="text-amber-700">
          No Shopify customer has this email or phone, so no store credit shows. Pick the right Shopify customer.
        </p>
      )}
      <button type="button" className="mt-1 font-medium text-indigo-700 underline" onClick={() => setOpen((v) => !v)}>
        {open ? "Cancel" : info.customer ? "Not the right customer?" : "Find in Shopify"}
      </button>
      {open ? (
        <div className="mt-2">
          <input
            type="search"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Shopify name, email, or phone"
            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs"
          />
          {error ? <p className="mt-1 text-red-600">{error}</p> : null}
          {q.trim().length >= 2 && hits.length ? (
            <ul className="mt-1 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void pick(hit)}
                    className="w-full px-2 py-1.5 text-left hover:bg-slate-50 disabled:opacity-60"
                  >
                    {shopifyCustomerText(hit)}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Staff view of one customer's credit, so the counter can answer questions. */
function CustomerCreditHistory({ customerId }: { customerId: string }) {
  const [balance, setBalance] = useState<TradeCreditBalance | null>(null);
  const [entries, setEntries] = useState<TradeCreditEntry[]>([]);
  const [shopify, setShopify] = useState<ShopifyCreditInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    adminFetch(
      `/api/admin/customers/${encodeURIComponent(customerId)}/trade-credit`,
    )
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not load credit");
        if (!active) return;
        setError(null);
        setBalance(data.balance ?? null);
        setEntries((data.entries ?? []).slice().reverse());
        setShopify(
          data.source === "shopify"
            ? { customer: data.shopifyCustomer ?? null, linkedBy: data.linkedBy, more: Boolean(data.more) }
            : null,
        );
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load credit");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [customerId, reload]);

  if (loading) {
    return <p className="mt-2 text-xs text-slate-400">Loading credit…</p>;
  }
  if (error) {
    return <p className="mt-2 text-xs text-red-600">{error}</p>;
  }

  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
      {shopify ? (
        <ShopifyCreditLink customerId={customerId} info={shopify} onLinked={() => setReload((n) => n + 1)} />
      ) : null}
      <p className="text-sm">
        <span className="font-semibold text-slate-900">
          ${(balance?.balance ?? 0).toFixed(2)}
        </span>{" "}
        <span className="text-xs text-slate-500">
          available · ${(balance?.issued ?? 0).toFixed(2)} issued · $
          {(balance?.spent ?? 0).toFixed(2)} spent
        </span>
      </p>

      {shopify?.more ? (
        <p className="mt-1 text-[11px] text-slate-500">
          Issued and spent count the latest 100 entries; the balance is Shopify&apos;s full figure.
        </p>
      ) : null}
      {entries.length === 0 ? (
        <p className="mt-2 text-xs text-slate-500">No credit activity yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-200 text-xs">
          {entries.map((entry) => (
            <li key={entry.id} className="flex justify-between gap-3 py-1">
              <span className="min-w-0 truncate text-slate-700">
                {creditEntryLabel(entry)}
                <span className="ml-1 text-slate-400">
                  {new Date(entry.createdAt).toLocaleDateString()}
                </span>
              </span>
              <span
                className={
                  entry.amount >= 0
                    ? "shrink-0 text-emerald-700"
                    : "shrink-0 text-slate-700"
                }
              >
                {entry.amount >= 0 ? "+" : "−"}${Math.abs(entry.amount).toFixed(2)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const SHOWN_CUSTOMERS_MAX = 100;

export function ReportsCustomersSection({
  customerId = null,
}: {
  customerId?: string | null;
}) {
  const { loading: authLoading, activeStore } = useAdmin();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loadedStoreId, setLoadedStoreId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openCustomerId, setOpenCustomerId] = useState<string | null>(customerId);
  const [find, setFind] = useState("");
  const [sort, setSort] = useState<"name" | "newest">("name");
  /** Accounts the app's own tests made are left out unless asked for. */
  const [showTests, setShowTests] = useState(false);
  /** Set when the list holds the store's Shopify customers; `complete` is false when Shopify could not be read in full. */
  const [shopifyList, setShopifyList] = useState<{ complete: boolean } | null>(null);

  const storeId = activeStore?.id ?? null;
  // Switching stores puts the section back into its loading state on its own.
  const loading = authLoading || !storeId || loadedStoreId !== storeId;

  useEffect(() => {
    setOpenCustomerId(customerId);
  }, [customerId]);

  useEffect(() => {
    if (!customerId || loading) return;
    document.getElementById(`customer-${customerId}`)?.scrollIntoView({ block: "center" });
  }, [customerId, loading]);

  useEffect(() => {
    if (authLoading || !storeId) return;

    let active = true;
    adminFetch("/api/admin/customers?include=shopify")
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error ?? "Could not load customers");
        if (active) {
          setCustomers(d.customers ?? []);
          setShopifyList(d.shopify ? { complete: d.complete !== false } : null);
          setError(null);
        }
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Load failed");
      })
      .finally(() => {
        if (active) setLoadedStoreId(storeId);
      });

    return () => {
      active = false;
    };
  }, [authLoading, storeId]);

  // What the list shows: real customers unless asked for the test accounts too, narrowed by what was typed,
  // in the chosen order. A customer opened by a link from elsewhere is always in it.
  const testCount = customers.filter(isTestCustomer).length;
  const pool = showTests ? [...pickerCustomers(customers), ...customers.filter(isTestCustomer)] : pickerCustomers(customers);
  const ordered = sort === "newest" ? [...pool].sort((a, b) => (Date.parse(b.createdAt ?? "") || 0) - (Date.parse(a.createdAt ?? "") || 0)) : pool;
  const matched = matchCustomers(ordered, find);
  const linked = customerId ? customers.find((c) => c.id === customerId) : undefined;
  const withLinked = linked && !matched.some((c) => c.id === linked.id) ? [linked, ...matched] : matched;
  // A Shopify list runs to thousands; past this many, typing narrows it rather than the page growing.
  const shown = withLinked.slice(0, SHOWN_CUSTOMERS_MAX);

  if (loading) return <p className="text-slate-500">Loading customer report…</p>;
  if (error) {
    return (
      <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>
    );
  }

  return (
    <div>
      <p className="text-sm text-slate-600">
        {customers.length - testCount} customer{customers.length - testCount === 1 ? "" : "s"} at {activeStore?.storeName}
        {shopifyList ? ", from Shopify and the app" : ""}.
        {find.trim() ? ` ${matched.length} match “${find.trim()}”.` : ""}
        {withLinked.length > shown.length ? ` Showing the first ${shown.length}; type a name to narrow it.` : ""}
      </p>
      {shopifyList && !shopifyList.complete ? (
        <p className="mt-1 text-xs text-amber-700">
          Shopify&apos;s customer list could not be read in full just now, so some Shopify customers may be missing. Reload to try again.
        </p>
      ) : null}

      {customers.length > 0 ? (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <input
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder="Find a customer by name or email"
            aria-label="Find a customer"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value === "newest" ? "newest" : "name")}
            aria-label="Sort customers"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          >
            <option value="name">Name A–Z</option>
            <option value="newest">Newest first</option>
          </select>
          {testCount > 0 ? (
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={showTests} onChange={(e) => setShowTests(e.target.checked)} />
              Show {testCount} test account{testCount === 1 ? "" : "s"}
            </label>
          ) : null}
        </div>
      ) : null}
      {customers.length > 0 ? (
        <p className="mt-2 text-xs text-slate-500">
          For what a customer bought or sold to the store, ask the assistant: open the search box, choose &quot;About a
          customer…&quot;, and ask.
        </p>
      ) : null}

      {customers.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white px-8 py-12 text-center">
          <p className="text-lg font-medium text-slate-800">No customers yet</p>
          <p className="mt-2 text-sm text-slate-600">
            Customers sign up when they scan your store QR. Share the link from{" "}
            <Link href="/admin/settings" className="text-indigo-600 hover:underline">
              Settings
            </Link>
            .
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-2">
          {shown.length === 0 ? (
            <li className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-600">
              No customer matches. Check the spelling, or clear the box to see everyone.
            </li>
          ) : null}
          {shown.map((c) => (
            <li
              key={c.id}
              id={`customer-${c.id}`}
              className={`rounded-xl border bg-white px-4 py-3 text-sm shadow-sm ${
                openCustomerId === c.id
                  ? "border-indigo-300 ring-2 ring-indigo-100"
                  : "border-slate-200"
              }`}
            >
              <p className="font-medium text-slate-900">
                {c.firstName} {c.lastName}
              </p>
              <p className="text-slate-600">{c.email}</p>
              <p className="mt-1 text-xs text-slate-500">
                {c.phone}
                {c.createdAt && (
                  <>
                    {c.phone ? " · " : ""}
                    {isShopifyCustomerId(c.id) ? "Shopify customer since" : "Joined"} {new Date(c.createdAt).toLocaleDateString()}
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setOpenCustomerId(openCustomerId === c.id ? null : c.id)}
                className="mt-2 text-xs text-indigo-600 hover:underline"
              >
                {openCustomerId === c.id ? "Hide" : "Trade credit"}
              </button>
              {openCustomerId === c.id ? (
                <>
                  <CustomerCreditHistory customerId={c.id} />
                  <AskAssistantButton customerId={c.id} />
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
