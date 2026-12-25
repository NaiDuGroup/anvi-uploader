import { redirect } from "next/navigation";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import IncomingInvoicesPageClient from "../IncomingInvoicesPageClient";

/** «Фактуры поставщиков»: the per-invoice list (`?supplier=<IDNO>` from «Разбор по поставщикам»). */
export default async function IncomingInvoicesListPage() {
  const user = await getBookkeepingSessionUser();
  if (!user) redirect("/admin/login");
  if (!canViewBookkeeping(user.role)) redirect("/admin/orders");
  return <IncomingInvoicesPageClient />;
}
