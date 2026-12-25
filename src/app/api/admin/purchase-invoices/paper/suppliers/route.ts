import { NextRequest, NextResponse } from "next/server";
import { knownSupplierName, searchKnownSuppliers } from "@/lib/purchasing/paperInvoices";
import { IDNO_PATTERN } from "@/lib/settlements/http";
import { handlePaperError, requirePaperWriter } from "@/lib/purchasing/paperInvoiceHttp";

export const runtime = "nodejs";

/** Supplier picker of the paper-invoice form: `?q=` (IDNO start or name part) or `?idno=` (exact name). */
export async function GET(request: NextRequest) {
  const g = await requirePaperWriter();
  if ("response" in g) return g.response;
  try {
    const idno = request.nextUrl.searchParams.get("idno")?.trim();
    if (idno) {
      if (!IDNO_PATTERN.test(idno)) return NextResponse.json({ suppliers: [] });
      const name = await knownSupplierName(idno);
      return NextResponse.json({ suppliers: name ? [{ idno, name }] : [] });
    }
    const q = request.nextUrl.searchParams.get("q") ?? "";
    return NextResponse.json({ suppliers: await searchKnownSuppliers(q.slice(0, 100)) });
  } catch (error) {
    return handlePaperError(error, "GET /api/admin/purchase-invoices/paper/suppliers");
  }
}
