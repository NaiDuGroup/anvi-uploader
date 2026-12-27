import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { BookConfirmError } from "@/lib/telegramBook/confirm";
import { unmuteSupplier } from "@/lib/telegramBook/adminActions";

export const runtime = "nodejs";

/** «Снова спрашивать»: the bot asks about this supplier's new invoices again. Super admin only. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ idno: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const { idno } = await params;
  if (!/^\d{1,20}$/.test(idno)) return NextResponse.json({ error: "Нет IDNO" }, { status: 400 });
  try {
    await unmuteSupplier(idno, actorOf(g.user)!);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof BookConfirmError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("DELETE /api/admin/bookkeeping/telegram/mutes/[idno]:", error);
    return NextResponse.json({ error: "Не удалось сохранить" }, { status: 500 });
  }
}
