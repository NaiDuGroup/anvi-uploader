import { NextResponse } from "next/server";
import { confirmPaperInvoice } from "@/lib/purchasing/paperInvoices";
import { handlePaperError, requirePaperSuperAdmin } from "@/lib/purchasing/paperInvoiceHttp";

export const runtime = "nodejs";

/** «Верно»: a super admin checked a paper invoice that was «на проверке». */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await requirePaperSuperAdmin();
  if ("response" in g) return g.response;
  try {
    return NextResponse.json({ invoice: await confirmPaperInvoice((await params).id, g.actor) });
  } catch (error) {
    return handlePaperError(error, "POST /api/admin/purchase-invoices/paper/[id]/confirm");
  }
}
