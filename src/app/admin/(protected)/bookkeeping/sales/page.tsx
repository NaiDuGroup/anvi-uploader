import { redirect } from "next/navigation";
import { BOOKKEEPING_ROUTES } from "@/lib/bookkeeping/nav";

/** Old path — sales now live under «Документы». */
export default function AdminBookkeepingSalesPage() {
  redirect(BOOKKEEPING_ROUTES.docsSales);
}
