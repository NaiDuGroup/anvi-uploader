import { NextResponse } from "next/server";
import { paperInvoicePatchSchema } from "@/lib/purchasing/paperInvoiceCore";
import { deletePaperInvoice, getPaperInvoice, updatePaperInvoice } from "@/lib/purchasing/paperInvoices";
import {
  errorResponse,
  handlePaperError,
  readPaperBody,
  requirePaperReader,
  requirePaperWriter,
} from "@/lib/purchasing/paperInvoiceHttp";

export const runtime = "nodejs";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

/** One paper invoice (super admin, studio admin, accountant read-only). */
export async function GET(_request: Request, { params }: Ctx) {
  const g = await requirePaperReader();
  if ("response" in g) return g.response;
  try {
    const invoice = await getPaperInvoice((await params).id);
    if (!invoice) return errorResponse("not_found", 404);
    return NextResponse.json({ invoice });
  } catch (error) {
    return handlePaperError(error, "GET /api/admin/purchase-invoices/paper/[id]");
  }
}

/** Edit (paper rows only): any create field; `photoKeys` = the new full list; `force` past the duplicate warning. */
export async function PATCH(request: Request, { params }: Ctx) {
  const g = await requirePaperWriter();
  if ("response" in g) return g.response;
  try {
    const patch = paperInvoicePatchSchema.parse(await readPaperBody(request));
    return NextResponse.json(await updatePaperInvoice((await params).id, patch, g.actor));
  } catch (error) {
    return handlePaperError(error, "PATCH /api/admin/purchase-invoices/paper/[id]");
  }
}

/** Delete (paper rows only): refused with confirmed payment links or inside a maib payment order. */
export async function DELETE(_request: Request, { params }: Ctx) {
  const g = await requirePaperWriter();
  if ("response" in g) return g.response;
  try {
    await deletePaperInvoice((await params).id, g.actor);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handlePaperError(error, "DELETE /api/admin/purchase-invoices/paper/[id]");
  }
}
