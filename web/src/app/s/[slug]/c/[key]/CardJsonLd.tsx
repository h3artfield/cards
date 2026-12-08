/** Server-friendly Product JSON-LD for in-stock card deep links. */
export function CardJsonLd({
  name,
  storeName,
  url,
  image,
  price,
  availability,
}: {
  name: string;
  storeName: string;
  url: string;
  image?: string | null;
  price?: number | null;
  availability: "InStock" | "OutOfStock";
}) {
  const data = {
    "@context": "https://schema.org",
    "@type": "Product",
    name,
    brand: { "@type": "Brand", name: storeName },
    url,
    ...(image ? { image } : {}),
    offers: {
      "@type": "Offer",
      url,
      priceCurrency: "USD",
      ...(price != null && Number.isFinite(price) ? { price: price.toFixed(2) } : {}),
      availability: `https://schema.org/${availability}`,
      seller: { "@type": "Organization", name: storeName },
    },
  };
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}
