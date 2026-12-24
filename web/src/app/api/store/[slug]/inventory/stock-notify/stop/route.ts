import type { NextRequest } from "next/server";
import { emailCardStop } from "@/lib/inventory/stock-notify-store";

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
async function handle(req: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const query = req.nextUrl.searchParams;
  const id = query.get("id") ?? "",
    token = query.get("token") ?? "";
  const confirm = req.method === "POST";
  const manage = "/s/" + encodeURIComponent(slug) + "/collection?watchlist=1";
  let card: string | null = null,
    failed = false;
  try {
    // Mail scanners follow GET links. Only a submitted confirmation can opt out.
    if (!confirm || (await req.formData()).get("confirm") === "stop")
      card = await emailCardStop(slug, id, token, confirm);
  } catch {
    failed = true;
  }
  const title = failed
    ? "Please try again"
    : !card
    ? "This link is no longer active"
    : confirm
    ? "Alerts turned off"
    : "Turn off restock alerts?";
  const body = failed
    ? "We couldn’t confirm your settings. Please try again."
    : !card
    ? "Sign in to your collection to check your current watchlist."
    : (confirm ? "You won’t receive more restock emails for " : "Stop restock emails for ") +
      "<strong>" +
      escapeHtml(card) +
      "</strong> at this store, including other printings. Your other cards stay as they are.";
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><style>
body{background:#0a121d;color:#eef3fa;font:16px/1.55 system-ui;margin:0;display:grid;place-items:center;min-height:95dvh}
main{margin:16px;padding:clamp(18px,5vw,38px);border-radius:18px;background:#132331;max-width:435px;border:1px solid #344d61;box-shadow:0 20px 60px #0005}
h1{font:28px Georgia,serif;margin:10px 0}p{color:#ccdae6}small{letter-spacing:.14em;color:#f8bf78}a{color:#ffbf80}button{font:600 16px system-ui;cursor:pointer;border:none;border-radius:8px;background:#ffa451;color:#211102;padding:13px;width:100%;margin:6px 0 20px}
</style></head><body><main><small>MY COLLECTION · WATCHLIST</small><h1>${title}</h1><p>${body}</p>
${
  card && !confirm
    ? '<form method="post"><button name="confirm" value="stop">Turn off alerts for this card</button></form>'
    : ""
}
<a href="${escapeHtml(manage)}">Manage watchlist or pause all alerts</a></main></body></html>`,
    {
      status: failed ? 503 : card ? 200 : 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      },
    }
  );
}
export const GET = handle;
export const POST = handle;
