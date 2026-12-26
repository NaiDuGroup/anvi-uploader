import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getBookkeepingSessionUser, getSessionUser } from "@/lib/auth";
import { canViewBookkeeping, isSuperAdmin } from "@/lib/roles";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { isFileStatementFormat, parseStatement } from "@/lib/bankStatement";
import {
  BANK_STATEMENT_INCLUDE,
  toSerializableBankStatement,
} from "@/lib/reconciliation/serialize";
import { saveParsedStatement } from "@/lib/reconciliation/importStatement";
import { runSupplierAutoMatchFor } from "@/lib/settlements/supplierMatchLoad";

export const runtime = "nodejs";

/** GET (read-only): super admin + accountant. */
function requireReader(user: Awaited<ReturnType<typeof getBookkeepingSessionUser>>) {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewBookkeeping(user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return null;
}

function requireStaff(user: Awaited<ReturnType<typeof getSessionUser>>) {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isSuperAdmin(user.role)) {
    return NextResponse.json(
      { error: "Forbidden: studio admin only" },
      { status: 403 },
    );
  }
  return null;
}

/** Decodes an uploaded file as text, falling back to Windows-1252 if UTF-8
 * produced replacement characters (MAIB exports are ASCII/Latin). */
function decodeText(buffer: Buffer): string {
  const utf8 = buffer.toString("utf8");
  if (utf8.includes("\uFFFD")) {
    return buffer.toString("latin1");
  }
  return utf8;
}

export async function GET() {
  const user = await getBookkeepingSessionUser();
  const denied = requireReader(user);
  if (denied) return denied;

  try {
    const statements = await prisma.bankStatement.findMany({
      include: BANK_STATEMENT_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return NextResponse.json({
      statements: statements.map(toSerializableBankStatement),
    });
  } catch (error) {
    console.error("GET /api/admin/bank-statements:", error);
    return NextResponse.json(
      { error: "Failed to load statements" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  const denied = requireStaff(user);
  if (denied) return denied;

  try {
    const form = await request.formData();
    const file = form.get("file");
    const format = form.get("format")?.toString() || "maib_csv";
    if (!isFileStatementFormat(format)) {
      return NextResponse.json({ error: `Unsupported statement format: ${format}` }, { status: 400 });
    }

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "No file provided (expected multipart field 'file')" },
        { status: 400 },
      );
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "Empty file" }, { status: 400 });
    }
    if (file.size > 20 * 1024 * 1024) {
      return NextResponse.json({ error: "File too large (max 20MB)" }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const content = decodeText(buffer);

    const profile = await getOrCreateCompanyProfile();
    const parsed = parseStatement(format, content, {
      ourFiscalCode: profile.fiscalCode,
      ourIban: profile.iban,
    });

    // A line-1 warning means the header itself was not recognized: the file is
    // not a supported statement layout, so reject it. An empty-but-recognized
    // statement (e.g. a card export with no activity) is imported with 0 rows.
    const headerUnrecognized = parsed.warnings.some((w) => w.line === 1);
    if (parsed.transactions.length === 0 && headerUnrecognized) {
      return NextResponse.json(
        {
          error: "Unrecognized statement format",
          warnings: parsed.warnings,
        },
        { status: 422 },
      );
    }

    const saved = await saveParsedStatement({
      parsed,
      fileName: file.name || "statement.csv",
      format,
      uploadedById: user!.id,
      raw: { body: buffer, contentType: "text/csv" },
    });
    const withMeta = saved.statement!;
    // Supplier payments: «Подобрать» for the suppliers of the new outgoing rows (logs, never throws).
    const supplierMatch = await runSupplierAutoMatchFor({ paymentIds: saved.debitIds }, "bank_import");

    return NextResponse.json(
      {
        statement: toSerializableBankStatement(withMeta),
        insertedCount: saved.insertedCount,
        parsedCount: saved.parsedCount,
        duplicateCount: saved.duplicateCount,
        namelessTwinCount: saved.namelessTwinCount,
        enrichedCount: saved.enrichedCount,
        supplierMatch,
        warnings: parsed.warnings,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("POST /api/admin/bank-statements:", error);
    const message =
      error instanceof Error ? error.message : "Failed to import statement";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
