"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { adminFetch } from "@/lib/api-client";

export type VariantChoice = {
  fingerprint: string;
  name: string;
  setAndNumber: string;
  finish: string;
  treatment: string;
  price?: number;
  priceSource?: string;
  priceKind: string;
  status: string;
  warning?: string;
  image?: string;
  evidence: string;
};

export function VariantChoices({
  cardId,
  orderId,
  scryfallId,
  options,
  savedFingerprint,
  operator,
  onConfirmed,
}: {
  cardId: string;
  orderId: string;
  scryfallId: string;
  options: VariantChoice[];
  savedFingerprint?: string;
  operator: string;
  onConfirmed?: (patch: {
    variantFingerprint: string;
    variantTreatment?: string;
    variantConfirmedAt?: string;
  }) => void;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [chosen, setChosen] = useState(savedFingerprint ?? "");
  const [variantId, setVariantId] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = options.find((option) => option.fingerprint === chosen);
  useEffect(() => {
    if (savedFingerprint) setChosen(savedFingerprint);
  }, [savedFingerprint]);

  async function confirm(option: VariantChoice) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await adminFetch("/api/admin/variants", {
        method: "POST",
        body: JSON.stringify({
          action: "confirm",
          cardId,
          orderId,
          scryfallId,
          fingerprint: option.fingerprint,
          operator,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save that variant");
      setChosen(option.fingerprint);
      setVariantId(String(data.variantId ?? ""));
      const treatment = typeof data.treatment === "string" ? data.treatment : option.treatment;
      onConfirmed?.({
        variantFingerprint: option.fingerprint,
        variantTreatment: treatment && treatment !== "None" ? treatment : undefined,
        variantConfirmedAt: typeof data.variantConfirmedAt === "string" ? data.variantConfirmedAt : undefined,
      });
      setMessage(
        option.price == null
          ? `Confirmed ${treatment === "None" ? option.finish : treatment}. This finish has no exact price, so the card waits for a value. Scanning will keep this choice.`
          : `Confirmed ${treatment === "None" ? option.finish : treatment}. Scanning will keep this choice.`,
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not save that variant");
    } finally {
      setBusy(false);
    }
  }

  async function valuate() {
    const value = Number(amount);
    if (!variantId || !reason.trim() || !Number.isFinite(value)) {
      setMessage("Confirm the variant, then enter an amount and a reason.");
      return;
    }
    setBusy(true);
    try {
      const res = await adminFetch("/api/admin/variants", {
        method: "POST",
        body: JSON.stringify({
          action: "valuate",
          variantId,
          cardId,
          orderId,
          amount: value,
          reason,
          source: "staff",
          operator,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not save that value");
      setMessage("Manual value saved on the variant. It was not applied to the order or the shelf.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not save that value");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-slate-300 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Physical variant</p>
      <p className="mt-1 text-sm text-slate-700">More than one finish exists. Choose one now. A scan that is still running will keep that choice.</p>
      <ul className="mt-2 space-y-2">
        {options.map((option) => (
          <li key={option.fingerprint} className="rounded-lg border border-slate-200 p-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {option.name} · {option.setAndNumber}
                </p>
                <p className="text-sm text-slate-700">
                  {option.treatment === "None" ? option.finish : option.treatment} · language unconfirmed
                </p>
                <p className="text-sm text-slate-700">
                  {option.price != null ? `Exact ${option.priceSource ?? "provider"} price $${option.price.toFixed(2)}` : option.warning ?? "Exact price unavailable"}
                </p>
                <p className="text-xs text-slate-500">{option.evidence}</p>
              </div>
              <Button disabled={busy} variant={chosen === option.fingerprint ? "primary" : "secondary"} onClick={() => void confirm(option)}>
                {chosen === option.fingerprint ? "Confirmed" : "Use this"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {selected && selected.price == null ? (
        <div className="mt-3">
          <p className="text-sm text-slate-700">Manual value. This is not a provider price and does not change the order.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              placeholder="Market value"
              className="w-32 rounded-lg border border-slate-300 px-2 py-2 text-sm"
            />
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Source or reason"
              className="min-w-48 flex-1 rounded-lg border border-slate-300 px-2 py-2 text-sm"
            />
            <Button disabled={busy} variant="secondary" onClick={() => void valuate()}>
              Save manual value
            </Button>
          </div>
        </div>
      ) : null}
      {message ? <p className="mt-2 text-sm text-slate-700">{message}</p> : null}
    </div>
  );
}
