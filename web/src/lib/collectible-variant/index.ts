// Server barrel. Client code must import ./resolve directly. This file loads Firestore.
export { createVariantRegistry } from "./registry";
export {
  claimPersistentVariant,
  correctPersistentVariant,
  deletePersistentTestVariant,
  readVariantAssignments,
  saveVariantAssignment,
  valuatePersistentVariant,
  variantRegistryWritesEnabled,
} from "./persistence";
export {
  auditBarcodeKey,
  canPersistResolvedVariant,
  compareWithCurrent,
  inventoryMatchKey,
  resolveMagicPrinting,
  sha256Hex,
  staffCandidateView,
  supportedMagicDrafts,
  variantFingerprint,
  variantIdForFingerprint,
} from "./resolve";
export { COLLECTIBLE_VARIANT_SCHEMA_VERSION } from "./types";
export type {
  CanonicalVariant,
  MagicPrintingInput,
  MagicResolution,
  ManualValuation,
  PhysicalEvidence,
  Reassignment,
  ShadowComparison,
} from "./types";
