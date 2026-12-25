import { NextResponse } from "next/server";
import { isDayKey } from "@/lib/shop/report/period";
import { actorOf, writeAudit } from "@/lib/settlements/audit";
import { MAX_CARRY_MONTHS, shiftMonths } from "@/lib/settlements/cutover";
import { loadCutoverSettings, saveCutoverSettings } from "@/lib/settlements/cutoverLoad";
import { requireBookkeepingReader, requireSuperAdmin } from "@/lib/settlements/guard";
import { MAX_PAYMENT_TERM_DAYS, MIN_PAYMENT_TERM_DAYS } from "@/lib/settlements/paymentTerm";
import { loadPaymentTermDays, savePaymentTermDays } from "@/lib/settlements/paymentTermLoad";

export const runtime = "nodejs";

/** «Дата начала учёта» + «перенос, месяцев» (super admin + accountant read). */
export async function GET() {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  const [s, paymentTermDays] = await Promise.all([loadCutoverSettings(), loadPaymentTermDays()]);
  return NextResponse.json({ ...s, windowStart: shiftMonths(s.startDate, s.carryMonths), paymentTermDays });
}

/** `{ startDate: "YYYY-MM-DD", carryMonths: 0…24, paymentTermDays?: 1…365 }` — super admin only. */
export async function PUT(request: Request) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (!isDayKey(body.startDate) || body.startDate < "2000-01-01" || body.startDate > "2100-12-31") {
    return NextResponse.json({ error: "invalid_date" }, { status: 400 });
  }
  const months = body.carryMonths;
  if (typeof months !== "number" || !Number.isInteger(months) || months < 0 || months > MAX_CARRY_MONTHS) {
    return NextResponse.json({ error: "invalid_months" }, { status: 400 });
  }
  const term = body.paymentTermDays;
  if (
    term !== undefined &&
    (typeof term !== "number" || !Number.isInteger(term) || term < MIN_PAYMENT_TERM_DAYS || term > MAX_PAYMENT_TERM_DAYS)
  ) {
    return NextResponse.json({ error: "invalid_term" }, { status: 400 });
  }
  try {
    const [before, termBefore] = await Promise.all([loadCutoverSettings(), loadPaymentTermDays()]);
    const saved = await saveCutoverSettings({ startDate: body.startDate, carryMonths: months });
    const paymentTermDays = typeof term === "number" ? await savePaymentTermDays(term) : termBefore;
    const termChanged = paymentTermDays !== termBefore;
    if (before.startDate !== saved.startDate || before.carryMonths !== saved.carryMonths || termChanged) {
      await writeAudit(actorOf(g.user), {
        action: "cutover_set",
        entityType: "settlements_cutover",
        entityId: "default",
        details: {
          startDate: saved.startDate,
          carryMonths: saved.carryMonths,
          previousStartDate: before.startDate,
          previousCarryMonths: before.carryMonths,
          ...(termChanged ? { paymentTermDays, previousPaymentTermDays: termBefore } : {}),
        },
      });
    }
    return NextResponse.json({ ...saved, windowStart: shiftMonths(saved.startDate, saved.carryMonths), paymentTermDays });
  } catch (error) {
    console.error("PUT /api/admin/settlements/cutover:", error);
    return NextResponse.json({ error: "Failed to save" }, { status: 500 });
  }
}
