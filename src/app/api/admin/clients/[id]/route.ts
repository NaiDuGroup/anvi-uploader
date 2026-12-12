import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { isAdmin, isSuperAdmin } from "@/lib/roles";
import { createClientBodySchema } from "@/lib/validations";
import { normalizedPhoneForDb } from "@/lib/studioClient";
import { duplicateClientResponseBody, findDuplicateClient } from "@/lib/clientDuplicatesServer";
import { normalizeIdno, phoneMatchKey } from "@/lib/clientDuplicates";
import { dealerUrgencyMode, toFeeMdl } from "@/lib/dealerUrgency";
import { getGlobalDealerUrgencyFeeMdl } from "@/lib/dealerUrgencyServer";

function requireAdmin(user: Awaited<ReturnType<typeof getSessionUser>>) {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(user.role)) {
    return NextResponse.json(
      { error: "Forbidden: only studio admin can manage clients" },
      { status: 403 },
    );
  }
  return null;
}

function requireSuperAdmin(user: Awaited<ReturnType<typeof getSessionUser>>) {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isSuperAdmin(user.role)) {
    return NextResponse.json(
      { error: "Forbidden: superadmin only" },
      { status: 403 },
    );
  }
  return null;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  const denied = requireAdmin(user);
  if (denied) return denied;

  const { id } = await params;
  const client = await prisma.studioCustomer.findUnique({
    where: { id },
    include: { userAccount: { select: { id: true, name: true } } },
  });
  if (!client) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json({
    ...client,
    // «Срочно» override for the client card (Decimals as plain numbers).
    urgencyFeeMdl: toFeeMdl(client.urgencyFeeMdl),
    dealerUrgency: {
      mode: dealerUrgencyMode(client),
      amountMdl: toFeeMdl(client.urgencyFeeMdl),
      globalFeeMdl: await getGlobalDealerUrgencyFeeMdl(),
    },
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  const denied = requireSuperAdmin(user);
  if (denied) return denied;

  const { id } = await params;
  const existing = await prisma.studioCustomer.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const body = await request.json();

    // `isDealer` and `email` may be sent on their own without a full client
    // payload. Otherwise we still go through `createClientBodySchema` so that
    // kind-specific validation (LEGAL needs IDNO, etc.) keeps holding.
    const isDealerUpdate =
      typeof body.isDealer === "boolean" ? body.isDealer : undefined;
    const emailUpdate =
      typeof body.email === "string" || body.email === null
        ? body.email
        : undefined;

    const merged = {
      kind: body.kind ?? existing.kind,
      phone: body.phone !== undefined ? body.phone : existing.phone ?? undefined,
      personName:
        body.personName !== undefined ? body.personName : existing.personName ?? undefined,
      companyName:
        body.companyName !== undefined ? body.companyName : existing.companyName ?? undefined,
      companyIdno:
        body.companyIdno !== undefined ? body.companyIdno : existing.companyIdno ?? undefined,
      extraContacts:
        body.extraContacts !== undefined
          ? body.extraContacts ?? undefined
          : existing.extraContacts ?? undefined,
    };
    const validated = createClientBodySchema.parse(merged);

    const phoneNorm =
      validated.kind === "INDIVIDUAL"
        ? normalizedPhoneForDb(validated.phone!)
        : normalizedPhoneForDb(validated.phone?.trim() ?? "") ?? null;

    // Only a phone / IDNO that changed is checked: dealer / email toggles and
    // name edits must keep working on duplicates that already exist in the DB.
    const nextIdno = validated.kind === "LEGAL" ? validated.companyIdno : null;
    // A kind change (person ↔ company) re-checks the phone against the new kind.
    const phoneChanged =
      phoneMatchKey(phoneNorm) !== phoneMatchKey(existing.phoneNormalized) ||
      validated.kind !== existing.kind;
    const idnoChanged = normalizeIdno(nextIdno) !== normalizeIdno(existing.companyIdno);
    const dup =
      phoneChanged || idnoChanged
        ? await findDuplicateClient({
            kind: validated.kind,
            phoneNormalized: phoneChanged ? phoneNorm : null,
            companyIdno: idnoChanged ? nextIdno : null,
            excludeId: id,
          })
        : null;
    if (dup) {
      return NextResponse.json(duplicateClientResponseBody(dup), { status: 409 });
    }

    const client = await prisma.studioCustomer.update({
      where: { id },
      data: {
        kind: validated.kind,
        phone: validated.phone?.trim() || null,
        phoneNormalized: phoneNorm,
        personName: validated.personName?.trim() || null,
        companyName: validated.companyName?.trim() || null,
        companyIdno: validated.companyIdno?.trim() || null,
        extraContacts: validated.extraContacts?.trim() || null,
        ...(isDealerUpdate !== undefined ? { isDealer: isDealerUpdate } : {}),
        ...(emailUpdate !== undefined
          ? { email: typeof emailUpdate === "string" ? emailUpdate.trim() || null : null }
          : {}),
      },
      include: { userAccount: { select: { id: true, name: true } } },
    });

    // Keep the linked User row in sync if the client's normalized phone changed
    // (so cabinet login by phone keeps working after edits).
    if (client.userAccount && phoneNorm && phoneNorm !== existing.phoneNormalized) {
      await prisma.user.update({
        where: { id: client.userAccount.id },
        data: { phoneNormalized: phoneNorm },
      });
    }

    return NextResponse.json(client);
  } catch (error) {
    console.error("Failed to update client:", error);
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", details: error.flatten() },
        { status: 400 },
      );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 400 },
      );
    }
    if (error instanceof Prisma.PrismaClientValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    const message =
      error instanceof Error ? error.message : "Failed to update client";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  const denied = requireSuperAdmin(user);
  if (denied) return denied;

  const { id } = await params;
  try {
    // Cascade: drop the linked portal account so we don't leave an orphan login.
    const client = await prisma.studioCustomer.findUnique({
      where: { id },
      include: { userAccount: true },
    });
    if (!client) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    // Invoices reference the client with ON DELETE RESTRICT: say so instead of
    // failing the delete (it used to surface as a misleading «Не найдено»).
    const invoiceCount = await prisma.invoice.count({ where: { clientId: id } });
    if (invoiceCount > 0) {
      return NextResponse.json(
        { error: "client_has_invoices", invoiceCount },
        { status: 409 },
      );
    }
    await prisma.$transaction(async (tx) => {
      if (client.userAccount) {
        await tx.session.deleteMany({ where: { userId: client.userAccount.id } });
        await tx.user.delete({ where: { id: client.userAccount.id } });
      }
      await tx.studioCustomer.delete({ where: { id } });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/admin/clients/[id]:", error);
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      if (error.code === "P2003") {
        return NextResponse.json({ error: "client_has_links" }, { status: 409 });
      }
    }
    return NextResponse.json({ error: "Failed to delete client" }, { status: 500 });
  }
}
