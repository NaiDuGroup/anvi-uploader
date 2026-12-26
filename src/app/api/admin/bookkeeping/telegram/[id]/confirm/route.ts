import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { BookConfirmError, confirmBookEntry } from "@/lib/telegramBook/confirm";
import { bookNotifier } from "@/lib/telegramBook/notify";

export const runtime = "nodejs";
export const maxDuration = 60;

/** «Верно» on a bot entry: `{ force?: true }` saves a paper invoice despite the duplicate warning. Super admin only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { force?: unknown } | null;
  try {
    const entry = await confirmBookEntry(id, actorOf(g.user)!, { force: body?.force === true }, { notify: bookNotifier() });
    return NextResponse.json({ entry });
  } catch (error) {
    if (error instanceof BookConfirmError) {
      return NextResponse.json({ error: error.message, code: error.code, warnings: error.warnings }, { status: error.status });
    }
    console.error("POST /api/admin/bookkeeping/telegram/[id]/confirm:", error);
    return NextResponse.json({ error: "Не удалось сохранить" }, { status: 500 });
  }
}
