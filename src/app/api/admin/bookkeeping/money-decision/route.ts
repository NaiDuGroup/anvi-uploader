import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf, writeAudit } from "@/lib/settlements/audit";
import { isMoneyDecision, moneyDecisionKey } from "@/lib/bookkeeping/debtBook";

export const runtime = "nodejs";

/**
 * «Деньги без фактуры»: `{ txId, decision: "advance" | "refund" | null }`.
 * «Аванс — фактура будет» / «Вернуть деньги» take the payment off «Сегодня»;
 * null puts it back. Stored as a check dismissal keyed by the payment
 * (no new column) and written to «Журнал действий». Super admin only.
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const txId = typeof body.txId === "string" ? body.txId.trim() : "";
  if (!txId || txId.length > 64) return NextResponse.json({ error: "invalid_tx" }, { status: 400 });
  const decision = body.decision === null ? null : isMoneyDecision(body.decision) ? body.decision : undefined;
  if (decision === undefined) return NextResponse.json({ error: "invalid_decision" }, { status: 400 });
  try {
    const tx = await prisma.bankTransaction.findUnique({
      where: { id: txId },
      select: { id: true, direction: true, amount: true, counterpartyIdno: true, counterpartyName: true, bookingDate: true },
    });
    if (!tx || tx.direction !== "CREDIT") return NextResponse.json({ error: "not_found" }, { status: 404 });
    const key = moneyDecisionKey(tx.id);
    const actor = actorOf(g.user);
    if (decision) {
      await prisma.settlementCheckDismissal.upsert({
        where: { signalKey: key },
        create: { signalKey: key, note: decision, dismissedById: actor?.id ?? null, dismissedByName: actor?.name ?? null },
        update: { note: decision, dismissedById: actor?.id ?? null, dismissedByName: actor?.name ?? null },
      });
    } else {
      const removed = await prisma.settlementCheckDismissal.deleteMany({ where: { signalKey: key } });
      if (removed.count === 0) return NextResponse.json({ ok: true });
    }
    await writeAudit(actor, {
      action: "money_decision",
      entityType: "bank_transaction",
      entityId: tx.id,
      counterpartyIdno: tx.counterpartyIdno,
      amount: Number(tx.amount),
      details: {
        decision,
        payer: tx.counterpartyName,
        date: tx.bookingDate.toISOString().slice(0, 10),
      },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("POST /api/admin/bookkeeping/money-decision:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
