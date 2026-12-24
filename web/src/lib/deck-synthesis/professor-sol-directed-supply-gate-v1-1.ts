import {matchSupply} from "./professor-supply-matching";
import {requestedFetchCount} from "./professor-engine-evidence";
/**
 * Candidate supply gate — block Constructor when singleton math or per-requirement supply fails.
 */
import type {
  ConstructorSupplyGateV11,
  RetrievalContractV11,
  RetrievalResultV11,
} from "./professor-sol-directed-types-v1-1";

export const PROFESSOR_SOL_DIRECTED_SUPPLY_GATE_V1_1_VERSION = "professor-sol-directed-supply-gate-v1-1";

export function evaluateConstructorSupplyGateV11(args: {
  contract: RetrievalContractV11;
  retrieval: RetrievalResultV11;
}): ConstructorSupplyGateV11 {
  const reasons: string[] = [];
  const requiredNonlandSlots = args.contract.nonlandSlotsRequired;
  const preferredUniqueTarget = Math.min(requiredNonlandSlots * 3, 200);

  const perRequirement = args.retrieval.requirementPools.map((pool) => {
    const availableCount = new Set(pool.oracleIds).size;
    const satisfied = availableCount >= pool.requestedCount;
    if (!satisfied) {
      reasons.push(
        `${pool.requirementId}: available ${availableCount} < requested ${pool.requestedCount}`,
      );
    }
    return {
      requirementId: pool.requirementId,
      requestedCount: pool.requestedCount,
      availableCount,
      targetPoolSize: pool.targetPoolSize,
      satisfied,
    };
  });

  if (args.retrieval.uniqueNonlandCount < requiredNonlandSlots) {
    reasons.push(
      `uniqueNonlandCount ${args.retrieval.uniqueNonlandCount} < required ${requiredNonlandSlots}`,
    );
  }

  if (args.retrieval.uniqueNonlandCount < preferredUniqueTarget) {
    reasons.push(
      `uniqueNonlandCount ${args.retrieval.uniqueNonlandCount} below preferred recall target ${preferredUniqueTarget}`,
    );
  }

  const landTarget = args.contract.landSlotsRequired;
  const entries = args.retrieval.landPool.entries;
  const capacity = entries.reduce((n,e)=>n+e.maxCopies,0);
  if (args.retrieval.landPool.targetCount !== landTarget) {
    reasons.push(`landPool.targetCount ${args.retrieval.landPool.targetCount} != ${landTarget}`);
  }
  if (capacity < landTarget) {
    reasons.push(`Land capacity: only ${capacity} slots available for ${landTarget} lands`);
  }
  const requestedFetches=requestedFetchCount(args.contract.landPlan,landTarget);
  const available = entries.filter(e=>e.category==="fetch").length;
  if(available < requestedFetches){
    reasons.push(`Fetch shortfall: ${available} available for ${requestedFetches} requested. Explain the revised plan and compensate with land-entry spells.`);
  }

  const fit=matchSupply(args.retrieval.requirementPools);
  // Partial / overlapping role budgets may intentionally exceed the library.
  const collision=fit.requested<=requiredNonlandSlots&&fit.missing.length>0;
  if(collision)reasons.push("Singleton conflict: "+fit.matched+" of "+fit.requested+" primary slots can be filled. Expand "+[...new Set(fit.missing)].join(", "));
  const mandatoryPass = !collision && capacity >= landTarget &&
    args.retrieval.uniqueNonlandCount >= requiredNonlandSlots &&
    perRequirement.every((r) => r.satisfied);

  const preferredPass = args.retrieval.uniqueNonlandCount >= preferredUniqueTarget;

  return {
    pass: mandatoryPass && preferredPass,
    failure: mandatoryPass ? (preferredPass ? null : "CONSTRUCTOR_INPUT_INSUFFICIENT") : "CONSTRUCTOR_INPUT_INSUFFICIENT",
    reasons,
    uniqueNonlandCount: args.retrieval.uniqueNonlandCount,
    requiredNonlandSlots,
    preferredUniqueTarget,
    perRequirement,
  };
}

/** Absolute minimum gate — 63 unique + each requirement has requested count. */
export function evaluateConstructorSupplyGateMandatoryV11(args: {
  contract: RetrievalContractV11;
  retrieval: RetrievalResultV11;
}): ConstructorSupplyGateV11 {
  const full = evaluateConstructorSupplyGateV11(args);
  const mandatoryReasons = full.reasons.filter(
    (r) =>
      r.includes("uniqueNonlandCount") && r.includes("< required") ||
      r.includes(": available") || r.startsWith("Singleton conflict:") || r.startsWith("Land capacity:"),
  );
  const mandatoryPass =
    !mandatoryReasons.some(r=>r.startsWith("Singleton conflict:")||r.startsWith("Land capacity:")) && full.uniqueNonlandCount >= full.requiredNonlandSlots &&
    full.perRequirement.every((r) => r.satisfied);
  return {
    ...full,
    pass: mandatoryPass,
    failure: mandatoryPass ? null : "CONSTRUCTOR_INPUT_INSUFFICIENT",
    reasons: mandatoryReasons.length ? mandatoryReasons : full.reasons,
  };
}
