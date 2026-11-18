"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AdminLayout } from "@/components/AdminLayout";
import { OrderStatusBadge } from "@/components/OrderStatusBadge";
import { adminFetch } from "@/lib/api-client";
import { useAdmin } from "@/context/AdminContext";
import { usePollingWhenVisible } from "@/hooks/use-polling";
import type { BuybackOrder, Customer } from "@/lib/types";
import type { OrderReportSummary } from "@/lib/reports/store-strategic-report";
import {
  BOUGHT_RESULTS,
  BOUGHT_SORTS,
  OPEN_SORTS,
  closedAt,
  filterBoughtBuybacks,
  filterOpenBuybacks,
  isClosedBuyback,
  storeDayKey,
  openedAt,
  paidAmount,
  type BoughtResult,
  type BoughtSort,
  type BuybackListRow,
  type OpenSort,
} from "@/lib/admin/buyback-order-list";
import { describeOrderPipeline, type OrderPipelineState } from "@/lib/processing/order-pipeline-status";
import {
  SALES_CHANNEL_FILTERS,
  SALES_SORTS,
  filterAndSortSaleOrders,
  type SaleOrder,
  type SalesChannelFilter,
  type SalesSort,
} from "@/lib/admin/sales-orders";

interface EnrichedOrder {
  order: BuybackOrder;
  customer: Customer | null;
  cardCount: number;
  cardsProcessedCount: number;
  reportSummary?: OrderReportSummary;
}

type Row = BuybackListRow & { source: EnrichedOrder };

type OrdersTab = "open" | "bought" | "sold";

const INPUT =
  "rounded-lg border border-[var(--line)] bg-[var(--ink-800)] px-3 py-1.5 text-sm text-[var(--text-hi)] shadow-sm focus:border-[var(--accent-lo)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-lo)]";

function customerName(customer: Customer | null): string {
  return customer ? `${customer.firstName} ${customer.lastName}`.trim() || customer.email : "";
}

function daysAgoKey(days: number): string {
  return storeDayKey(new Date(Date.now() - days * 86_400_000).toISOString())!;
}

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default function AdminOrdersPage() {
  const { loading: authLoading, activeStore } = useAdmin();
  const [orders, setOrders] = useState<EnrichedOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<OrdersTab>("open");

  const loadOrders = useCallback(async () => {
    const r = await adminFetch("/api/admin/orders");
    const d = await r.json();
    setOrders(d.orders ?? []);
  }, []);

  useEffect(() => {
    if (authLoading || !activeStore) return;
    setLoading(true);
    void loadOrders().finally(() => setLoading(false));
  }, [authLoading, activeStore, loadOrders]);

  const rows: Row[] = useMemo(
    () =>
      orders.map((source) => ({
        order: source.order,
        customerName: customerName(source.customer),
        cardCount: source.cardCount,
        source,
      })),
    [orders],
  );

  const openCount = rows.filter((r) => !isClosedBuyback(r.order.status)).length;
  const closedCount = rows.length - openCount;
  const hasWorkingOrders = rows.some(
    (r) => r.order.status === "submitted" || r.order.status === "processing",
  );

  usePollingWhenVisible(
    loadOrders,
    hasWorkingOrders ? 5_000 : 15_000,
    !authLoading && !!activeStore && tab !== "sold",
  );

  return (
    <AdminLayout>
      <div>
        <h2 className="text-2xl font-bold text-[var(--text-hi)]">Orders</h2>
        {activeStore && <p className="mt-1 text-sm text-[var(--text-lo)]">{activeStore.storeName}</p>}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-4 border-b border-[var(--line-subtle)]" role="tablist">
        <TabButton active={tab === "open"} onClick={() => setTab("open")} label="Open buybacks" count={loading ? undefined : openCount} />
        <TabButton active={tab === "bought"} onClick={() => setTab("bought")} label="Bought" count={loading ? undefined : closedCount} />
        <TabButton active={tab === "sold"} onClick={() => setTab("sold")} label="Sold" />
      </div>

      {tab === "sold" ? (
        <SoldView />
      ) : loading ? (
        <p className="mt-6 text-[var(--text-lo)]">Loading orders…</p>
      ) : orders.length === 0 ? (
        <EmptyBox title="No buyback orders yet">
          Customers scan your store QR code to create orders. Print the QR from{" "}
          <Link href="/admin/settings" className="text-[var(--accent)] hover:underline">
            Settings & QR
          </Link>
          .
        </EmptyBox>
      ) : tab === "open" ? (
        <OpenView rows={rows} onChanged={loadOrders} />
      ) : (
        <BoughtView rows={rows} />
      )}
    </AdminLayout>
  );
}

function OpenView({ rows, onChanged }: { rows: Row[]; onChanged: () => Promise<void> }) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<OpenSort>("newest");
  const visible = filterOpenBuybacks(rows, { search, sort }) as Row[];

  return (
    <>
      <Filters>
        <SearchBox value={search} onChange={setSearch} placeholder="Order number or customer" />
        <SortSelect value={sort} onChange={(v) => setSort(v as OpenSort)} options={OPEN_SORTS} />
      </Filters>
      {visible.length === 0 ? (
        <EmptyBox title={search ? "No open orders match" : "No open orders"}>
          {search ? "Try a different search." : "Paid and cancelled buybacks are under Bought."}
        </EmptyBox>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--line-subtle)] bg-[var(--ink-800)]">
          <table className="min-w-full text-sm">
            <thead className="bg-[var(--ink-750)] text-left text-xs uppercase tracking-wide text-[var(--text-lo)]">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Started</th>
                <th className="px-4 py-3 text-right">Cards</th>
                <th className="px-4 py-3">Where it is</th>
                <th className="px-4 py-3 text-right">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <OpenOrderRow key={row.order.id} row={row} onChanged={onChanged} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const STATE_TONE: Record<OrderPipelineState, string> = {
  customer_adding: "bg-[var(--ink-750)] text-[var(--text)]",
  processing: "bg-sky-900/40 text-sky-200",
  stuck: "bg-amber-900/50 text-amber-200",
  failed: "bg-red-900/50 text-red-200",
  no_cards: "bg-amber-900/50 text-amber-200",
  ready: "bg-emerald-900/40 text-emerald-200",
  declined: "bg-[var(--ink-750)] text-[var(--text)]",
  closed: "bg-[var(--ink-750)] text-[var(--text-lo)]",
};

function OpenOrderRow({ row, onChanged }: { row: Row; onChanged: () => Promise<void> }) {
  const { order, cardCount, cardsProcessedCount } = row.source;
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<"retry" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pipeline = describeOrderPipeline({ order, cardCount, cardsProcessedCount });
  const panelId = `order-panel-${order.id}`;

  async function act(action: "retry_processing" | "cancel_sale") {
    if (action === "cancel_sale") {
      const ok = window.confirm(
        `Cancel order ${order.orderNumber}${row.customerName ? ` for ${row.customerName}` : ""}? Nothing will be bought and it moves to Bought as cancelled.`,
      );
      if (!ok) return;
    }
    setBusy(action === "cancel_sale" ? "cancel" : "retry");
    setError(null);
    try {
      const res = await adminFetch(`/api/admin/orders/${order.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        setError(d.error ?? "That didn't work. Try again.");
        return;
      }
      await onChanged();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Fragment>
      <tr className="border-t border-[var(--line-subtle)] hover:bg-[var(--ink-750)]">
        <td className="px-4 py-3">
          <Link
            href={`/admin/orders/${order.id}`}
            className="font-semibold text-[var(--accent)] hover:text-[var(--accent-hi)] hover:underline"
          >
            {order.orderNumber}
          </Link>
        </td>
        <td className="px-4 py-3 font-medium text-[var(--text-hi)]">{row.customerName || "—"}</td>
        <td className="px-4 py-3 text-xs text-[var(--text)]">{shortDate(openedAt(row))}</td>
        <td className="px-4 py-3 text-right tabular-nums">{cardCount}</td>
        <td className="px-4 py-3">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-controls={panelId}
            className={`rounded-full px-2.5 py-1 text-left text-xs font-medium hover:underline ${STATE_TONE[pipeline.state]}`}
          >
            {pipeline.headline}
          </button>
        </td>
        <td className="px-4 py-3 text-right">
          <div className="flex justify-end gap-2">
            {pipeline.canRetry && (
              <ActionButton onClick={() => void act("retry_processing")} disabled={busy !== null}>
                {busy === "retry" ? "Retrying…" : "Retry"}
              </ActionButton>
            )}
            {pipeline.canCancel && (
              <ActionButton onClick={() => void act("cancel_sale")} disabled={busy !== null} danger>
                {busy === "cancel" ? "Cancelling…" : "Cancel"}
              </ActionButton>
            )}
          </div>
        </td>
      </tr>
      {(expanded || error) && (
        <tr id={panelId}>
          <td colSpan={6} className="px-4 pb-4 pt-1">
            {expanded && (
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-[var(--text)]">
                {pipeline.details.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
            {error && (
              <p role="alert" className="mt-2 text-sm text-red-300">
                {error}
              </p>
            )}
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function BoughtView({ rows }: { rows: Row[] }) {
  const [result, setResult] = useState<BoughtResult>("all");
  const [fromDay, setFromDay] = useState(() => daysAgoKey(29));
  const [toDay, setToDay] = useState(() => daysAgoKey(0));
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<BoughtSort>("newest");
  const visible = filterBoughtBuybacks(rows, { result, fromDay, toDay, search, sort }) as Row[];
  const totalPaid = visible.reduce((sum, r) => sum + paidAmount(r), 0);

  return (
    <>
      <Filters>
        <DateRange from={fromDay} to={toDay} onFrom={setFromDay} onTo={setToDay} />
        <label className="flex items-center gap-2 text-sm text-[var(--text)]">
          <span className="font-medium">Show</span>
          <select value={result} onChange={(e) => setResult(e.target.value as BoughtResult)} className={INPUT}>
            {BOUGHT_RESULTS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <SearchBox value={search} onChange={setSearch} placeholder="Order number or customer" />
        <SortSelect value={sort} onChange={(v) => setSort(v as BoughtSort)} options={BOUGHT_SORTS} />
      </Filters>
      <p className="mt-3 text-sm text-[var(--text)]" aria-live="polite">
        {visible.length} order{visible.length === 1 ? "" : "s"}, {money(totalPaid)} paid
      </p>
      {visible.length === 0 ? (
        <EmptyBox title="No finished buybacks in this range">Widen the dates or clear the search.</EmptyBox>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--line-subtle)] bg-[var(--ink-800)]">
          <table className="min-w-full text-sm">
            <thead className="bg-[var(--ink-750)] text-left text-xs uppercase tracking-wide text-[var(--text-lo)]">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Finished</th>
                <th className="px-4 py-3 text-right">Cards</th>
                <th className="px-4 py-3">Reports</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Market</th>
                <th className="px-4 py-3 text-right">Paid</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const { order, customer, cardCount, reportSummary } = row.source;
                return (
                  <tr key={order.id} className="border-t border-[var(--line-subtle)] hover:bg-[var(--ink-750)]">
                    <td className="px-4 py-3">
                      <Link
                        href={`/admin/orders/${order.id}`}
                        className="font-medium text-[var(--accent)] hover:text-[var(--accent-hi)] hover:underline"
                      >
                        {order.orderNumber}
                      </Link>
                      {reportSummary?.topSummary && (
                        <p className="mt-1 max-w-xs text-xs text-[var(--text-lo)] line-clamp-2">{reportSummary.topSummary}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {row.customerName || "—"}
                      {customer?.email && <span className="block text-xs text-[var(--text-lo)]">{customer.email}</span>}
                    </td>
                    <td className="px-4 py-3 text-xs">{shortDate(closedAt(row))}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{cardCount}</td>
                    <td className="px-4 py-3">
                      {reportSummary && reportSummary.analyzed > 0 ? (
                        <span className="text-xs text-[var(--text)]">
                          <span className="font-medium text-emerald-300">{reportSummary.buy} buy</span>
                          {" · "}
                          <span className="font-medium text-red-300">{reportSummary.pass} pass</span>
                          {reportSummary.review > 0 && <> · {reportSummary.review} review</>}
                        </span>
                      ) : (
                        <span className="text-xs text-[var(--text-lo)]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <OrderStatusBadge status={order.status} />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{money(order.totalMarketEstimate ?? 0)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{money(paidAmount(row))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function SoldView() {
  const { activeStore } = useAdmin();
  const [fromDay, setFromDay] = useState(() => daysAgoKey(29));
  const [toDay, setToDay] = useState(() => daysAgoKey(0));
  const [channel, setChannel] = useState<SalesChannelFilter>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SalesSort>("newest");
  const [sales, setSales] = useState<SaleOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!activeStore || !fromDay || !toDay) return;
    let live = true;
    setSales(null);
    setError(null);
    void (async () => {
      const res = await adminFetch(`/api/admin/sales?from=${fromDay}&to=${toDay}`);
      const d = (await res.json().catch(() => ({}))) as { orders?: SaleOrder[]; error?: string };
      if (!live) return;
      if (!res.ok) {
        setError(d.error ?? "Couldn't load sales.");
        setSales([]);
      } else {
        setSales(d.orders ?? []);
      }
    })();
    return () => {
      live = false;
    };
  }, [activeStore, fromDay, toDay]);

  const visible = useMemo(
    () => filterAndSortSaleOrders(sales ?? [], { channel, search, sort }),
    [sales, channel, search, sort],
  );
  const total = visible.reduce((sum, o) => sum + o.total, 0);
  const cards = visible.reduce((sum, o) => sum + o.cardCount, 0);

  function toggle(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <>
      <Filters>
        <DateRange from={fromDay} to={toDay} onFrom={setFromDay} onTo={setToDay} />
        <label className="flex items-center gap-2 text-sm text-[var(--text)]">
          <span className="font-medium">Where</span>
          <select value={channel} onChange={(e) => setChannel(e.target.value as SalesChannelFilter)} className={INPUT}>
            {SALES_CHANNEL_FILTERS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <SearchBox value={search} onChange={setSearch} placeholder="Card, ticket or customer" />
        <SortSelect value={sort} onChange={(v) => setSort(v as SalesSort)} options={SALES_SORTS} />
      </Filters>

      {sales === null ? (
        <p className="mt-6 text-[var(--text-lo)]">Loading sales…</p>
      ) : error ? (
        <p role="alert" className="mt-6 text-sm text-red-300">
          {error}
        </p>
      ) : (
        <>
          <p className="mt-3 text-sm text-[var(--text)]" aria-live="polite">
            {visible.length} sale{visible.length === 1 ? "" : "s"}, {cards} card{cards === 1 ? "" : "s"}, {money(total)}
          </p>
          {visible.length === 0 ? (
            <EmptyBox title="No sales in this range">Widen the dates or clear the filters.</EmptyBox>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--line-subtle)] bg-[var(--ink-800)]">
              <table className="min-w-full text-sm">
                <thead className="bg-[var(--ink-750)] text-left text-xs uppercase tracking-wide text-[var(--text-lo)]">
                  <tr>
                    <th className="px-4 py-3">Sold</th>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Where</th>
                    <th className="px-4 py-3 text-right">Cards</th>
                    <th className="px-4 py-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((o) => {
                    const open = expanded.has(o.key);
                    const panelId = `sale-${o.key}`;
                    return (
                      <Fragment key={o.key}>
                        <tr className="border-t border-[var(--line-subtle)] hover:bg-[var(--ink-750)]">
                          <td className="px-4 py-3 text-xs">{shortDate(o.at)}</td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => toggle(o.key)}
                              aria-expanded={open}
                              aria-controls={panelId}
                              className="text-left font-medium text-[var(--accent)] hover:text-[var(--accent-hi)] hover:underline"
                            >
                              {o.label}
                            </button>
                            {o.inferred && (
                              <span className="block text-xs text-[var(--text-lo)]">From a Shopify stock drop, no order on file</span>
                            )}
                          </td>
                          <td className="px-4 py-3">{o.customerName || "—"}</td>
                          <td className="px-4 py-3 text-xs">{channelLabel(o.channel)}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{o.cardCount}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{money(o.total)}</td>
                        </tr>
                        {open && (
                          <tr id={panelId}>
                            <td colSpan={6} className="px-4 pb-4 pt-1">
                              <ul className="space-y-0.5 text-sm text-[var(--text)]">
                                {o.lines.map((l, i) => (
                                  <li key={i} className="flex justify-between gap-4">
                                    <span>
                                      {l.quantity > 1 ? `${l.quantity} × ` : ""}
                                      {l.name}
                                      {l.setName ? <span className="text-[var(--text-lo)]"> · {l.setName}</span> : null}
                                      {l.condition ? <span className="text-[var(--text-lo)]"> · {l.condition}</span> : null}
                                    </span>
                                    <span className="tabular-nums">{money(l.quantity * l.unitPrice)}</span>
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}

function channelLabel(channel: SaleOrder["channel"]): string {
  switch (channel) {
    case "in_store":
      return "In store";
    case "shopify":
      return "Shopify";
    case "tcgplayer":
      return "TCGplayer";
    case "ebay":
      return "eBay";
    default:
      return "Other";
  }
}

function Filters({ children }: { children: React.ReactNode }) {
  return <div className="mt-4 flex flex-wrap items-end gap-3">{children}</div>;
}

function DateRange({
  from,
  to,
  onFrom,
  onTo,
}: {
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
}) {
  return (
    <>
      <label className="flex items-center gap-2 text-sm text-[var(--text)]">
        <span className="font-medium">From</span>
        <input type="date" value={from} max={to} onChange={(e) => onFrom(e.target.value)} className={INPUT} />
      </label>
      <label className="flex items-center gap-2 text-sm text-[var(--text)]">
        <span className="font-medium">To</span>
        <input type="date" value={to} min={from} onChange={(e) => onTo(e.target.value)} className={INPUT} />
      </label>
    </>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="flex items-center gap-2 text-sm text-[var(--text)]">
      <span className="font-medium">Search</span>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${INPUT} w-56`} />
    </label>
  );
}

function SortSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: ReadonlyArray<{ id: string; label: string }>;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-[var(--text)]">
      <span className="font-medium">Sort</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={INPUT}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ActionButton({
  children,
  onClick,
  disabled,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg border px-3 py-1 text-xs font-medium transition disabled:opacity-50 ${
        danger
          ? "border-red-800 text-red-200 hover:bg-red-900/40"
          : "border-[var(--line)] text-[var(--text-hi)] hover:bg-[var(--ink-700)]"
      }`}
    >
      {children}
    </button>
  );
}

function EmptyBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-6 rounded-xl border border-dashed border-[var(--line)] bg-[var(--ink-800)] px-8 py-12 text-center">
      <p className="text-lg font-medium text-[var(--text-hi)]">{title}</p>
      <p className="mt-2 text-sm text-[var(--text)]">{children}</p>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count?: number;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`-mb-px border-b-2 px-1 pb-3 text-sm font-medium transition ${
        active
          ? "border-[var(--accent)] text-[var(--accent-hi)]"
          : "border-transparent text-[var(--text-lo)] hover:border-[var(--line)] hover:text-[var(--text-hi)]"
      }`}
    >
      {label}
      {count !== undefined && (
        <span
          className={`ml-1.5 rounded-full px-1.5 py-0.5 text-xs ${
            active ? "bg-[var(--accent-wash)] text-[var(--accent-hi)]" : "bg-[var(--ink-750)] text-[var(--text)]"
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );
}
