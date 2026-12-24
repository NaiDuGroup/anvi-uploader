import { redirect } from "next/navigation";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import SettlementsPageClient from "../../../../_components/SettlementsPageClient";

export default async function AdminBookkeepingDocsJournalPage() {
  const user = await getBookkeepingSessionUser();
  if (!user) redirect("/admin/login");
  if (!canViewBookkeeping(user.role)) redirect("/admin/orders");
  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 pb-6 sm:px-5">
      <SettlementsPageClient view="journal" role={user.role} />
    </main>
  );
}
