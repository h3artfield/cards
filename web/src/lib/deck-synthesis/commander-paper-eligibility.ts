import type { DeckResolutionCatalog } from "../../../scripts/lib/load-deck-resolution-catalog";
import type { GoldenCatalogOracleCard } from "../deck-builder/golden-catalog/schemas";
import { goldenOracleCardIsSoleCommanderPoolCandidate } from "../deck-builder/commander-pool-eligibility";
import { paperCatalog } from "../deck-builder/paper-catalog";

export function auditProfessorBrewCommanderEligibility(
  catalog: Pick<DeckResolutionCatalog, "paperByOracleId">,
  card: GoldenCatalogOracleCard,
): { ok: true } | { ok: false; message: string } {
  const snapshot = paperCatalog();
  const known = snapshot.commanders.get(card.oracleId);
  // A newer Oracle import can supersede this snapshot. Historical flags and
  // representative digital printings cannot suppress a confirmed paper printing.
  const latest = (card.evidence?.bulkUpdatedAt ?? "") > snapshot.version;
  const entry = latest ? card : known ?? card;
  if ((!known && !latest && snapshot.paper.has(card.oracleId)) ||
      !goldenOracleCardIsSoleCommanderPoolCandidate(entry)) {
    return {
      ok: false,
      message: `${card.canonicalName} cannot lead alone. Choose a legal legendary creature, legendary Vehicle or Spacecraft with printed power and toughness, or a card with commander permission.`,
    };
  }
  if (!known && !catalog.paperByOracleId.get(card.oracleId)?.paperEligible) {
    return { ok: false, message: `${card.canonicalName} is not paper-eligible in the catalog.` };
  }
  return { ok: true };
}
