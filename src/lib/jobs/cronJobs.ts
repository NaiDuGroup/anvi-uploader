/**
 * Handlers of the nightly data crons (the route files stay thin, so the main
 * and the «retry» schedule share one implementation). Each run is recorded
 * by `trackJob` (`job_run` in the «Журнал»); a failure alerts the staff chat.
 */
import { NextResponse, type NextRequest } from "next/server";
import { syncFiscalInvoices, enrichFiscalInvoiceDetails } from "@/lib/efactura/sync";
import { runAutoMatch } from "@/lib/reconciliation/autoMatch";
import { isEFacturaLive } from "@/lib/efactura";
import { syncPurchaseInvoices } from "@/lib/purchasing/syncPurchaseInvoices";
import { isMaibApiConfigured, isMaibAutoImportEnabled } from "@/lib/maibApi/config";
import { MaibApiError, maibErrorTextRu } from "@/lib/maibApi/errors";
import { importFromMaibApi, recentImportWindow } from "@/lib/maibApi/importStatements";
import { refreshSupplierPaymentStates } from "@/lib/bookkeeping/supplierPaymentsLoad";
import { runJobsWatchdog, trackJob, type JobSlot } from "./jobRun";

/** Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; without the env var the check is off (local dev). */
export function cronUnauthorized(request: NextRequest): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

// ── e-Factura sales ─────────────────────────────────────────────────────────

/** Max enrich chunks per cron run (~50 invoices × delay ≈ stays under 300s). */
const ENRICH_CHUNKS = 6;
const ENRICH_LIMIT = 50;

/**
 * Daily e-Factura sync: discover identities (Accepted + Search Sent/Completed +
 * Archive), drain a large slice of missing XML details, then auto-match bank
 * payments. Idempotent; leftover enrich work resumes on the next run.
 */
export async function handleEfacturaSalesCron(request: NextRequest, slot: JobSlot): Promise<NextResponse> {
  const denied = cronUnauthorized(request);
  if (denied) return denied;

  const run = await trackJob(
    "efactura_sales",
    async () => {
      if (!isEFacturaLive()) {
        return { value: { ok: true, skipped: "efactura_mock" } as Record<string, unknown>, skipped: "efactura_mock" };
      }
      const sync = await syncFiscalInvoices();
      const enrichRuns: Array<{ processed: number; settledFound: number; remaining: number }> = [];
      for (let i = 0; i < ENRICH_CHUNKS; i++) {
        const enrich = await enrichFiscalInvoiceDetails({ limit: ENRICH_LIMIT });
        enrichRuns.push({ processed: enrich.processed, settledFound: enrich.settledFound, remaining: enrich.remaining });
        if (enrich.remaining <= 0 || enrich.processed === 0) break;
      }
      const match = await runAutoMatch({ autoApply: true });
      const enrichProcessed = enrichRuns.reduce((n, r) => n + r.processed, 0);
      const enrichRemaining = enrichRuns.length > 0 ? enrichRuns[enrichRuns.length - 1]!.remaining : 0;
      return {
        value: {
          ok: true,
          sync,
          enrich: { chunks: enrichRuns.length, processed: enrichProcessed, remaining: enrichRemaining },
          match,
        } as Record<string, unknown>,
        summary:
          `фактур в e-Factura: ${sync.fetched}, сохранено: ${sync.upserted}` +
          `, детали: ${enrichProcessed}${enrichRemaining > 0 ? ` (осталось ${enrichRemaining})` : ""}` +
          `, оплат сопоставлено: ${match.applied}`,
      };
    },
    { slot },
  );
  if (!run.ok) return NextResponse.json({ error: "e-Factura sync failed" }, { status: 500 });
  return NextResponse.json(run.value);
}

// ── e-Factura purchases ─────────────────────────────────────────────────────

/**
 * Incoming supplier invoices (we are the buyer): import new e-Factura invoices
 * and auto-post lines covered by trusted supplier mappings.
 */
export async function handleEfacturaPurchasesCron(request: NextRequest, slot: JobSlot): Promise<NextResponse> {
  const denied = cronUnauthorized(request);
  if (denied) return denied;

  const run = await trackJob(
    "efactura_purchases",
    async () => {
      const result = await syncPurchaseInvoices();
      if (result.skipped) return { value: result, skipped: result.skipped };
      return {
        value: result,
        summary:
          `найдено: ${result.discovered}, новых фактур: ${result.imported}, проведено авто: ${result.autoPosted}` +
          `, к разбору: ${result.needsReview}` +
          (result.failedDetails > 0 ? `, не скачано XML: ${result.failedDetails}` : ""),
      };
    },
    { slot },
  );
  if (!run.ok) return NextResponse.json({ error: "purchase_sync_failed" }, { status: 500 });
  return NextResponse.json({ ok: true, ...run.value });
}

// ── MAIB statements ─────────────────────────────────────────────────────────

/**
 * Daily MAIB statement pull: the last 7 days through today, read only.
 * Idempotent — rows already in «Сверка» are skipped by their dedupe key; new
 * rows are auto-matched. Does nothing until the keys are set AND
 * MAIB_API_AUTO_IMPORT=1 (recorded as a skipped run).
 */
export async function handleMaibStatementsCron(request: NextRequest): Promise<NextResponse> {
  const denied = cronUnauthorized(request);
  if (denied) return denied;

  type Body = Record<string, unknown>;
  const run = await trackJob<Body>(
    "maib_statements",
    async () => {
      if (!isMaibApiConfigured()) {
        return { value: { ok: true, skipped: "maib_api_not_configured" }, skipped: "maib_api_not_configured" };
      }
      if (!isMaibAutoImportEnabled()) {
        return { value: { ok: true, skipped: "maib_api_auto_import_off" }, skipped: "maib_api_auto_import_off" };
      }
      const { from, to } = recentImportWindow();
      // importFromMaibApi also writes its own `bank_api_import` entry («Последняя загрузка»).
      const result = await importFromMaibApi({ from, to, dryRun: false, triggeredBy: null });
      // Stage 4: states of open payment orders (≤ 35 days old) + match them to the new outgoing rows.
      let payments: Awaited<ReturnType<typeof refreshSupplierPaymentStates>> | { error: string } | null = null;
      try {
        payments = await refreshSupplierPaymentStates({ actor: null });
      } catch (error) {
        console.error("maib cron: payment order states not refreshed:", error);
        payments = { error: error instanceof Error ? error.message : String(error) };
      }
      return {
        value: {
          ok: true,
          payments,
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
        },
        summary: `${from} – ${to}: из банка ${result.fetchedTotal}, новых: ${result.insertedTotal}`,
      };
    },
    { errorText: (e) => (e instanceof MaibApiError ? maibErrorTextRu(e) : e instanceof Error ? e.message : String(e)) },
  );
  if (!run.ok) return NextResponse.json({ ok: false, error: "maib_import_failed", message: run.error }, { status: 500 });
  return NextResponse.json(run.value);
}

// ── Watchdog ────────────────────────────────────────────────────────────────

/** Daily: alert the staff chat about jobs without a successful run for > 26 h (once per job per day). */
export async function handleJobsWatchdogCron(request: NextRequest): Promise<NextResponse> {
  const denied = cronUnauthorized(request);
  if (denied) return denied;
  try {
    const result = await runJobsWatchdog();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("jobs watchdog failed:", error);
    return NextResponse.json({ error: "watchdog_failed" }, { status: 500 });
  }
}
