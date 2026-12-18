import type { NextRequest } from "next/server";
import { jsonError, jsonOk, handleRouteError } from "@/lib/api-utils";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { authorizeDeckEditorV1 } from "../authorize";
import { stockAddsForDeck } from "@/lib/professor-deck-editor/stock-adds";

const COLORS = new Set(["W", "U", "B", "R", "G"]);

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const auth = await authorizeDeckEditorV1(req, slug);
    if (auth.error) return auth.error;
    if (!checkRateLimit("stock-adds:" + auth.customerId, 20, 60000))
      return jsonError("Please pause before trying again.", 429);
    const body = await req.json().catch(() => null);
    const identity = Array.isArray(body?.identity)
      ? [...new Set(body.identity.filter((color: unknown) => typeof color === "string" && COLORS.has(color)))]
      : [];
    const names = Array.isArray(body?.names)
      ? body.names
          .filter((name: unknown) => typeof name === "string" && name.trim() && name.length <= 160)
          .slice(0, 120)
      : [];
    const commanders = Array.isArray(body?.commanders)
      ? body.commanders
          .filter((name: unknown) => typeof name === "string" && name.trim() && name.length <= 160)
          .slice(0, 3)
      : [];
    if (!names.length) return jsonError("The deck list is required.", 400);
    const cards = await stockAddsForDeck({ slug, identity, names, commanders });
    return jsonOk({ cards });
  } catch (error) {
    return handleRouteError(error);
  }
}
