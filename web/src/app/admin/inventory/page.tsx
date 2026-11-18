import { Suspense } from "react";
import { InventoryPageInner } from "./InventoryPageInner";

export default function AdminInventoryPage() {
  return (
    <Suspense>
      <InventoryPageInner />
    </Suspense>
  );
}
