export type MigrationSnapshotRow = {
  id: string;
  cardLinkKey?: string;
  quantity?: number;
  shopifyProductId?: string;
  purchasePrice?: number;
};

export type MigrationManifest = {
  version: 1;
  createdAt: string;
  applied: false;
  rows: Array<{ id: string; before: MigrationSnapshotRow; proposedVariantNote: string }>;
};

/** Plans a migration without changing the snapshot. Live inventory is never an input this function writes. */
export function planVariantMigration(rows: MigrationSnapshotRow[], at: string): MigrationManifest {
  return {
    version: 1,
    createdAt: at,
    applied: false,
    rows: rows.map((row) => ({
      id: row.id,
      before: { ...row },
      proposedVariantNote: "proposed only",
    })),
  };
}

export function rollbackVariantMigration(manifest: MigrationManifest): MigrationSnapshotRow[] {
  return manifest.rows.map((row) => ({ ...row.before }));
}

export type IsolatedInventoryCopy = MigrationSnapshotRow & {
  listPrice?: number;
  variantRef?: string;
};

export type AdditiveMigrationResult = {
  copies: IsolatedInventoryCopy[];
  manifest: MigrationManifest;
  applied: string[];
  interruptedAt?: string;
};

/** Adds a variant reference onto a copy. Document id, barcode, quantity, Shopify, and prices stay put. */
export function applyAdditiveMigration(
  copies: IsolatedInventoryCopy[],
  refs: Record<string, string>,
  at: string,
  interruptAfter?: number,
): AdditiveMigrationResult {
  const manifest = planVariantMigration(copies, at);
  const next = copies.map((row) => ({ ...row }));
  const applied: string[] = [];
  for (const row of next) {
    if (interruptAfter != null && applied.length >= interruptAfter) {
      return { copies: next, manifest, applied, interruptedAt: row.id };
    }
    const ref = refs[row.id];
    if (!ref) continue;
    row.variantRef = ref;
    applied.push(row.id);
  }
  return { copies: next, manifest, applied };
}

export function rollbackAdditiveMigration(
  result: AdditiveMigrationResult,
): IsolatedInventoryCopy[] {
  const before = new Map(result.manifest.rows.map((row) => [row.id, row.before]));
  return result.copies.map((row) => {
    const original = before.get(row.id);
    return { ...row, ...original, variantRef: undefined };
  });
}
