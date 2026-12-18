"use client";

import { useState } from "react";
import { useCustomer } from "@/context/CustomerContext";
import { pickupContactProblem } from "@/lib/pickup/contact";

export function PickupContact({ cart = false, children }: { cart?: boolean; children?: React.ReactNode }) {
  const { customer, setCustomer } = useCustomer();
  const [editing, edit] = useState(false);
  const [busy, pending] = useState(false);
  const [error, fail] = useState("");
  const [saved, confirmSave] = useState(false);
  if (!customer) return null;
  const missing = !!pickupContactProblem(customer);
  const required = cart && missing;
  const field =
    "mt-1 block w-full rounded-lg border border-slate-400 bg-white px-3 py-2 text-base text-[#172831]";
  return (
    <>
      <section className="pickup-contact my-3 rounded-xl border border-[var(--line)] bg-[var(--ink-800)] p-4 text-left text-sm text-[var(--text-hi)]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Pickup contact</h2>
          {!editing && !required && (
            <button
              type="button"
              className="py-1 font-semibold underline underline-offset-4"
              onClick={() => {
                edit(true);
                confirmSave(false);
                fail("");
              }}
            >
              {missing ? "Add details" : "Edit details"}
            </button>
          )}
        </div>
        {editing || required ? (
          <form
            className="mt-2 space-y-3"
            onSubmit={async (event) => {
              event.preventDefault();
              if (busy) return;
              const body = Object.fromEntries(new FormData(event.currentTarget));
              pending(true);
              fail("");
              try {
                const res = await fetch("/api/customers/me", {
                  method: "PATCH",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(body),
                });
                const data = await res.json();
                if (!res.ok || !data.customer) throw new Error(data.error || "Could not save your details.");
                setCustomer(data.customer);
                edit(false);
                confirmSave(true);
              } catch (e) {
                fail(e instanceof Error ? e.message : "Try again.");
              } finally {
                pending(false);
              }
            }}
          >
            <p>The shop uses this number to reach you about pickup. Changes save to your account.</p>
            <div className="grid grid-cols-2 gap-2">
              <label>
                First name
                <input
                  className={field}
                  name="firstName"
                  autoComplete="given-name"
                  required
                  defaultValue={customer.firstName}
                  maxLength={80}
                />
              </label>
              <label>
                Last name
                <input
                  className={field}
                  name="lastName"
                  autoComplete="family-name"
                  defaultValue={customer.lastName}
                  maxLength={80}
                />
              </label>
            </div>
            <label className="block">
              Phone number
              <input
                className={field}
                type="tel"
                name="phone"
                autoComplete="tel"
                required
                maxLength={30}
                defaultValue={customer.phone}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button
              disabled={busy}
              className="rounded-lg bg-[#f6a453] px-4 py-2 font-semibold text-[#201709]"
              type="submit"
            >
              {busy ? "Saving…" : "Save details"}
            </button>
            {!required && (
              <button disabled={busy} className="ml-4 underline" type="button" onClick={() => edit(false)}>
                Cancel
              </button>
            )}
          </form>
        ) : (
          <>
            <p>
              {customer.firstName} {customer.lastName}
            </p>
            <p>{customer.phone || "Add a phone number to reserve cards for pickup."}</p>
            {saved && (
              <p role="status" className="mt-2 font-semibold">
                Details saved.{cart ? " You can now reserve your cards." : ""}
              </p>
            )}
          </>
        )}
      </section>
      {!editing && children}
    </>
  );
}
