import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";
import InboxPageClient from "../../_components/InboxPageClient";

export const dynamic = "force-dynamic";

/** «Входящие»: mentions, clients waiting for an answer, everything unread. Staff only. */
export default async function AdminInboxPage() {
  const user = await getSessionUser();
  if (!user) redirect("/admin/login");
  if (!isAdmin(user.role)) redirect("/admin/orders");
  return <InboxPageClient role={user.role} />;
}
