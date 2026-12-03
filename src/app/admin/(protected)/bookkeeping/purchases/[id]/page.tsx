import { redirect } from "next/navigation";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import IncomingInvoiceDetailClient from "./IncomingInvoiceDetailClient";

export default async function IncomingInvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getBookkeepingSessionUser();
  if (!user) redirect("/admin/login");
  if (!canViewBookkeeping(user.role)) redirect("/admin/orders");
  const { id } = await params;
  return <IncomingInvoiceDetailClient invoiceId={id} />;
}
