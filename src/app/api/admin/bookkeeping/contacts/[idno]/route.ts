import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { actorOf, writeAudit } from "@/lib/settlements/audit";
import { parseIdno, requireSuperAdmin } from "@/lib/settlements/guard";
import { contactDto } from "@/lib/bookkeeping/reminderLoad";
import { parseContactBody } from "@/lib/bookkeeping/reminderContact";

export const runtime = "nodejs";

/**
 * «Контакты для напоминаний» of one IDNO: `{ emails, phone, contactName, language, remindersPaused,
 * pauseReason }`. Super admin only (the accountant reads them through the reminder GET).
 */
export async function PUT(request: Request, { params }: { params: Promise<{ idno: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const idno = parseIdno((await params).idno);
  if (!idno) return NextResponse.json({ error: "invalid_idno" }, { status: 400 });
  const parsed = parseContactBody(await request.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json(parsed, { status: 400 });
  const actor = actorOf(g.user);
  try {
    const data = { ...parsed, updatedById: actor?.id ?? null, updatedByName: actor?.name ?? null };
    const saved = await prisma.counterpartyContact.upsert({
      where: { idno },
      create: { idno, ...data },
      update: data,
    });
    await writeAudit(actor, {
      action: "debt_contact_set",
      entityType: "counterparty_contact",
      entityId: idno,
      counterpartyIdno: idno,
      details: {
        emails: parsed.emails,
        phone: parsed.phone,
        contactName: parsed.contactName,
        language: parsed.language,
        paused: parsed.remindersPaused,
        pauseReason: parsed.pauseReason,
      },
    });
    return NextResponse.json({ contact: contactDto(saved) });
  } catch (error) {
    console.error("PUT /api/admin/bookkeeping/contacts/[idno]:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
