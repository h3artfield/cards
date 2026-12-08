"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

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
  document.cookie = `${STORAGE_KEY}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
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
  const light = theme === "light";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={light}
      aria-label="Light mode"
      onClick={() => applyTheme(light ? "dark" : "light")}
      className="inline-flex items-center gap-3"
    >
      {labelled ? (
        <span className="text-sm font-semibold">Light mode</span>
      ) : null}
      <span
        className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${
          light ? "border-[#e07f2f] bg-[#e07f2f]" : "border-[#8a8175] bg-[#1c1814]"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-[#fffdf8] shadow transition-transform ${
            light ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </span>
    </button>
  );
}

/** Top-right switch on the customer site. On a store page the phone uses the menu instead. */
export function StorefrontThemeToggle({
  initialTheme = "dark",
}: {
  initialTheme?: "light" | "dark";
}) {
  const path = usePathname() ?? "";
  if (!isCustomerSurface(path)) return null;
  const inStoreMenu = path.startsWith("/s/");
  return (
    <div className={`fixed top-3 right-3 z-40 ${inStoreMenu ? "hidden sm:block" : ""}`}>
      <StorefrontThemeSwitch initialTheme={initialTheme} />
    </div>
  );
}
