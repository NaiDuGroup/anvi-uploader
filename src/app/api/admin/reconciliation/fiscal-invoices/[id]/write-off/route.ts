import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/roles";
import { actorOf } from "@/lib/settlements/audit";
import { splitFiscalToken } from "@/lib/reconciliation/match";
import {
  undoWriteOff,
  writeOffRemainder,
  WRITE_OFF_REASON_MAX,
  type WriteOffResult,
} from "@/lib/reconciliation/writeOff";
import { WRITE_OFF_KINDS } from "@/lib/reconciliation/writeOffKind";

export const runtime = "nodejs";

const bodySchema = z.object({
  reason: z.string().trim().min(1).max(WRITE_OFF_REASON_MAX),
  /** cash_pko (default): through the cash desk with a ПКО; write_off: without money. */
  kind: z.enum(WRITE_OFF_KINDS).optional(),
});

/** `[id]`: the fiscal invoice id, or its full number (e.g. EAY000177939). */
async function resolveInvoiceId(raw: string): Promise<string | null> {
  const key = decodeURIComponent(raw).trim();
  if (!key) return null;
  const parts = splitFiscalToken(key.replace(/\s+/g, ""));
  if (parts) {
    const row = await prisma.fiscalInvoice.findUnique({
      where: { seria_number: parts },
      select: { id: true },
    });
    if (row) return row.id;
  }
  return key;
}

function respond(result: WriteOffResult) {
  if (result.ok) return NextResponse.json(result);
  const status = result.error === "not_found" ? 404 : result.error === "not_written_off" ? 409 : 400;
  return NextResponse.json(result, { status });
}

async function guard() {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isSuperAdmin(user.role)) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { user };
}

/**
 * «Закрыть остаток»: closes the current open remainder of one sales invoice
 * (super admin only). Body: `{ "reason": "…", "kind"?: "cash_pko" | "write_off" }`
 * (default cash_pko — cash received through the cash desk, ПКО). Refused when
 * nothing is open or the remainder is over the limit (see WRITE_OFF_MAX_*).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.error) return g.error;
  try {
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      const kindBad = parsed.error.issues.some((i) => i.path[0] === "kind");
      return NextResponse.json({ ok: false, error: kindBad ? "invalid_kind" : "reason_required" }, { status: 400 });
    }
    const id = await resolveInvoiceId((await params).id);
    if (!id) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    const result = await prisma.$transaction((tx) =>
      writeOffRemainder(tx, {
        fiscalInvoiceId: id,
        reason: parsed.data.reason,
        kind: parsed.data.kind,
        userId: g.user.id,
        actor: actorOf(g.user),
      }),
    );
    return respond(result);
  } catch (error) {
    console.error("POST /api/admin/reconciliation/fiscal-invoices/[id]/write-off:", error);
    return NextResponse.json({ ok: false, error: "Write-off failed" }, { status: 500 });
  }
}

/** Takes the write-off back: the remainder is open again. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard();
  if (g.error) return g.error;
  try {
    const id = await resolveInvoiceId((await params).id);
    if (!id) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
    const result = await prisma.$transaction((tx) => undoWriteOff(tx, { fiscalInvoiceId: id, actor: actorOf(g.user) }));
    return respond(result);
  } catch (error) {
    console.error("DELETE /api/admin/reconciliation/fiscal-invoices/[id]/write-off:", error);
    return NextResponse.json({ ok: false, error: "Undo failed" }, { status: 500 });
  }
}
