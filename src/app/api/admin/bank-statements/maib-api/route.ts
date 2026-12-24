import { NextResponse } from "next/server";
import { isSuperAdmin } from "@/lib/roles";
import { actorOf } from "@/lib/settlements/audit";
import { requireBookkeepingReader, requireSuperAdmin } from "@/lib/settlements/guard";
import { isMaibApiConfigured, isMaibAutoImportEnabled } from "@/lib/maibApi/config";
import { MaibApiError, maibErrorTextRu } from "@/lib/maibApi/errors";
import {
  getLastMaibImportRun,
  importFromMaibApi,
  recentImportWindow,
  validateImportPeriod,
} from "@/lib/maibApi/importStatements";

export const runtime = "nodejs";
export const maxDuration = 300;

/** «Выписка из банка (API maib)» status: super admin + accountant (read-only). */
export async function GET() {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  try {
    const configured = isMaibApiConfigured();
    return NextResponse.json({
      configured,
      autoImport: isMaibAutoImportEnabled(),
      canRun: isSuperAdmin(g.user.role),
      lastRun: configured ? await getLastMaibImportRun() : null,
    });
  } catch (error) {
    console.error("GET /api/admin/bank-statements/maib-api:", error);
    return NextResponse.json({ error: "Failed to load" }, { status: 500 });
  }
}

/**
 * Super admin only.
 *  - `{ mode: "import" }` — real import of the last 7 days (as the cron does);
 *  - `{ mode: "dry_run", from: "YYYY-MM-DD", to: "YYYY-MM-DD" }` — read from
 *    the bank and compare with what is stored, without saving anything.
 *  - `history: true` (with a period) — «Старый период»: compare by day +
 *    direction + amount, for months loaded from the MAIB TXT (both modes).
 */
export async function POST(request: Request) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const mode = body.mode === "dry_run" ? "dry_run" : body.mode === "import" ? "import" : null;
  if (!mode) return NextResponse.json({ error: "invalid_mode" }, { status: 400 });

  if (!isMaibApiConfigured()) {
    return NextResponse.json(
      { error: maibErrorTextRu({ kind: "not_configured" }), errorKind: "not_configured" },
      { status: 409 },
    );
  }

  let from: string;
  let to: string;
  // A dry run always needs a period; an import takes one when given (the
  // «Загрузить эти операции» button in the check dialog), else the last 7 days.
  const hasPeriod = typeof body.from === "string" || typeof body.to === "string";
  const history = body.history === true;
  if (history && !hasPeriod) {
    return NextResponse.json({ error: "Укажите даты периода", errorKind: "invalid_period" }, { status: 400 });
  }
  if (mode === "dry_run" || hasPeriod) {
    from = typeof body.from === "string" ? body.from : "";
    to = typeof body.to === "string" ? body.to : "";
    const invalid = validateImportPeriod(from, to);
    if (invalid) return NextResponse.json({ error: invalid, errorKind: "invalid_period" }, { status: 400 });
  } else {
    ({ from, to } = recentImportWindow());
  }

  try {
    const result = await importFromMaibApi({
      from,
      to,
      dryRun: mode === "dry_run",
      history,
      triggeredBy: actorOf(g.user),
    });
    return NextResponse.json({ result, lastRun: await getLastMaibImportRun() });
  } catch (error) {
    if (error instanceof MaibApiError) {
      return NextResponse.json(
        {
          error: maibErrorTextRu(error),
          errorKind: error.kind,
          bankMessage: error.bankMessage,
          lastRun: await getLastMaibImportRun().catch(() => null),
        },
        { status: error.kind === "not_configured" ? 409 : 502 },
      );
    }
    console.error("POST /api/admin/bank-statements/maib-api:", error);
    return NextResponse.json({ error: "Не удалось загрузить выписку" }, { status: 500 });
  }
}
