"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { StorefrontThemeSwitch } from "@/components/StorefrontThemeToggle";

function readStorefrontTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.storefront === "light" ? "light" : "dark";
}

function subscribeStorefrontTheme(onChange: () => void) {
  window.addEventListener("tgl-storefront-theme", onChange);
  return () => window.removeEventListener("tgl-storefront-theme", onChange);
}

export type CustomerStoreNavTab =
  | "main-site"
  | "dashboard"
  | "shop"
  | "events"
  | "news"
  | "decks"
  | "collection"
  | "tokens"
  | "orders";

/**
 * The places a customer at a store actually goes.
 *
 * One tab strip on the dashboard, the shop, the calendar, decks and collection
 * so Events / Collection are not links you only find from the store home.
 * Events is always shown: if the store has not published a calendar yet, the
 * calendar page says so rather than hiding the tab and pretending events do
 * not exist.
 */
export function CustomerStoreNavV1({
  slug,
  active,
  loggedIn = true,
  variant = "dark",
  /** Phone dots only. Deck and scanner pages already have their own desktop links. */
  mobileOnly = false,
  /** Dashboard already lists the same places as buttons, so the desktop tab row is extra. */
  hideDesktop = false,
  /** Keep the tab row on screen at every width, including phones. */
  tabsAlways = false,
  hideMark = false,
  logoUrl,
  storeName,
}: {
  slug: string;
  active: CustomerStoreNavTab;
  loggedIn?: boolean;
  variant?: "dark" | "light";
  mobileOnly?: boolean;
  hideDesktop?: boolean;
  tabsAlways?: boolean;
  /** Check bracket is too narrow for the mark to sit beside Main site. */
  hideMark?: boolean;
  logoUrl?: string | null;
  storeName?: string;
}) {
  const storefrontTheme = useSyncExternalStore(
    subscribeStorefrontTheme,
    readStorefrontTheme,
    () => (variant === "light" ? "light" : "dark"),
  );
  const tone = variant === "light" || storefrontTheme === "light" ? "light" : "dark";
  const store = encodeURIComponent(slug);
  const mark = logoUrl || (slug === "the-game-lodge" ? "/brand/tgl-logo-wreath.png" : null);
  const title = storeName || (slug === "the-game-lodge" ? "The Game Lodge" : slug.replaceAll("-", " "));
  const collectionHref = loggedIn
    ? `/s/${store}/collection`
    : `/sign-in?store=${store}&return=${encodeURIComponent(`/s/${store}/collection`)}`;

  const tabs: { id: CustomerStoreNavTab; label: string; href: string }[] = [
    { id: "dashboard", label: "Dashboard", href: `/s/${store}` },
    { id: "shop", label: "Shop", href: `/s/${store}/inventory` },
    { id: "events", label: "Events", href: `/s/${store}/calendar` },
    { id: "news", label: "News", href: `/s/${store}/news` },
    { id: "collection", label: "My collection", href: collectionHref },
    {
      id: "tokens",
      label: "Token Creator",
      href: loggedIn
        ? `/s/${store}/tokens/create`
        : `/sign-in?store=${store}&return=${encodeURIComponent(`/s/${store}/tokens/create`)}`,
    },
    {
      id: "orders",
      label: "Orders",
      href: loggedIn
        ? "/orders"
        : `/sign-in?store=${store}&return=${encodeURIComponent("/orders")}`,
    },
  ];

  if (slug === "the-game-lodge" && !hideDesktop) {
    tabs.unshift({ id: "main-site", label: "← Main site", href: "https://thegamelodge.store/" });
  }

  const activeClass =
    tone === "light"
      ? "border-[#6B3410] text-[#6B3410]"
      : "border-[#f2913d] text-[#ffb06a]";
  const inactiveClass =
    tone === "light"
      ? "border-transparent text-[#3a3128] hover:border-[#cfc4b0] hover:text-[#14110e]"
      : "border-transparent text-[var(--text-lo)] hover:border-[var(--line)] hover:text-[var(--text-hi)]";
  const menuItemClass =
    tone === "light"
      ? "text-[#241c16] hover:bg-[#efe8db]"
      : "text-[var(--text-hi)] hover:bg-[var(--ink-700)]";
  const menuActiveClass =
    tone === "light" ? "bg-[#fff3e5] text-[#9a4e12]" : "bg-[var(--ink-700)] text-[#ffb06a]";
  const panelClass =
    tone === "light"
      ? "border-[#cfc4b0] bg-[#fffdf8]"
      : "border-[var(--line)] bg-[var(--ink-800)]";

  return (
    <>
      <nav
        className={`${mobileOnly || hideDesktop ? "hidden" : tabsAlways ? "flex overflow-x-auto" : "hidden lg:flex"} relative flex-nowrap items-center justify-start lg:justify-center gap-x-1 xl:gap-x-2 border-b py-1 lg:px-14 ${
          tone === "light" ? "border-[#cfc4b0]" : "border-[var(--line-subtle)]"
        }`}
        aria-label="Store"
      >
        {hideMark ? null : (
        <Link href={`/s/${store}`} className="hidden lg:flex absolute left-0 top-1/2 -translate-y-1/2 rounded-full" aria-label={title}>
          {mark ? <Image src={mark} alt="" width={40} height={40} unoptimized className="h-10 w-10 object-contain" /> : <span className="flex h-9 w-9 items-center justify-center rounded-full border border-current text-sm font-bold uppercase">{title.split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join("")}</span>}
        </Link>
        )}
        {tabs.map((tab) => (
          <Link
            key={tab.id}
            href={tab.href} target={tab.id === "main-site" ? "_top" : undefined}
            aria-current={tab.id === active ? "page" : undefined}
            className={`-mb-px flex min-h-11 items-center border-b-2 px-3 py-3 text-xs font-semibold uppercase tracking-wide whitespace-nowrap transition lg:px-2 xl:text-sm xl:px-3 ${
              tab.id === active ? activeClass : inactiveClass
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      {tabsAlways ? null : (
      <StoreNavMenu
        tabs={tabs}
        active={active}
        panelClass={panelClass}
        menuItemClass={menuItemClass}
        menuActiveClass={menuActiveClass}
        borderClass={tone === "light" ? "border-[#cfc4b0] text-[#241c16]" : "border-[var(--line-subtle)] text-[var(--text-hi)]"}
      />
      )}
    </>
  );
}

function StoreNavMenu({
  tabs,
  active,
  panelClass,
  menuItemClass,
  menuActiveClass,
  borderClass,
}: {
  tabs: { id: CustomerStoreNavTab; label: string; href: string }[];
  active: CustomerStoreNavTab;
  panelClass: string;
  menuItemClass: string;
  menuActiveClass: string;
  borderClass: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative flex justify-end border-b lg:hidden ${borderClass}`}>
      {active === "collection" && <span className="mr-auto self-center text-lg font-semibold">My collection</span>}
      <button
        type="button"
        className="flex min-h-11 min-w-11 items-center justify-center"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
          <circle cx="4.5" cy="11" r="2.2" fill="currentColor" />
          <circle cx="11" cy="11" r="2.2" fill="currentColor" />
          <circle cx="17.5" cy="11" r="2.2" fill="currentColor" />
        </svg>
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          className={`absolute right-0 top-full z-30 mt-1 w-56 border py-1 shadow-lg ${panelClass}`}
        >
          {tabs.map((tab) => (
            <Link
              key={tab.id}
              href={tab.href} target={tab.id === "main-site" ? "_top" : undefined}
              role="menuitem"
              aria-current={tab.id === active ? "page" : undefined}
              className={`block px-4 py-3 text-sm font-semibold ${
                tab.id === active ? menuActiveClass : menuItemClass
              }`}
              onClick={() => setOpen(false)}
            >
              {tab.label}
            </Link>
          ))}
          <div className={`flex justify-between border-t px-4 py-3 ${borderClass}`}>
            <StorefrontThemeSwitch labelled />
          </div>
        </div>
      ) : null}
    </div>
  );
}
