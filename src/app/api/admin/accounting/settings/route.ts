import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import {
  getOrCreateAccountingSettings,
  invalidateAccountingSettings,
} from "@/lib/accounting/accountingSettings";
import {
  accountingProductionSettingsPatchSchema,
} from "@/lib/validations";
import { parseProductionCostsJson } from "@/lib/accounting/types";
import { parsePriceExceptions } from "@/lib/postcard/postcard";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSuperAdmin(user.role)) {
    return NextResponse.json(
      { error: "Forbidden: superadmin only" },
      { status: 403 },
    );
  }

  const row = await getOrCreateAccountingSettings();
  const productionCosts = parseProductionCostsJson(row.productionCosts);
  const company = await getOrCreateCompanyProfile();
  return NextResponse.json({
    productionCosts,
    priceExceptions: priceExceptionsOf(row.productionCosts),
    currency: company.currency,
    updatedAt: row.updatedAt.toISOString(),
  });
}

function asRecord(v: unknown): Record<string, unknown> {
  return v != null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** «Исключения из формулы» as the price engine reads them (`productionCosts.postcard.priceExceptions`). */
function priceExceptionsOf(raw: unknown) {
  return parsePriceExceptions(asRecord(asRecord(raw).postcard).priceExceptions);
}

export async function PATCH(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSuperAdmin(user.role)) {
    return NextResponse.json(
      { error: "Forbidden: superadmin only" },
      { status: 403 },
    );
  }

  try {
    const raw = (await request.json()) as unknown;
    const { priceExceptions, ...body } = accountingProductionSettingsPatchSchema.parse(raw);
    // The settings this form does not edit (`postcard`, `stickerSheet`…) stay as stored.
    const stored = asRecord((await prisma.accountingSettings.findUnique({ where: { id: "default" } }))?.productionCosts);
    const next: Record<string, unknown> = { ...stored, ...body };
    if (priceExceptions !== undefined) {
      next.postcard = { ...asRecord(stored.postcard), priceExceptions };
    }
    const updated = await prisma.accountingSettings.upsert({
      where: { id: "default" },
      create: { id: "default", productionCosts: next as Prisma.InputJsonObject },
      update: { productionCosts: next as Prisma.InputJsonObject },
    });
    invalidateAccountingSettings();
    const company = await getOrCreateCompanyProfile();
    return NextResponse.json({
      productionCosts: parseProductionCostsJson(updated.productionCosts),
      priceExceptions: priceExceptionsOf(updated.productionCosts),
      currency: company.currency,
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Validation failed", details: e.flatten() },
        { status: 400 },
      );
    }
    console.error("PATCH /api/admin/accounting/settings:", e);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
