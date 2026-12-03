import { NextRequest, NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { IDNO_RE, requireBookkeepingReader, requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { CASH_SOURCES, parseCashDay } from "@/lib/settlements/cashPaid";
import { listCashPaid, markCashPaid, unmarkCashPaid } from "@/lib/settlements/cashPaidLoad";

export const runtime = "nodejs";

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => parseCashDay(s) !== null);
const IDS = z.array(z.string().min(1).max(64)).min(1).max(500);

const markSchema = z
  .object({
    ids: IDS.optional(),
    idno: z.string().regex(IDNO_RE).optional(),
    until: DAY.optional(),
    source: z.enum(CASH_SOURCES),
    paidAt: DAY.nullish(),
    note: z.string().max(500).nullish(),
  })
  .refine((b) => (b.ids ? !b.idno && !b.until : Boolean(b.idno && b.until)), { message: "ids_or_idno_until" });

const unmarkSchema = z.object({ ids: IDS });

/** «Оплачено наличными» list grouped by supplier (`?idno=` narrows): super admin + accountant (read-only). */
export async function GET(request: NextRequest) {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  const idno = request.nextUrl.searchParams.get("idno")?.trim() || null;
  if (idno && !IDNO_RE.test(idno)) return NextResponse.json({ error: "invalid_idno" }, { status: 400 });
  try {
    return NextResponse.json(await listCashPaid(idno));
  } catch (error) {
    console.error("GET /api/admin/settlements/cash-paid:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

/**
 * Mark supplier invoices as paid in cash (whole invoice):
 * `{ ids: string[], source, paidAt?: "YYYY-MM-DD", note? }` or
 * `{ idno, until: "YYYY-MM-DD", source, paidAt?, note? }` (every markable invoice issued up to that day).
 * Without `paidAt` each invoice is paid on its own issue date.
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  try {
    const body = markSchema.parse(await request.json().catch(() => null));
    const result = await markCashPaid(
      {
        ids: body.ids ? [...new Set(body.ids)] : undefined,
        idno: body.idno,
        until: body.until,
        source: body.source,
        paidAt: body.paidAt ? parseCashDay(body.paidAt) : null,
        note: body.note ?? null,
      },
      actorOf(g.user),
    );
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    console.error("POST /api/admin/settlements/cash-paid:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}

/** Remove the cash mark: `{ ids: string[] }`. */
export async function DELETE(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  try {
    const body = unmarkSchema.parse(await request.json().catch(() => null));
    return NextResponse.json(await unmarkCashPaid([...new Set(body.ids)], actorOf(g.user)));
  } catch (error) {
    if (error instanceof ZodError) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    console.error("DELETE /api/admin/settlements/cash-paid:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
