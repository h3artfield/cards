import type { Metadata } from "next";
import { resolveStoreBySlug } from "@/lib/deck-builder/deck-builder-service";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { COLLECTIONS } from "@/lib/firebase/collections";
import { isCardLinkKeyV1, cardLinkUrlV1 } from "@/lib/inventory/card-link-key";
import { inventoryEffectiveQuantity } from "@/lib/inventory/status";
import { inventoryImageProxyPath } from "@/lib/inventory/resolve-display-image";
import { storePublicMetadata } from "@/lib/store-metadata";
import type { InventoryItem } from "@/lib/types";
import { publicSinglesBaseUrl } from "@/lib/store-inventory/public-singles-url";
import { CardJsonLd } from "./CardJsonLd";

const PUBLIC_BASE = publicSinglesBaseUrl();

async function itemForKey(storeId: string, key: string): Promise<InventoryItem | null> {
  const db = getAdminFirestore();
  if (!db || !isCardLinkKeyV1(key)) return null;
  const snap = await db
    .collection(COLLECTIONS.inventory)
    .where("storeId", "==", storeId)
    .where("cardLinkKey", "==", key)
    .limit(1)
    .get();
  return (snap.docs[0]?.data() as InventoryItem | undefined) ?? null;
}

function shelfName(item: InventoryItem): string {
  return (
    item.productName?.trim() ||
    item.displayName.split(" — ")[0]?.trim() ||
    item.displayName
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; key: string }>;
}): Promise<Metadata> {
  const { slug, key } = await params;
  const store = await resolveStoreBySlug(slug).catch(() => null);
  const storeName = store?.storeName?.trim() || null;
  const item = store
    ? await itemForKey(store.id, key.trim().toLowerCase()).catch(() => null)
    : null;
  const cardName = item ? shelfName(item) : null;
  if (!cardName) return storePublicMetadata({ storeName });
  const url = cardLinkUrlV1(PUBLIC_BASE, slug, key.trim().toLowerCase());
  const image = item
    ? `${PUBLIC_BASE}${inventoryImageProxyPath(slug, item.id)}`
    : undefined;
  const meta = storePublicMetadata({
    storeName,
    title: `${cardName} — ${storeName ?? "Singles"}`,
    description: `${cardName} in stock at ${storeName ?? "our shop"}. See price, condition, and quantity on hand.`,
  });
  return {
    ...meta,
    openGraph: {
      ...meta.openGraph,
      url,
      ...(image ? { images: [{ url: image }] } : {}),
      type: "website",
    },
  };
}

export default async function CardLinkLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string; key: string }>;
}) {
  const { slug, key } = await params;
  const store = await resolveStoreBySlug(slug).catch(() => null);
  const item = store
    ? await itemForKey(store.id, key.trim().toLowerCase()).catch(() => null)
    : null;
  const storeName = store?.storeName?.trim() || "The Game Lodge";
  const url = cardLinkUrlV1(PUBLIC_BASE, slug, key.trim().toLowerCase());

  return (
    <>
      {item ? (
        <CardJsonLd
          name={shelfName(item)}
          storeName={storeName}
          url={url}
          image={`${PUBLIC_BASE}${inventoryImageProxyPath(slug, item.id)}`}
          price={item.listPrice}
          availability={
            inventoryEffectiveQuantity(item) > 0 ? "InStock" : "OutOfStock"
          }
        />
      ) : null}
      {children}
    </>
  );
}
