import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf, writeAudit } from "@/lib/settlements/audit";
import { MAX_SUPPLIER_TERM_DAYS, MIN_SUPPLIER_TERM_DAYS } from "@/lib/bookkeeping/payables";
import { loadSupplierTermDays, saveSupplierTermDays } from "@/lib/settlements/paymentTermLoad";

export const runtime = "nodejs";

/** «Срок оплаты поставщикам»: `{ days: 1…365 }`. Super admin only (the value itself is in GET payables / today). */
export async function PUT(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const days = body?.days;
  if (typeof days !== "number" || !Number.isInteger(days) || days < MIN_SUPPLIER_TERM_DAYS || days > MAX_SUPPLIER_TERM_DAYS) {
    return NextResponse.json({ error: "invalid_term" }, { status: 400 });
  }
  try {
    const before = await loadSupplierTermDays();
    const saved = await saveSupplierTermDays(days);
    if (saved !== before) {
      await writeAudit(actorOf(g.user), {
        action: "supplier_term_set",
        entityType: "accounting_settings",
        entityId: "default",
        details: { days: saved, previousDays: before },
      });
    }
    return NextResponse.json({ days: saved });
  } catch (error) {
    console.error("PUT /api/admin/bookkeeping/supplier-term:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
