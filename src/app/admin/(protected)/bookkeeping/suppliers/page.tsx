import { redirect } from "next/navigation";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import SupplierPayablesPageClient from "../../../_components/bookkeeping/SupplierPayablesPageClient";

/** «Поставщики → Кому мы должны / К оплате» (stage 3). */
export default async function AdminBookkeepingSuppliersPage() {
  const user = await getBookkeepingSessionUser();
  if (!user) redirect("/admin/login");
  if (!canViewBookkeeping(user.role)) redirect("/admin/orders");
  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 pb-6 sm:px-5">
      <SupplierPayablesPageClient role={user.role} />
    </main>
  );
}
