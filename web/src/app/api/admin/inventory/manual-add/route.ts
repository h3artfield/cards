import { NextRequest } from "next/server";
import { requireAdminSession, requireStoreScope } from "@/lib/admin-auth";
import { handleRouteError, jsonError, jsonOk } from "@/lib/api-utils";
import { invalidateStoreInventoryCache } from "@/lib/deck-builder/store-inventory-cache";
import { lookupScryfallPrintingById } from "@/lib/deck-builder/scryfall-printing-search";
import { linkInventoryRowToPrinting } from "@/lib/inventory/link-printing";
import {
  buildManualInventoryItem,
  ManualAddError,
  manualConditionText,
  manualLanguageV1,
  manualMergeNotice,
  inventoryPrintingName,
  resolveManualPrinting,
  type ManualFinish,
  type ManualLanguage,
  type ManualStockChannel,
} from "@/lib/inventory/manual-add";
import { quoteManualAddShelfPriceV1 } from "@/lib/inventory/manual-add-price";
import { fileInventoryOnShelf, putInventoryOnRegister } from "@/lib/inventory/put-on-register";
import { variantInventoryRefsEnabled } from "@/lib/collectible-variant/flags";
import { decideNewInventoryMatch, finishEvidence, stockRowFromInventory } from "@/lib/collectible-variant/match-new-stock";
import { commitNewStockQuantity } from "@/lib/inventory/new-stock-commit";
import { dataStore } from "@/lib/storage/data-store";
import type { CardCategory, ConditionEstimate } from "@/lib/types";

/**
 * Add stock a clerk entered by hand. Linking the Scryfall printing is a second
 * step on purpose: if the catalog lookup fails, the cards are still counted as
 * inventory and can be matched later from the catalog match queue.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = requireAdminSession(req);
    if (auth instanceof Response) return auth;
    const scope = requireStoreScope(auth, req);
    if (scope instanceof Response) return scope;

    const body = (await req.json().catch(() => ({}))) as {
      displayName?: string;
      setName?: string;
      cardNumber?: string;
      category?: CardCategory;
      condition?: ConditionEstimate;
      canonicalVariantId?: string;
      treatment?: string;
      expectedProductId?: string;
      quantity?: number;
      price?: number;
      unitCost?: number;
      scryfallId?: string;
      imageUrl?: string;
      finish?: ManualFinish;
      language?: ManualLanguage;
      channel?: ManualStockChannel;
    };

    // The printing's finishes and TCGplayer id are read here, from the catalog, not taken from the
    // browser: the id decides the card's QR code and which existing row its copies join.
    const scryfallId = body.scryfallId?.trim();
    const printing = scryfallId ? await lookupScryfallPrintingById(scryfallId) : null;
    const resolved = resolveManualPrinting(body.finish, printing);
    if ((body.treatment === "Rainbow Foil" && !resolved.rainbow) ||
        (body.expectedProductId && body.expectedProductId !== resolved.tcgplayerProductId)) {
      return jsonError("The selected product could not be verified. Choose the printing again.", 409);
    }
    const treatment = printing?.tcgplayerRainbowId ? undefined : body.treatment;
    const condition = body.condition ?? "NM";
    const channel: ManualStockChannel = body.channel === "instore" ? "instore" : "both";
    const language = manualLanguageV1(body.language);

    let price = Number(body.price ?? 0);
    let marketPrice: number | undefined;
    const specialty = typeof treatment === "string" && /surge|galaxy|textured|confetti|ripple|raised|halo|rainbow|step-and-compleat/i.test(treatment);
    if ((!Number.isFinite(price) || price <= 0) && specialty) {
      return jsonError("This finish has no exact price — enter a price by hand.", 400, { field: "price" });
    }
    // Empty / zero price: price from JustTCG the same way combined import does.
    const needsPrice = !Number.isFinite(price) || price <= 0;
    if (needsPrice || printing?.tcgplayerRainbowId) {
      const productId = resolved.tcgplayerProductId;
      if (!productId) {
        return jsonError(
          "No TCGplayer id on this printing — enter a price by hand.",
          400,
          { field: "price" },
        );
      }
      const quote = await quoteManualAddShelfPriceV1({
        tcgplayerProductId: productId,
        conditionText: manualConditionText(condition, resolved.finish, treatment, language),
      }).catch((error) => { if (needsPrice) throw error; return null; });
      if (needsPrice && !quote) {
        return jsonError(
          "Could not look up a market price for this card — enter a price by hand.",
          400,
          { field: "price" },
        );
      }
      if (quote && needsPrice) price = quote.shelfPrice;
      marketPrice = quote?.market;
    }

    const item = buildManualInventoryItem({
      storeId: scope.storeId,
      displayName: inventoryPrintingName(printing?.tcgplayerRainbowId ? printing.name : body.displayName ?? "", resolved.rainbow),
      setName: body.setName,
      cardNumber: body.cardNumber,
      category: body.category,
      condition,
      finish: resolved.finish,
      treatment,
      language,
      channel,
      tcgplayerProductId: resolved.tcgplayerProductId,
      rarity: resolved.rarity,
      quantity: Number(body.quantity ?? 1),
      price,
      marketPrice,
      unitCost: body.unitCost == null ? undefined : Number(body.unitCost),
      imageUrl: body.imageUrl,
      addedBy: auth.email,
    });

    // The same card already on file (same QR code): its count goes up; no second row, no second barcode.
    const inventory = await dataStore.getInventory(scope.storeId);
    const parsed = finishEvidence(item.cardLinkKey ?? "", `${item.displayName} ${item.tcgplayerCondition ?? ""}`);
    const decision = decideNewInventoryMatch({
      storeId: scope.storeId,
      cardLinkKey: item.cardLinkKey ?? "",
      canonicalVariantId: body.canonicalVariantId,
      condition: item.condition,
      providerProductId: item.tcgplayerProductId,
      setCode: item.setName,
      collectorNumber: item.cardNumber,
      displayName: `${item.displayName} ${item.tcgplayerCondition ?? ""}`,
      finish: parsed.finish,
      treatment: parsed.treatment,
      rows: inventory.map(stockRowFromInventory),
    });
    if (decision.action === "staff") return jsonError(decision.reason, 409);
    const target = decision.action === "increase" ? inventory.find((row) => row.id === decision.inventoryId) ?? null : null;
    if (!target && variantInventoryRefsEnabled() && body.canonicalVariantId?.trim()) {
      item.canonicalVariantId = body.canonicalVariantId.trim();
    }
    if (target) {
      const merged = await commitNewStockQuantity({
        storeId: scope.storeId,
        cardLinkKey: item.cardLinkKey ?? "",
        mode: "increase",
        inventoryId: target.id,
        addedQuantity: item.quantity ?? 0,
      });
      const filed = await fileInventoryOnShelf((await dataStore.getInventoryItem(merged.id)) ?? merged);
      const placed = await putInventoryOnRegister(scope.storeId, filed, auth.email ?? "");
      invalidateStoreInventoryCache(scope.storeId);
      await dataStore.logAdminAction({
        action: "inventory_manual_add",
        metadata: {
          inventoryItemId: merged.id,
          displayName: merged.displayName,
          setName: merged.setName ?? null,
          quantity: item.quantity ?? 0,
          price: merged.listPrice ?? 0,
          condition: item.condition ?? null,
          finish: resolved.finish,
          channel,
          mergedIntoExisting: true,
          linkedScryfallId: scryfallId ?? null,
        },
      });
      const place = channel === "instore" ? " In-store only, not listed online." : "";
      return jsonOk({
        item: placed.item,
        added: item.quantity ?? 0,
        merged: true,
        notice: `${manualMergeNotice(target, item)}${place}`,
        shopifyWarning: placed.shopifyWarning,
      });
    }

    await commitNewStockQuantity({
      storeId: scope.storeId,
      cardLinkKey: item.cardLinkKey ?? "",
      mode: "create",
      inventoryId: item.id,
      addedQuantity: item.quantity ?? 0,
      item,
    });

    const catalogWarning = scryfallId
      ? await linkInventoryRowToPrinting(scope.storeId, item.id, scryfallId, "manual-add")
      : undefined;

    const filed = await fileInventoryOnShelf((await dataStore.getInventoryItem(item.id)) ?? item);
    const placed = await putInventoryOnRegister(scope.storeId, filed, auth.email ?? "");
    invalidateStoreInventoryCache(scope.storeId);

    await dataStore.logAdminAction({
      action: "inventory_manual_add",
      metadata: {
        inventoryItemId: item.id,
        displayName: item.displayName,
        setName: item.setName ?? null,
        quantity: item.quantity ?? 0,
        price: item.listPrice ?? 0,
        condition: item.condition ?? null,
        finish: resolved.finish,
        channel,
        linkedScryfallId: scryfallId ?? null,
        catalogLinked: Boolean(scryfallId) && !catalogWarning,
      },
    });

    const onRegister = Boolean(placed.item.shopifyListing?.productId) && !placed.shopifyWarning;
    const notice = [
      channel === "instore" ? "In-store only, not listed online." : "",
      onRegister ? "On the register, so the gun can scan its QR." : "",
    ]
      .filter(Boolean)
      .join(" ");
    return jsonOk({
      item: placed.item,
      added: item.quantity ?? 0,
      merged: false,
      catalogWarning,
      shopifyWarning: placed.shopifyWarning,
      ...(notice ? { notice } : {}),
    });
  } catch (err) {
    if (err instanceof ManualAddError) {
      return jsonError(err.message, 400, { field: err.field });
    }
    return handleRouteError(err);
  }
}
