import { NextResponse } from "next/server";
import { isSuperAdmin } from "@/lib/roles";
import { paperInvoiceInputSchema } from "@/lib/purchasing/paperInvoiceCore";
import { createPaperInvoice } from "@/lib/purchasing/paperInvoices";
import { handlePaperError, readPaperBody, requirePaperWriter } from "@/lib/purchasing/paperInvoiceHttp";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * «Добавить бумажную накладную» (super admin, studio admin): JSON or multipart.
 * Fields: supplierIdno, supplierName, number, issueDate (YYYY-MM-DD), totalAmount (incl. VAT),
 * vatMode 20 | 8 | 0 | none | amount (+ vatAmount), note?, photoKeys[] (1–10, from
 * `POST …/paper/photos`) or multipart files `photos`, payment { mode: unpaid | cash | card,
 * source?: till | owner | unknown, paidAt?: YYYY-MM-DD }, force?: true.
 * 201 → { invoice, warnings }; 409 duplicate → { error: "duplicate", message, warnings } (repeat with force).
 * Entered by a super admin → checked at once; by a studio admin → «на проверке».
 */
export async function POST(request: Request) {
  const g = await requirePaperWriter();
  if ("response" in g) return g.response;
  try {
    const input = paperInvoiceInputSchema.parse(await readPaperBody(request));
    const result = await createPaperInvoice(input, g.actor, {
      reviewed: isSuperAdmin(g.user.role),
      channel: request.headers.get("x-paper-channel")?.slice(0, 20) || "admin",
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handlePaperError(error, "POST /api/admin/purchase-invoices/paper");
  }
}
