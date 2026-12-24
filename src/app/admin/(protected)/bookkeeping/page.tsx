import { redirect } from "next/navigation";
import { BOOKKEEPING_ROUTES } from "@/lib/bookkeeping/nav";

export default function AdminBookkeepingPage() {
  redirect(BOOKKEEPING_ROUTES.today);
}
