import type { CanonicalVariant, ManualValuation, Reassignment } from "./types";

/**
 * In-process registry. The UUID is fixed at creation. A fingerprint change
 * keeps the same id and records the old fingerprint as an alias.
 * This does not write inventory, orders, or Shopify.
 */
export function createVariantRegistry() {
  const byId = new Map<string, CanonicalVariant>();
  const byFingerprint = new Map<string, string>();
  const tails = new Map<string, Promise<CanonicalVariant>>();
  const reassignments: Reassignment[] = [];

  function index(variant: CanonicalVariant) {
    byId.set(variant.id, variant);
    byFingerprint.set(variant.fingerprint, variant.id);
    for (const alias of variant.aliases) byFingerprint.set(alias, variant.id);
  }

  function claim(variant: CanonicalVariant): Promise<CanonicalVariant> {
    const previous = tails.get(variant.fingerprint) ?? Promise.resolve();
    const next = previous.then(() => {
      const existingId = byFingerprint.get(variant.fingerprint);
      if (existingId) return byId.get(existingId)!;
      index(variant);
      return variant;
    });
    tails.set(variant.fingerprint, next);
    return next;
  }

  function correct(id: string, nextFingerprint: string, input: { operator: string; reason: string; at: string; patch?: Partial<CanonicalVariant> }): CanonicalVariant {
    const current = byId.get(id);
    if (!current) throw new Error("Unknown variant");
    const other = byFingerprint.get(nextFingerprint);
    if (other && other !== id) {
      throw new Error("That fingerprint already belongs to a different variant. Reassign explicitly.");
    }
    const updated: CanonicalVariant = {
      ...current,
      ...input.patch,
      id: current.id,
      fingerprint: nextFingerprint,
      aliases: current.aliases.includes(current.fingerprint) ? current.aliases : [...current.aliases, current.fingerprint],
      revision: current.revision + 1,
      history: [
        ...current.history,
        { revision: current.revision + 1, at: input.at, operator: input.operator, reason: input.reason, change: "correct" },
      ],
    };
    index(updated);
    return updated;
  }

  function reassign(input: { fromId: string; toId: string; operator: string; reason: string; at: string }): Reassignment {
    if (!byId.has(input.fromId) || !byId.has(input.toId)) throw new Error("Both variants must already exist");
    const record: Reassignment = { ...input };
    reassignments.push(record);
    const from = byId.get(input.fromId)!;
    index({
      ...from,
      revision: from.revision + 1,
      history: [
        ...from.history,
        { revision: from.revision + 1, at: input.at, operator: input.operator, reason: input.reason, change: `reassign:${input.toId}` },
      ],
    });
    return record;
  }

  function valuate(id: string, manual: ManualValuation): CanonicalVariant {
    const current = byId.get(id);
    if (!current) throw new Error("Unknown variant");
    const updated: CanonicalVariant = {
      ...current,
      revision: current.revision + 1,
      market: { ...current.market, kind: "manual", amount: manual.amount, source: "manual", manual },
      automaticOfferEligible: false,
      history: [
        ...current.history,
        { revision: current.revision + 1, at: manual.at, operator: manual.operator, reason: manual.reason, change: "manual_valuation" },
      ],
    };
    index(updated);
    return updated;
  }

  return {
    claim,
    correct,
    reassign,
    valuate,
    get: (id: string) => byId.get(id),
    findByFingerprint: (fingerprint: string) => {
      const id = byFingerprint.get(fingerprint);
      return id ? byId.get(id) : undefined;
    },
    size: () => byId.size,
    reassignments: () => [...reassignments],
  };
}
