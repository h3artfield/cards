import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { jsonError, jsonOk } from "@/lib/api-utils";
import {
  canPersistResolvedVariant,
  claimPersistentVariant,
  readVariantAssignments,
  resolveMagicPrinting,
  saveVariantAssignment,
  staffCandidateView,
  valuatePersistentVariant,
  variantRegistryWritesEnabled,
  type MagicPrintingInput,
} from "@/lib/collectible-variant";
import { variantStaffSelectionEnabled } from "@/lib/collectible-variant/flags";
import { dataStore } from "@/lib/storage/data-store";
import { scryfallFetch, scryfallPost } from "@/lib/processing/scryfall-client";

type Choice = ReturnType<typeof staffCandidateView> & {
  fingerprint: string;
  image?: string;
  evidence: string;
};

function fromRaw(raw: Record<string, unknown>): MagicPrintingInput | null {
  const setCode = String(raw.set ?? "").trim();
  const collectorNumber = String(raw.collector_number ?? "").trim();
  const scryfallId = String(raw.id ?? "").trim();
  if (!setCode || !collectorNumber || !scryfallId) return null;
  const image = (raw.image_uris as { normal?: string } | undefined)?.normal;
  return {
    name: String(raw.name ?? ""),
    setCode,
    collectorNumber,
    scryfallId,
    finishes: Array.isArray(raw.finishes) ? raw.finishes.filter((row): row is string => typeof row === "string") : [],
    promoTypes: Array.isArray(raw.promo_types) ? raw.promo_types.filter((row): row is string => typeof row === "string") : [],
    frameEffects: Array.isArray(raw.frame_effects) ? raw.frame_effects.filter((row): row is string => typeof row === "string") : [],
    tcgplayerId: raw.tcgplayer_id != null ? String(raw.tcgplayer_id) : undefined,
    tcgplayerEtchedId: raw.tcgplayer_etched_id != null ? String(raw.tcgplayer_etched_id) : undefined,
    prices: raw.prices as MagicPrintingInput["prices"],
    productName: image,
  };
}

function choicesFor(raw: Record<string, unknown>): Choice[] {
  const printing = fromRaw(raw);
  if (!printing) return [];
  const resolution = resolveMagicPrinting(printing);
  if (resolution.candidates.length < 2) return [];
  return resolution.candidates.map((variant) => ({
    ...staffCandidateView(variant),
    fingerprint: variant.fingerprint,
    image: printing.productName,
    evidence: variant.evidence.map((note) => `${note.field}: ${note.detail}`).join(" · "),
  }));
}

async function loadPrintings(ids: string[]): Promise<Map<string, Record<string, unknown>>> {
  const found = new Map<string, Record<string, unknown>>();
  for (let offset = 0; offset < ids.length; offset += 75) {
    const chunk = ids.slice(offset, offset + 75);
    const res = await scryfallPost("https://api.scryfall.com/cards/collection", {
      identifiers: chunk.map((id) => ({ id })),
    });
    if (!res.ok) continue;
    const body = (await res.json()) as { data?: Record<string, unknown>[] };
    for (const raw of body.data ?? []) found.set(String(raw.id ?? ""), raw);
  }
  return found;
}

export async function POST(req: NextRequest) {
  const auth = requireAdminSession(req);
  if (auth instanceof Response) return auth;
  const scope = requireStoreScope(auth, req);
  if (scope instanceof Response) return scope;
  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    cards?: Array<{ cardId?: string; scryfallId?: string }>;
    cardId?: string;
    orderId?: string;
    fingerprint?: string;
    scryfallId?: string;
    operator?: string;
    variantId?: string;
    amount?: number;
    reason?: string;
    source?: string;
  };

  try {
    if (body.action === "candidates") {
      if (!variantStaffSelectionEnabled()) return jsonOk({ results: [], writesEnabled: variantRegistryWritesEnabled() });
      const cards = (body.cards ?? []).filter((card) => card.cardId && card.scryfallId).slice(0, 75);
      const printings = await loadPrintings([...new Set(cards.map((card) => card.scryfallId!))]);
      const assignments: Awaited<ReturnType<typeof readVariantAssignments>> = await readVariantAssignments(
        cards.map((card) => card.cardId!),
      ).catch(() => ({}));
      const results = cards.map((card) => {
        const raw = printings.get(card.scryfallId!);
        const options = raw ? choicesFor(raw) : [];
        return {
          cardId: card.cardId,
          options,
          needsStaff: options.length > 1,
          assignment: assignments[card.cardId!] ?? null,
        };
      });
      return jsonOk({ results, writesEnabled: variantRegistryWritesEnabled() });
    }

    if (body.action === "confirm") {
      if (!variantStaffSelectionEnabled()) return jsonError("Staff variant selection is disabled", 403);
      const cardId = body.cardId?.trim();
      const orderId = body.orderId?.trim();
      const fingerprint = body.fingerprint?.trim();
      const scryfallId = body.scryfallId?.trim();
      if (!cardId || !orderId || !fingerprint || !scryfallId) return jsonError("Card, order, and variant are required", 400);
      const res = await scryfallFetch(`https://api.scryfall.com/cards/${encodeURIComponent(scryfallId)}`);
      if (!res.ok) return jsonError("That printing could not be loaded", 404);
      const raw = (await res.json()) as Record<string, unknown>;
      const printing = fromRaw(raw);
      if (!printing) return jsonError("That printing is missing a collector number", 400);
      const resolution = resolveMagicPrinting(printing);
      const variant = resolution.candidates.find((row) => row.fingerprint === fingerprint);
      if (!variant || !canPersistResolvedVariant({ ...resolution, selected: variant })) {
        return jsonError("That choice is not a resolved variant", 400);
      }
      const treatment = variant.treatment.labels[0];
      const confirmed = await dataStore.confirmCardVariant(cardId, {
        fingerprint,
        treatment,
      });
      if (!variantRegistryWritesEnabled()) {
        return jsonOk({
          fingerprint,
          treatment: treatment ?? null,
          variantConfirmedAt: confirmed?.variantConfirmedAt ?? null,
          persisted: false,
        });
      }
      const stored = await claimPersistentVariant({ ...variant, automaticOfferEligible: variant.market.kind === "exact" });
      await saveVariantAssignment({
        cardId,
        orderId,
        variantId: stored.id,
        fingerprint: stored.fingerprint,
        operator: body.operator?.trim() || "staff",
      });
      return jsonOk({
        variantId: stored.id,
        fingerprint: stored.fingerprint,
        variantConfirmedAt: confirmed?.variantConfirmedAt ?? null,
        persisted: true,
      });
    }

    if (body.action === "valuate") {
      if (!variantStaffSelectionEnabled()) return jsonError("Staff variant selection is disabled", 403);
      if (!variantRegistryWritesEnabled()) return jsonError("Variant registry writes are disabled", 403);
      const variantId = body.variantId?.trim();
      const amount = Number(body.amount);
      const reason = body.reason?.trim();
      if (!variantId || !reason || !Number.isFinite(amount) || amount < 0) {
        return jsonError("A variant, amount, and reason are required", 400);
      }
      const manual = {
        amount,
        source: body.source?.trim() || "staff",
        reason,
        operator: body.operator?.trim() || "staff",
        at: new Date().toISOString(),
      };
      const stored = await valuatePersistentVariant(variantId, manual);
      if (body.cardId && body.orderId) {
        await saveVariantAssignment({
          cardId: body.cardId,
          orderId: body.orderId,
          variantId: stored.id,
          fingerprint: stored.fingerprint,
          operator: manual.operator,
          manual,
        });
      }
      return jsonOk({
        variantId: stored.id,
        marketKind: stored.market.kind,
        amount: stored.market.amount,
        automaticOfferEligible: false,
        appliedToOrder: false,
        appliedToInventory: false,
      });
    }

    return jsonError("Unknown variant action", 400);
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : "Variant request failed", 400);
  }
}
