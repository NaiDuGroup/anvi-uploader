import { redirect } from "next/navigation";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import SupplierPaymentOrdersPageClient from "../../../../_components/bookkeeping/SupplierPaymentOrdersPageClient";

/** «Поставщики → Платёжки» (stage 4): maib payment orders created from «К оплате». */
export default async function AdminBookkeepingPaymentOrdersPage() {
  const user = await getBookkeepingSessionUser();
  if (!user) redirect("/admin/login");
  if (!canViewBookkeeping(user.role)) redirect("/admin/orders");
  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 pb-6 sm:px-5">
      <SupplierPaymentOrdersPageClient role={user.role} />
    </main>
  );
}
