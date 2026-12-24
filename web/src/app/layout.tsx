import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { Cinzel, DM_Sans, Geist } from "next/font/google";
import "./globals.css";
import "@/components/professor/storefront-light-deck.css";
import { CustomerProvider } from "@/context/CustomerContext";
import { StorefrontThemeToggle } from "@/components/StorefrontThemeToggle";

const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Display face for the Professor's MTG surfaces. Magic's own Beleren is
// proprietary; Cinzel is the closest free Trajan revival and carries the same
// inscribed-capital feel. Deliberately paired with Geist rather than a body
// serif: these screens run to 11px data rows, where a serif costs more
// legibility than the theme gains.
const cinzel = Cinzel({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  display: "swap",
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Card Scanner 9000 — Faster card shop buyback processing",
  description:
    "Card Scanner 9000 helps trading card stores scan, identify, price, and review customer buyback orders faster.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const light = (await cookies()).get("tgl-storefront-theme")?.value === "light";
  return (
    <html
      lang="en"
      data-storefront={light ? "light" : undefined}
      className={`${geist.variable} ${cinzel.variable} ${dmSans.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-gray-50 text-gray-900">
        <script
          dangerouslySetInnerHTML={{
            __html:
              `if (/\\/decks\\/[^/]+\\/?$/.test(location.pathname) || /\\/inventory\\/professor\\/build\\/?$/.test(location.pathname)) {
                try { history.scrollRestoration = 'manual' } catch {}
                window.scrollTo(0, 0);
                // The storefront owns page scroll. Bring the loader into view before hydration.
                if (window.parent !== window && document.referrer) {
                  try {
                    window.parent.postMessage({source: 'tgl-singles', type: 'scroll'}, new URL(document.referrer).origin);
                  } catch {}
                }
              }`,
          }}
        />
        <CustomerProvider>
          {children}
          <StorefrontThemeToggle initialTheme={light ? "light" : "dark"} />
        </CustomerProvider>
      </body>
    </html>
  );
}
