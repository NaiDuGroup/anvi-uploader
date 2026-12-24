import { redirect } from "next/navigation";
import { legacySettlementsTarget } from "@/lib/bookkeeping/nav";

/** Old «Взаиморасчёты»: «Кто кому должен» → «Клиенты», Сальдо / Журнал → «Документы», Проверить → «Клиенты». */
export default async function AdminBookkeepingSettlementsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(legacySettlementsTarget(await searchParams));
}
