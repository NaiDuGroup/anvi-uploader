import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { BookConfirmError } from "@/lib/telegramBook/confirm";
import { linkNoteToInvoice } from "@/lib/telegramBook/adminActions";

export const runtime = "nodejs";

/**
 * `{ purchaseInvoiceId }`: the paper invoice entered for a «🛒 Купил» note («Внести бумажную
 * накладную»). Unpaid → the note waits for «Верно» as a purchase of it; entered as paid → closed.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { purchaseInvoiceId?: unknown } | null;
  const invoiceId = typeof body?.purchaseInvoiceId === "string" ? body.purchaseInvoiceId : "";
  if (!/^[0-9a-f-]{36}$/i.test(invoiceId)) return NextResponse.json({ error: "Нет накладной" }, { status: 400 });
  try {
    const entry = await linkNoteToInvoice(id, invoiceId, actorOf(g.user)!);
    return NextResponse.json({ entry });
  } catch (error) {
    if (error instanceof BookConfirmError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("POST /api/admin/bookkeeping/telegram/[id]/link:", error);
    return NextResponse.json({ error: "Не удалось сохранить" }, { status: 500 });
  }
}
