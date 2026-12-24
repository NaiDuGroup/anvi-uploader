import { redirect } from "next/navigation";
import { legacyReconciliationTarget } from "@/lib/bookkeeping/nav";

/** Old «Сверка»: queue → «Сегодня», bank → «Документы», debtors / act → «Клиенты» / firm card. */
export default async function AdminBookkeepingReconciliationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(legacyReconciliationTarget(await searchParams));
}
