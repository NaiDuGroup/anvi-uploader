import { redirect } from "next/navigation";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import AccountantQuestionsPageClient from "../../../_components/accountantQuestions/AccountantQuestionsPageClient";

export default async function AdminBookkeepingQuestionsPage() {
  const user = await getBookkeepingSessionUser();
  if (!user) redirect("/admin/login");
  if (!canViewBookkeeping(user.role)) redirect("/admin/orders");
  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-5 sm:py-6">
      <AccountantQuestionsPageClient role={user.role} />
    </main>
  );
}
