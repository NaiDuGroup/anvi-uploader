import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { decideSeemsPaid, SeemsPaidDecisionError } from "@/lib/settlements/supplierMatchLoad";

export const runtime = "nodejs";
export const maxDuration = 60;

const MESSAGE: Record<SeemsPaidDecisionError["code"], string> = {
  invoice_not_found: "Фактура не найдена — обновите страницу",
  link_not_found: "Связь с этим платежом уже не предлагается — обновите страницу",
  already_confirmed: "Оплата уже подтверждена автоматически (номер и сумма совпали) — отвязать её можно в карточке поставщика",
  match_failed: "Не удалось подобрать оплату — попробуйте ещё раз",
};

/**
 * «Подтвердить оплату» / «Не эта оплата» for an invoice «похоже, уже оплачена» whose
 * evidence is an unlinked payment citing its number: `{ invoiceId, paymentId, action }`.
 * The supplier's automatic matching creates the suggestion first. Super admin only.
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const invoiceId = typeof body?.invoiceId === "string" && body.invoiceId.length <= 64 ? body.invoiceId : "";
  const paymentId = typeof body?.paymentId === "string" && body.paymentId.length <= 64 ? body.paymentId : "";
  const action = body?.action === "confirm" || body?.action === "reject" ? body.action : null;
  if (!invoiceId || !paymentId || !action) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    return NextResponse.json(await decideSeemsPaid({ invoiceId, paymentId, action }, actorOf(g.user)));
  } catch (error) {
    if (error instanceof SeemsPaidDecisionError) {
      return NextResponse.json({ error: error.code, message: MESSAGE[error.code] }, { status: error.code === "match_failed" ? 500 : 409 });
    }
    console.error("POST /api/admin/bookkeeping/payables/seems-paid:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
