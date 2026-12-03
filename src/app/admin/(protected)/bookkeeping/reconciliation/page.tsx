import { redirect } from "next/navigation";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import ReconciliationPageClient from "../../../_components/ReconciliationPageClient";

export default async function AdminBookkeepingReconciliationPage() {
  const user = await getBookkeepingSessionUser();
  if (!user) redirect("/admin/login");
  if (!canViewBookkeeping(user.role)) redirect("/admin/orders");
  return <ReconciliationPageClient />;
}
