"use client";

import { useEffect, useState } from "react";
import { adminFetch } from "@/lib/api-client";

type Usage = { spentMicro: number; capMicro: number; resetsOn: string; chatPriced: boolean; searchPriced: boolean };

const dollars = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;
const day = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/**
 * One line for the owner: what the assistant has spent this month, the cap,
 * and when it starts again. Shows nothing to anyone the route refuses.
 */
export function ShopAgentUsageLine() {
  const [usage, setUsage] = useState<Usage | null>(null);

  useEffect(() => {
    let cancelled = false;
    adminFetch("/api/admin/shop-assistant/usage")
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as Partial<Usage> | null;
        if (
          !cancelled &&
          data &&
          typeof data.spentMicro === "number" &&
          typeof data.capMicro === "number" &&
          typeof data.resetsOn === "string"
        ) {
          setUsage({
            spentMicro: data.spentMicro,
            capMicro: data.capMicro,
            resetsOn: data.resetsOn,
            chatPriced: data.chatPriced === true,
            searchPriced: data.searchPriced === true,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!usage) return null;
  return (
    <p className="text-sm text-slate-600">
      Assistant spending this month: {dollars(usage.spentMicro)} of {dollars(usage.capMicro)}. Starts again{" "}
      {day(usage.resetsOn)}.
      {!usage.chatPriced ? " AI chat is unavailable until its model pricing is configured. Setup guidance and shift reports are still available." : !usage.searchPriced ? " AI search is unavailable until its model pricing is configured." : ""}
    </p>
  );
}
