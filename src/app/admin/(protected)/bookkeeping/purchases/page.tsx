import { redirect } from "next/navigation";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import PurchaseReviewPageClient from "../../../_components/bookkeeping/PurchaseReviewPageClient";

/** «Разбор закупок по поставщикам» (stage 3): the default of «Поставщики → закупки». */
export default async function PurchaseReviewPage() {
  const user = await getBookkeepingSessionUser();
  if (!user) redirect("/admin/login");
  if (!canViewBookkeeping(user.role)) redirect("/admin/orders");
  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 pb-6 sm:px-5">
      <PurchaseReviewPageClient role={user.role} />
    </main>
  );
}
