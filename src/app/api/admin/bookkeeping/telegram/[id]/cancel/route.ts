import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { BookConfirmError } from "@/lib/telegramBook/confirm";
import { cancelBookEntry } from "@/lib/telegramBook/adminActions";
import { bookClientFromEnv } from "@/lib/telegramBook/notify";

export const runtime = "nodejs";

/** «Отменить» a «🛒 Купил» note waiting for its invoice / «Закрыть» an open bot question. Super admin only. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const { id } = await params;
  try {
    const entry = await cancelBookEntry(id, actorOf(g.user)!, { client: bookClientFromEnv() });
    return NextResponse.json({ entry });
  } catch (error) {
    if (error instanceof BookConfirmError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("POST /api/admin/bookkeeping/telegram/[id]/cancel:", error);
    return NextResponse.json({ error: "Не удалось сохранить" }, { status: 500 });
  }
}
