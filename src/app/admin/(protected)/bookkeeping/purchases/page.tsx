import { redirect } from "next/navigation";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import IncomingInvoicesPageClient from "./IncomingInvoicesPageClient";

export default async function IncomingInvoicesPage() {
  const user = await getBookkeepingSessionUser();
  if (!user) redirect("/admin/login");
  if (!canViewBookkeeping(user.role)) redirect("/admin/orders");
  return <IncomingInvoicesPageClient />;
}
