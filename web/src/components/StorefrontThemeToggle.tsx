"use client";

import { usePathname } from "next/navigation";
import {useCustomer} from "@/context/CustomerContext";
import {usePlayerWorkspace} from "@/hooks/usePlayerWorkspace";
import { useEffect, useSyncExternalStore } from "react";

const STORAGE_KEY = "tgl-storefront-theme";

function readTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.storefront === "light" ? "light" : "dark";
}

function subscribe(onChange: () => void) {
  window.addEventListener("tgl-storefront-theme", onChange);
  return () => window.removeEventListener("tgl-storefront-theme", onChange);
}

function applyTheme(theme: "light" | "dark") {
  if (theme === "light") document.documentElement.dataset.storefront = "light";
  else delete document.documentElement.dataset.storefront;
  try {
    document.cookie = `${STORAGE_KEY}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
  } catch {
    // Embedded browsers can disable cookies. This tab still changes theme.
  }
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* private browsing */
  }
  window.dispatchEvent(new Event("tgl-storefront-theme"));
}

function isCustomerSurface(path: string): boolean {
  return (
    path.startsWith("/s/") ||
    path === "/orders" ||
    path.startsWith("/order/") ||
    path.startsWith("/sign-in") ||
    path.startsWith("/verify-email")
  );
}

/** Sliding light/dark switch. Dark is the default. */
export function StorefrontThemeSwitch({
  initialTheme = "dark",
  labelled = false,
}: {
  initialTheme?: "light" | "dark";
  labelled?: boolean;
}) {
  const theme = useSyncExternalStore(subscribe, readTheme, () => initialTheme);
  const {store}=useCustomer();
  const {values,put,owner}=usePlayerWorkspace(store?.slug??"");
  useEffect(()=>{
    if(values.theme && values.theme!==readTheme())applyTheme(values.theme);
  },[values.theme]);
  const light = theme === "light";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={light}
      aria-label="Light mode"
      title={light ? "Switch to night" : "Switch to daytime"}
      onClick={() => {
        const next=light?"dark":"light";
        applyTheme(next);
        if(owner)put("theme",next);
      }}
      className="inline-flex min-h-10 items-center gap-3 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
    >
      {labelled ? <span className="text-sm font-semibold">Light mode</span> : null}
      <span
        aria-hidden="true"
        className={`relative inline-flex h-7 w-12 shrink-0 items-center justify-between rounded-full border px-1.5 shadow-sm motion-safe:transition-colors ${
          light ? "border-[#34637c] bg-[#34637c]" : "border-[#8798a8] bg-[#172634]"
        }`}
      >
        <svg viewBox="0 0 20 20" width="14" height="14" fill="#f0f6ff">
          <path d="M13 1A9 9 0 1 0 19 13A9 9 0 0 1 13 1Z" />
        </svg>
        <svg
          viewBox="0 0 20 20"
          width="14"
          height="14"
          stroke="#ffda81"
          strokeWidth="1.5"
          strokeLinecap="round"
        >
          <circle cx="10" cy="10" r="3.6" fill="#ffda81" />
          <path d="M10 1v2m0 14v2M1 10h2m14 0h2M3.6 3.6 5 5m10 10 1.4 1.4M3.6 16.4 5 15M15 5l1.4-1.4" />
        </svg>
        <span
          className={`absolute left-0.5 top-0.5 h-[22px] w-[22px] rounded-full bg-[#fffdf8] shadow motion-safe:transition-transform ${
            light ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </span>
    </button>
  );
}

/** Top-right switch on the customer site. On a store page the phone uses the menu instead. */
export function StorefrontThemeToggle({ initialTheme = "dark" }: { initialTheme?: "light" | "dark" }) {
  const path = usePathname() ?? "";
  if (!isCustomerSurface(path)) return null;
  const inStoreMenu = path.startsWith("/s/");
  return (
    <div className={`storefront-floating-theme fixed top-1.5 right-3 z-40 ${inStoreMenu ? "hidden lg:block" : ""}`}>
      <StorefrontThemeSwitch initialTheme={initialTheme} />
    </div>
  );
}
