import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { CardLinkError, loadEntryCardCandidates } from "@/lib/telegramBook/cardLink";
import type { TgData } from "@/lib/telegramBook/types";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * «Верно» on a pending «Карта фирмы» purchase or a paper invoice paid by the firm card: the card
 * debits of the bank statement it may be linked to (±7 days, not fully linked, this supplier or
 * nobody's). Super admin only.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Запись не найдена" }, { status: 404 });
  try {
    const row = await prisma.telegramBookEntry.findUnique({ where: { id }, select: { kind: true, status: true, data: true, resultRef: true } });
    if (!row || (row.kind !== "purchase_paid" && row.kind !== "paper_invoice")) {
      return NextResponse.json({ error: "Запись не найдена" }, { status: 404 });
    }
    const data = (row.data && typeof row.data === "object" && !Array.isArray(row.data) ? row.data : {}) as TgData;
    return NextResponse.json(await loadEntryCardCandidates({ kind: row.kind, data, resultRef: row.resultRef }));
  } catch (error) {
    if (error instanceof CardLinkError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    console.error("GET /api/admin/bookkeeping/telegram/[id]/card-debits:", error);
    return NextResponse.json({ error: "Не удалось загрузить выписку" }, { status: 500 });
  }
}
