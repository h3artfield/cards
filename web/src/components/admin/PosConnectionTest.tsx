"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { adminFetch } from "@/lib/api-client";
import type { CatalogPreview, SandboxProvider } from "@/lib/pos/sandbox";

type Props = { provider: SandboxProvider; storeId: string };

export function PosConnectionTest(props: Props) {
  // Switching shops or providers discards both the inputs and the last catalog.
  return <TestForm key={props.storeId + ":" + props.provider} {...props} />;
}

function TestForm({ provider, storeId }: Props) {
  const token = useRef<HTMLInputElement>(null);
  const merchant = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<CatalogPreview | null>(null);
  const square = provider === "square";
  const label = square ? "Square" : "Clover";
  useEffect(() => () => pending.current?.abort(), []);

  async function test(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token.current || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setPreview(null);
    const body = JSON.stringify({
      storeId,
      provider,
      merchantId: merchant.current?.value.trim(),
      token: token.current.value.trim(),
    });
    token.current.value = "";
    try {
      const response = await adminFetch("/api/admin/pos/test", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        body,
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Could not test the connection.");
      } else if (data.provider === provider && Array.isArray(data.items)) {
        setPreview(data);
      } else {
        setError("Unexpected preview. Refresh this page and try again.");
      }
    } catch {
      if (!controller.signal.aborted) setError("Could not reach the connection test. Please try again.");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const field = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900";
  return (
    <form
      method="post"
      autoComplete="off"
      onSubmit={test}
      className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800"
    >
      <h3 className="font-semibold text-slate-950">{label} sandbox preview</h3>
      <p>
        Use a test account only. This checks catalog access and previews up to five products. It does not
        import items, update stock or save credentials.
      </p>
      <p className="text-xs text-slate-600">
        {square
          ? "Use a sandbox access token with ITEMS_READ."
          : "Use a test merchant token with Read Inventory permission."}{" "}
        <a
          className="font-medium text-indigo-700 underline"
          href={
            square
              ? "https://developer.squareup.com/docs/devtools/sandbox/overview"
              : "https://docs.clover.com/dev/docs/make-a-rest-api-call"
          }
          target="_blank"
          rel="noreferrer"
        >
          Sandbox instructions
        </a>
      </p>
      {!square && (
        <label className="block font-medium">
          Test merchant ID
          <input
            ref={merchant}
            required
            disabled={busy}
            spellCheck={false}
            className={field}
            pattern="[A-Za-z0-9]{13}"
            title="13 letters or digits"
            maxLength={13}
          />
        </label>
      )}
      <label className="block font-medium">
        {label} sandbox access token
        <input
          ref={token}
          type="password"
          required
          disabled={busy}
          maxLength={4096}
          autoComplete="off"
          spellCheck={false}
          className={field}
        />
      </label>
      <button
        type="submit"
        disabled={busy}
        className="rounded-lg bg-teal-800 px-4 py-2 font-semibold text-white hover:bg-teal-900 disabled:opacity-60"
      >
        {busy ? "Checking catalog…" : "Test sandbox connection"}
      </button>
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
      {preview && (
        <div className="border-t pt-3">
          <p role="status" className="font-semibold text-emerald-800">
            {label} sandbox access verified
          </p>
          {preview.items.length === 0 ? (
            <p>No products were returned on this page.</p>
          ) : (
            <table className="mt-2 w-full table-fixed break-words text-left text-sm">
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">{square ? "First variation SKU" : "SKU"}</th>
                </tr>
              </thead>
              <tbody>
                {preview.items.map((item, index) => (
                  <tr key={index} className="border-t">
                    <td className="py-2 pr-3">{item.name}</td>
                    <td>{item.sku ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <button type="button" className="mt-2 text-indigo-700 underline" onClick={() => setPreview(null)}>
            Clear preview
          </button>
        </div>
      )}
    </form>
  );
}
