import { NextResponse } from "next/server";
import { actorOf } from "@/lib/settlements/audit";
import { parseIdno, requireBookkeepingReader, requireSuperAdmin } from "@/lib/settlements/guard";
import { loadReminderContext } from "@/lib/bookkeeping/reminderLoad";
import { parseSendReminderBody, sendDebtReminder } from "@/lib/bookkeeping/reminderSend";
import { reminderSendDeps } from "@/lib/bookkeeping/reminderSendDeps";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * «Напомнить» dialog data for one company: the debt recomputed now (balance,
 * overdue invoices), contacts + suggestions, the last reminders, settings.
 * Super admin + accountant (read-only) .
 */
export async function GET(_request: Request, { params }: { params: Promise<{ idno: string }> }) {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  const idno = parseIdno((await params).idno);
  if (!idno) return NextResponse.json({ error: "invalid_idno" }, { status: 400 });
  try {
    const ctx = await loadReminderContext(idno);
    if (!ctx) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(ctx);
  } catch (error) {
    console.error("GET /api/admin/bookkeeping/reminders/[idno]:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

/**
 * Send / record one reminder: `{ channel: email|whatsapp|viber|copy, lang: ru|ro, text,
 * expected: { balance, overdue }, confirmRecent? }`. Super admin only; a person always presses
 * the button (no automatic sending).
 */
export async function POST(request: Request, { params }: { params: Promise<{ idno: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const idno = parseIdno((await params).idno);
  if (!idno) return NextResponse.json({ error: "invalid_idno" }, { status: 400 });
  const req = parseSendReminderBody(await request.json().catch(() => null));
  if ("error" in req) return NextResponse.json({ error: req.error }, { status: 400 });
  try {
    const out = await sendDebtReminder({ idno, req, actor: actorOf(g.user) }, reminderSendDeps());
    if (!out.ok) {
      return NextResponse.json(
        { error: out.error, ...(out.lastEmailAt ? { lastEmailAt: out.lastEmailAt } : {}) },
        { status: out.status },
      );
    }
    return NextResponse.json(out);
  } catch (error) {
    console.error("POST /api/admin/bookkeeping/reminders/[idno]:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
