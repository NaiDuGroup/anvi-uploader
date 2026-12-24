import { redirect } from "next/navigation";
import { BOOKKEEPING_ROUTES } from "@/lib/bookkeeping/nav";

export default function AdminBookkeepingDocumentsPage() {
  redirect(BOOKKEEPING_ROUTES.docsSales);
}
