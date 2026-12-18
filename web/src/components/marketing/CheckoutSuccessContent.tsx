"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MarketingShell } from "@/components/marketing/MarketingShell";

export function CheckoutSuccessContent() {
  const router = useRouter();
  const [state, setState] = useState<"checking" | "pending" | "active" | "unavailable">("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function check(remaining: number) {
      try {
        const response = await fetch("/api/admin/me", {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (data.session?.role !== "store" || !data.subscription) {
          setState("unavailable");
        } else if (data.subscriptionActive) {
          setState("active");
          timer = setTimeout(() => router.replace("/admin/settings#setup"), 1500);
        } else if (remaining > 0) {
          timer = setTimeout(() => void check(remaining - 1), 3000);
        } else {
          setState("pending");
        }
      } catch {
        if (!controller.signal.aborted) setState("unavailable");
      }
    }
    void check(10);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [router, attempt]);

  return (
    <MarketingShell>
      <div className="mx-auto max-w-lg px-4 py-16 text-center sm:px-6">
        <h1 className="text-3xl font-bold text-slate-900">Store subscription</h1>
        <p role="status" className="mt-4 text-slate-600">
          {state === "checking" && "Checking your store’s subscription status…"}
          {state === "active" && "Your subscription is active. Opening store setup…"}
          {state === "pending" &&
            "Activation is still pending. If you completed checkout, check again before starting another payment."}
          {state === "unavailable" &&
            "We couldn’t confirm your subscription. Check that you’re signed in to the right store."}
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
          {state === "active" && (
            <Link
              href="/admin/settings#setup"
              className="rounded-xl bg-violet-600 px-6 py-3 text-sm font-semibold text-white"
            >
              Continue to store setup
            </Link>
          )}
          {(state === "unavailable" || state === "pending") && (
            <button
              type="button"
              onClick={() => {
                setState("checking");
                setAttempt((n) => n + 1);
              }}
              className="rounded-xl bg-violet-600 px-6 py-3 text-sm font-semibold text-white"
            >
              Check again
            </button>
          )}
          <Link
            href="/billing"
            className="rounded-xl border border-slate-300 px-6 py-3 text-sm font-semibold text-slate-800"
          >
            Manage billing
          </Link>
        </div>
      </div>
    </MarketingShell>
  );
}
