import { NextRequest, NextResponse } from "next/server";
import { isMaibApiConfigured, isMaibAutoImportEnabled } from "@/lib/maibApi/config";
import { MaibApiError } from "@/lib/maibApi/errors";
import { importFromMaibApi, recentImportWindow } from "@/lib/maibApi/importStatements";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Daily MAIB statement pull (Vercel cron): the last 7 days through today, read
 * only. Idempotent — rows already in «Сверка» (from CSV or an earlier run) are
 * skipped by their dedupe key; new rows are auto-matched. Does nothing until
 * the keys are set AND MAIB_API_AUTO_IMPORT=1 (owner checks a dry run first).
 */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isMaibApiConfigured()) {
    return NextResponse.json({ ok: true, skipped: "maib_api_not_configured" });
  }
  if (!isMaibAutoImportEnabled()) {
    return NextResponse.json({ ok: true, skipped: "maib_api_auto_import_off" });
  }

  const { from, to } = recentImportWindow();
  try {
    const result = await importFromMaibApi({ from, to, dryRun: false, triggeredBy: null });
    return NextResponse.json({
      ok: true,
      from,
      to,
      fetched: result.fetchedTotal,
      inserted: result.insertedTotal,
      accounts: result.accounts.map((a) => ({
        account: a.accountNumber,
        group: a.group,
        fetched: a.fetched,
        inserted: a.inserted,
      })),
      match: result.match,
    });
  } catch (error) {
    // The failure is already in the «Журнал» (importFromMaibApi records it).
    const kind = error instanceof MaibApiError ? error.kind : "unknown";
    console.error("MAIB statements cron failed:", kind, error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "maib_import_failed", kind }, { status: 500 });
  }
}

/** Vercel Cron invokes routes with GET; POST stays for manual runs. */
export { POST as GET };
