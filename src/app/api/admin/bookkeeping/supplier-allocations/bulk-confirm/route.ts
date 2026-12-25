import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseIds, requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf, writeAudit } from "@/lib/settlements/audit";
import { confirmSupplierAllocations } from "@/lib/settlements/supplierMatchLoad";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * «Подтвердить все с уверенностью ≥ N»: `{ ids, minConfidence }`. Only suggested
 * links at or above the threshold are confirmed (the same checks as one by one:
 * caps, stale links, cash marks); one summary entry goes to «Журнал». Super admin only.
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const ids = parseIds(body);
  if (!ids) return NextResponse.json({ error: "invalid_ids" }, { status: 400 });
  const min = body?.minConfidence;
  if (typeof min !== "number" || !Number.isInteger(min) || min < 1 || min > 100) {
    return NextResponse.json({ error: "invalid_confidence" }, { status: 400 });
  }
  try {
    const eligible = await prisma.supplierPaymentAllocation.findMany({
      where: { id: { in: ids }, status: "suggested", confidence: { gte: min } },
      select: { id: true },
    });
    const actor = actorOf(g.user);
    const result = eligible.length > 0 ? await confirmSupplierAllocations(eligible.map((e) => e.id), actor) : { done: 0, skipped: 0 };
    const skipped = result.skipped + (ids.length - eligible.length);
    await writeAudit(actor, {
      action: "supplier_alloc_bulk_confirm",
      entityType: "supplier_payment_allocation",
      details: { minConfidence: min, requested: ids.length, done: result.done, skipped },
    });
    return NextResponse.json({ ...result, skipped });
  } catch (error) {
    console.error("POST /api/admin/bookkeeping/supplier-allocations/bulk-confirm:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
