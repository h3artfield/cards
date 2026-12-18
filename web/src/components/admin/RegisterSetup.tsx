"use client";
import { useState } from "react";
import { adminFetch } from "@/lib/api-client";
import { registerNames, type RegisterProvider } from "@/lib/register-provider";
import { ShopifyIntegrationSettings } from "./ShopifyIntegrationSettings";
import { PosConnectionTest } from "./PosConnectionTest";
import { PosExport } from "./PosExport";

export function RegisterSetup({
  storeId,
  provider,
  onSaved,
}: {
  storeId: string;
  provider?: RegisterProvider;
  onSaved: (value: RegisterProvider) => void;
}) {
  const [choice, choose] = useState(provider);
  const [busy, setBusy] = useState(false);
  const [notice, notify] = useState("");
  async function save() {
    if (!choice || busy) return;
    setBusy(true);
    try {
      const res = await adminFetch("/api/admin/settings", {
        method: "PATCH",
        body: JSON.stringify({ storeId, posProvider: choice }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save this register.");
      onSaved(choice);
      notify("Register saved. Return to shop setup to review progress.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      id="integration"
      className="mt-6 max-w-3xl scroll-mt-24 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-800"
    >
      <h3 className="text-lg font-bold">How do you take payment?</h3>
      <p className="my-2">
        Choose Shopify for connected checkout. For any other register, shoppers can reserve cards and pay in
        your store. Record payment on your register, then complete the pickup here.
      </p>
      {storeId !== "the-game-lodge" && (
        <>
          <div className="my-4 flex flex-wrap gap-2">
            {(Object.keys(registerNames) as RegisterProvider[]).map((key) => (
              <button
                key={key}
                type="button"
                disabled={busy}
                aria-pressed={choice === key}
                onClick={() => {
                  choose(key);
                  notify("");
                }}
                className={
                  "rounded-lg border px-4 py-3 font-semibold " +
                  (choice === key
                    ? "border-teal-900 bg-teal-900 text-white"
                    : "border-slate-300 bg-white text-slate-800")
                }
              >
                {registerNames[key]}
              </button>
            ))}
          </div>
          {choice && choice !== "shopify" && (
            <p className="mb-4 rounded-lg bg-amber-50 p-3 text-[#473008]">
              Payments and stock changes in {choice === "standalone" ? "your shop" : registerNames[choice]}{" "}
              won’t sync automatically. Reconcile external sales before offering those copies for pickup.
            </p>
          )}
          <button
            type="button"
            className="rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white disabled:opacity-50"
            onClick={save}
            disabled={!choice || busy || choice === provider}
          >
            {busy ? "Saving…" : "Save register"}
          </button>
          <a className="ml-3 underline" href="#setup">
            Back to shop setup
          </a>
          <p role="status" className="mt-2">
            {notice}
          </p>
        </>
      )}
      {provider === choice && provider === "shopify" && <ShopifyIntegrationSettings />}
      {provider === choice && (provider === "square" || provider === "clover") && (
        <PosConnectionTest key={provider} provider={provider} storeId={storeId} />
      )}
      {provider === choice && provider && provider !== "shopify" && <PosExport storeId={storeId} />}
    </section>
  );
}
