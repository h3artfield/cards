import { redirect } from "next/navigation";

export default function AdminPurchasesRedirect() {
  redirect("/admin/inventory?view=purchases");
}
