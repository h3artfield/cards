import Link from "next/link";
import { printingReviewHref, type PriceNewsEntry, type PriceNewsReview } from "@/lib/pricing/news-review";
import type { WizardsSignalType } from "@/lib/magic-news/types";

const kind: Record<WizardsSignalType, string> = {
  ban: "Ban", unban: "Unban", restriction: "Restriction", unrestriction: "Restriction lifted",
  game_changer_added: "Game Changer added", game_changer_removed: "Game Changer removed",
  reprint: "Reprint", rules_update: "Rules update", card_news: "Card news",
};

function date(iso?: string | null) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "Date unknown";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function money(value: number | null) {
  return value != null && Number.isFinite(value) ? "$" + value.toFixed(2) : "Unset";
}

function NewsRow({ signal, rows }: PriceNewsEntry) {
  return (
    <article className="border-t border-slate-200 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-base font-bold text-slate-900">{signal.cardName || signal.title}</h4>
        <p className="text-xs font-medium text-indigo-300">{kind[signal.type]}{signal.format && " · " + signal.format}</p>
      </div>
      <p className="mt-1 text-sm text-slate-800">{signal.fact}</p>
      <p className="mt-1 text-xs leading-5 text-slate-600">
        <a href={signal.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-300 underline underline-offset-2">
          {signal.cardName ? signal.title : "Read the Wizards announcement"} ↗
        </a>
        {" · Published " + date(signal.publishedAt)}
        {signal.effectiveAt && " · Effective " + date(signal.effectiveAt)}
        {" · Checked " + date(signal.verifiedAt)}
      </p>
      <div className="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-sm leading-6 text-slate-700">
        <strong className="text-slate-900">
          {signal.direction === "up" ? "Possible price increase" : signal.direction === "down" ? "Possible price decrease" : "Price impact unclear"}
        </strong>
        {signal.rationale && " · " + signal.rationale}
        {signal.uncertainty && <p className="text-slate-600">{signal.uncertainty}</p>}
      </div>
      <ul className="divide-y divide-slate-200">
        {rows.map((row) => (
          <li key={row.itemId} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 text-sm">
            <div className="min-w-44 flex-1">
              <p className="font-medium text-slate-900">{row.set || row.displayName}{row.number && " #" + row.number}</p>
              <p className="text-xs text-slate-600">{[row.condition, row.finish, row.location, row.quantity + " available"].filter(Boolean).join(" · ")}</p>
            </div>
            <div className="min-w-20">
              <p className="text-xs text-slate-600">Shelf{row.locked && " · Locked"}</p>
              <p className="font-semibold tabular-nums text-slate-900">{money(row.listPrice)}</p>
            </div>
            <div className="min-w-28">
              <p className="text-xs text-slate-600">Market · {date(row.marketPriceAt)}</p>
              <p className="font-semibold tabular-nums text-slate-900">{money(row.marketPrice)}</p>
            </div>
            <Link prefetch={false} href={printingReviewHref(row.itemId)}
              aria-label={"Review price for " + [row.displayName, row.set, row.number, row.condition, row.finish].filter(Boolean).join(" ")}
              className="rounded-lg border border-indigo-600 px-3 py-2 text-sm font-medium text-indigo-300 hover:bg-indigo-100">
              Review price →
            </Link>
          </li>
        ))}
      </ul>
    </article>
  );
}

export function PriceNewsList({ data }: { data: PriceNewsReview }) {
  const matched = data.entries.filter(({ rows }) => rows.length);
  const other = data.entries.filter(({ rows }) => !rows.length);
  if (!data.entries.length) return <p className="mt-2 text-sm text-slate-600">No verified Wizards announcements are available for review yet.</p>;
  return (
    <>
      <p role="status" className="mb-4 mt-1 text-sm text-slate-600">
        {matched.length ? [
          matched.length + (matched.length === 1 ? " announcement match" : " announcement matches"),
          data.matchedPrintings + (data.matchedPrintings === 1 ? " inventory row" : " inventory rows"),
          data.availableCopies + (data.availableCopies === 1 ? " available copy" : " available copies"),
        ].join(" · ") : "No available copies matched these announcements by Oracle ID or exact Magic card name."}
      </p>
      {matched.map((entry) => <NewsRow key={entry.signal.id} {...entry} />)}
      {other.length > 0 && (
        <details open={!matched.length} className="border-t border-slate-200">
          <summary className="cursor-pointer py-3 text-sm font-medium text-slate-700">
            Announcements without a matching printing ({other.length})
          </summary>
          {other.map((entry) => <NewsRow key={entry.signal.id} {...entry} />)}
        </details>
      )}
    </>
  );
}
