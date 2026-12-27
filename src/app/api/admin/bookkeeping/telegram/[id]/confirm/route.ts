import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { BookConfirmError, confirmBookEntry, type CardChoice } from "@/lib/telegramBook/confirm";
import { bookNotifier } from "@/lib/telegramBook/notify";

export const runtime = "nodejs";
export const maxDuration = 60;

/** `{ debitIds: [...] }` or `{ withoutStatement: true }` (anything else → none). */
function cardChoice(v: unknown): CardChoice | undefined {
  if (!v || typeof v !== "object") return undefined;
  const c = v as { debitIds?: unknown; withoutStatement?: unknown };
  const debitIds = Array.isArray(c.debitIds)
    ? c.debitIds.filter((x): x is string => typeof x === "string" && /^[0-9a-z-]{1,64}$/i.test(x)).slice(0, 10)
    : [];
  if (debitIds.length) return { debitIds };
  if (c.withoutStatement === true) return { withoutStatement: true };
  return undefined;
}

/**
 * «Верно» on a bot entry: `{ force?: true }` saves a paper invoice despite the duplicate warning;
 * `{ card: { debitIds } | { withoutStatement: true } }` settles a «Карта фирмы» purchase (link to the
 * card debit of the statement / the old receipt mark). Super admin only.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { force?: unknown; card?: unknown } | null;
  try {
    const entry = await confirmBookEntry(
      id,
      actorOf(g.user)!,
      { force: body?.force === true, card: cardChoice(body?.card) },
      { notify: bookNotifier() },
    );
    return NextResponse.json({ entry });
  } catch (error) {
    if (error instanceof BookConfirmError) {
      return NextResponse.json({ error: error.message, code: error.code, warnings: error.warnings }, { status: error.status });
    }
    console.error("POST /api/admin/bookkeeping/telegram/[id]/confirm:", error);
    return NextResponse.json({ error: "Не удалось сохранить" }, { status: 500 });
  }
}
