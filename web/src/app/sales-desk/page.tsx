import {conversions} from "@/lib/sales-campaign";
import { cookies } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { COOKIE_NAME, parseAdminSessionToken } from "@/lib/auth/admin-session";
import { dataStore } from "@/lib/storage/data-store";
import { plans, gates } from "./plans";
import SalesDesk from "./SalesDesk";

export const metadata = { title: "Sales desk | Card Scanner 9000", robots: { index: false, follow: false } };

export default async function SalesDeskPage() {
  const session = parseAdminSessionToken((await cookies()).get(COOKIE_NAME)?.value ?? "");
  if (!session) redirect("/admin/login");
  if (session.role !== "platform") notFound();
  const user = await dataStore.getAdminUserById(session.userId);
  if (user?.role !== "platform" || user.email !== session.email) notFound();

  return <SalesDesk results={conversions(await dataStore.listStores())} plans={plans} gates={gates} />;
}
