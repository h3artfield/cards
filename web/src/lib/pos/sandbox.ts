// Server-side only. Never put credentials in URLs, app data, diagnostics or the preview.
export type SandboxProvider = "square" | "clover";
export type CatalogPreview = { provider: SandboxProvider; items: { name: string; sku: string | null }[] };
const LIMIT = 5;

export class SandboxError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const invalid = () =>
  new SandboxError("The sandbox returned an unexpected catalog. Check your test account and try again.", 502);

function preview(provider: SandboxProvider, body: unknown, token: string): CatalogPreview {
  if (!record(body) || body.error || body.errors || body.message) throw invalid();
  const rows = provider === "square" ? body.objects : body.elements;
  // Square can omit repeated fields on an empty catalog.
  if (provider === "square" && Object.keys(body).length === 0) return { provider, items: [] };
  if (!Array.isArray(rows)) throw invalid();
  const items: CatalogPreview["items"] = [];
  const text = (field: unknown) =>
    typeof field === "string" && !field.includes(token) ? field.trim().slice(0, 120) || null : null;
  for (const row of rows) {
    if (!record(row)) throw invalid();
    if (row.deleted === true || row.is_deleted === true) continue;
    if (provider === "square") {
      if (row.type !== "ITEM" || !record(row.item_data)) throw invalid();
      const variants = row.item_data.variations;
      const first = Array.isArray(variants) ? variants.find((v) => record(v) && !v.is_deleted) : null;
      const sku =
        record(first) && record(first.item_variation_data) ? text(first.item_variation_data.sku) : null;
      items.push({ name: text(row.item_data.name) ?? "Unnamed item", sku });
    } else {
      if (typeof row.id !== "string" && typeof row.name !== "string") throw invalid();
      items.push({ name: text(row.name) ?? "Unnamed item", sku: text(row.sku) });
    }
    if (items.length === LIMIT) break;
  }
  return { provider, items };
}

export async function testCatalog(input: unknown): Promise<CatalogPreview> {
  if (!record(input) || (input.provider !== "square" && input.provider !== "clover")) {
    throw new SandboxError("Choose Square or Clover.");
  }
  const { provider } = input;
  const token = typeof input.token === "string" ? input.token.trim() : "";
  if (!/^[!-~]{1,4096}$/.test(token))
    throw new SandboxError("Enter the sandbox access token without a Bearer prefix.");
  const merchantId = typeof input.merchantId === "string" ? input.merchantId.trim() : "";
  if (provider === "clover" && !/^[a-zA-Z0-9]{13}$/.test(merchantId)) {
    throw new SandboxError("Enter the 13-character Clover test merchant ID.");
  }

  // https://developer.squareup.com/reference/square/catalog-api/list-catalog
  // https://docs.clover.com/dev/reference/inventorygetitems
  const url =
    provider === "square"
      ? "https://connect.squareupsandbox.com/v2/catalog/list?types=ITEM"
      : `https://apisandbox.dev.clover.com/v3/merchants/${merchantId}/items?limit=${LIMIT}`;
  const signal = AbortSignal.timeout(10000);
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "error",
      cache: "no-store",
      signal,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "CardScanner9000/1.0 (sandbox catalog preview)",
        ...(provider === "square" ? { "Square-Version": "2026-11-18" } : {}),
      },
    });
    if (!response.ok) {
      await response.body?.cancel();
      switch (response.status) {
        case 401:
        case 403:
        case 404:
          throw new SandboxError(
            provider === "square"
              ? "Square rejected the request. Check the sandbox token and ITEMS_READ access."
              : "Clover rejected the request. Check the sandbox merchant ID, test token and Read Inventory permission.",
            422,
          );
        case 429:
          throw new SandboxError("The sandbox is busy. Wait a minute before trying again.", 429);
        default:
          throw new SandboxError("The sandbox could not return the catalog. Try again later.", 502);
      }
    }
    if (
      response.status !== 200 ||
      !response.headers.get("content-type")?.toLowerCase().includes("application/json")
    )
      throw invalid();
    return preview(provider, await response.json(), token);
  } catch (err) {
    if (err instanceof SandboxError) throw err;
    if (signal.aborted) throw new SandboxError("The sandbox timed out. Try again.", 504);
    throw new SandboxError(
      "Could not read the sandbox catalog. Check the test connection and try again.",
      502,
    );
  }
}
