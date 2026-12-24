import { redirect } from "next/navigation";
import { BOOKKEEPING_ROUTES } from "@/lib/bookkeeping/nav";

/** Legacy path — sales (outgoing e-Factura) live under «Документы → Продажи». */
export default function AdminBookkeepingFiscalInvoicesPage() {
  redirect(BOOKKEEPING_ROUTES.docsSales);
}
