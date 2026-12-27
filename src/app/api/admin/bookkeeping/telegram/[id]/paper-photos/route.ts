import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { BookConfirmError } from "@/lib/telegramBook/confirm";
import { paperPhotosForNote } from "@/lib/telegramBook/adminActions";

export const runtime = "nodejs";

/**
 * «Добавить бумажную накладную» from «Ждут фактуру»: the note's photos as keys the paper invoice
 * form can use (`paper-invoices/<idno>/…`; copied there on the server when stored elsewhere). Super admin only.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Запись не найдена" }, { status: 404 });
  try {
    return NextResponse.json({ photoKeys: await paperPhotosForNote(id) });
  } catch (error) {
    if (error instanceof BookConfirmError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    console.error("POST /api/admin/bookkeeping/telegram/[id]/paper-photos:", error);
    return NextResponse.json({ error: "Не удалось подготовить фото" }, { status: 500 });
  }
}
