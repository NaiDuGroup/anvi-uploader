import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { BookConfirmError, rejectBookEntry } from "@/lib/telegramBook/confirm";
import { bookNotifier } from "@/lib/telegramBook/notify";

export const runtime = "nodejs";

/** «Отклонить» a bot entry: `{ reason }` (required, ≤ 500 chars; the sender gets it in Telegram). Super admin only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
  const reason = typeof body?.reason === "string" ? body.reason : "";
  try {
    const entry = await rejectBookEntry(id, actorOf(g.user)!, reason, { notify: bookNotifier() });
    return NextResponse.json({ entry });
  } catch (error) {
    if (error instanceof BookConfirmError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("POST /api/admin/bookkeeping/telegram/[id]/reject:", error);
    return NextResponse.json({ error: "Не удалось сохранить" }, { status: 500 });
  }
}
