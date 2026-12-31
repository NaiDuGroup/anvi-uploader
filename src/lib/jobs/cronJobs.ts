/**
 * Handlers of the nightly data crons (the route files stay thin, so the main
 * and the «retry» schedule share one implementation). Each run is recorded
 * by `trackJob` (`job_run` in the «Журнал»); a failure alerts the staff chat.
 */
import { NextResponse, type NextRequest } from "next/server";
import { syncFiscalInvoices, enrichFiscalInvoiceDetails, type SalesListKey } from "@/lib/efactura/sync";
import { runAutoMatch } from "@/lib/reconciliation/autoMatch";
import { isEFacturaLive } from "@/lib/efactura";
import { syncPurchaseInvoices } from "@/lib/purchasing/syncPurchaseInvoices";
import { isMaibApiConfigured, isMaibAutoImportEnabled } from "@/lib/maibApi/config";
import { MaibApiError, maibErrorTextRu } from "@/lib/maibApi/errors";
import { importFromMaibApi, recentImportWindow } from "@/lib/maibApi/importStatements";
import { refreshSupplierPaymentStates } from "@/lib/bookkeeping/supplierPaymentsLoad";
import type { PurchaseSyncResult } from "@/lib/purchasing/dto";
import { askAboutNewPurchaseInvoices } from "@/lib/telegramBook/asksServer";
import type { AskRunResult } from "@/lib/telegramBook/asks";
import { runJobsWatchdog, trackJob, type JobOutcome, type JobSlot } from "./jobRun";

/** Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`; without the env var the check is off (local dev). */
export function cronUnauthorized(request: NextRequest): NextResponse | null {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

// ── Time budget ─────────────────────────────────────────────────────────────

/**
 * Long e-Factura jobs stop starting new SOAP calls this long after they begin.
 * Vercel kills the function at 300 s (maxDuration); one SOAP call may still
 * take its own 25 s timeout after the deadline, plus the final log write.
 */
export const JOB_TIME_BUDGET_MS = 240_000;

/** Summary tail of a run stopped by its time budget (still a successful run). */
export const STOPPED_BY_TIME_RU = "остановлено по времени, остаток — в следующий запуск";

export interface JobBudgetDeps {
  /** Overall budget from the job start (default {@link JOB_TIME_BUDGET_MS}). */
  budgetMs?: number;
  now?: () => number;
}

function makeShouldStop(deps: JobBudgetDeps): () => boolean {
  const now = deps.now ?? Date.now;
  const stopAt = now() + (deps.budgetMs ?? JOB_TIME_BUDGET_MS);
  return () => now() >= stopAt;
}

// ── e-Factura sales ─────────────────────────────────────────────────────────

/** Max enrich chunks per cron run (each also stops at the time budget). */
const ENRICH_CHUNKS = 6;
const ENRICH_LIMIT = 50;

const SALES_LIST_RU: Readonly<Record<SalesListKey, string>> = {
  accepted: "принятые",
  search: "поиск",
  archive: "архив",
};

/** «Журнал» line of a sales run. */
export function salesSummary(r: {
  /** Accepted list (`GetAcceptedInvoices`). */
  fetched: number;
  /** Rows found by `SearchInvoices` (Sent / Completed folders). */
  searchedListed: number;
  /** Rows on the archive pages. */
  archivedListed: number;
  /** Archive rows that were not in the table yet. */
  archivedCreated: number;
  /** Rows that left the lists and got a new status (rejected / cancelled). */
  statusUpdated: number;
  enrichProcessed: number;
  enrichRemaining: number;
  /** null = auto-match skipped (no time left; it reruns next time). */
  matched: number | null;
  stoppedByTime: boolean;
  /** Lists that did not answer (fully); the run went on without them. */
  failedLists?: readonly SalesListKey[];
}): string {
  // The three lists may overlap: «найдено» is what e-Factura returned, not distinct invoices.
  const found = r.fetched + r.searchedListed + r.archivedListed;
  return (
    `найдено в e-Factura: ${found} (принятые ${r.fetched}, поиск ${r.searchedListed}, архив ${r.archivedListed})` +
    `, новых из архива: ${r.archivedCreated}` +
    (r.statusUpdated > 0 ? `, статус изменился: ${r.statusUpdated}` : "") +
    `, детали: ${r.enrichProcessed}${r.enrichRemaining > 0 ? ` (осталось ${r.enrichRemaining})` : ""}` +
    (r.matched === null ? ", сопоставление оплат — в следующий запуск" : `, оплат сопоставлено: ${r.matched}`) +
    (r.failedLists?.length ? `; не ответили списки: ${r.failedLists.map((k) => SALES_LIST_RU[k]).join(", ")}` : "") +
    (r.stoppedByTime ? `; ${STOPPED_BY_TIME_RU}` : "")
  );
}

/**
 * Daily e-Factura sync: discover identities (Accepted + Search Sent/Completed +
 * Archive), drain a large slice of missing XML details, then auto-match bank
 * payments. Idempotent; leftover work resumes on the next run. Stops starting
 * SOAP calls at the time budget: what is saved stays, the run is still ok and
 * its summary says it was stopped; auto-match runs only if time is left.
 */
export async function runEfacturaSalesJob(deps: JobBudgetDeps = {}): Promise<JobOutcome<Record<string, unknown>>> {
  if (!isEFacturaLive()) {
    return { value: { ok: true, skipped: "efactura_mock" }, skipped: "efactura_mock" };
  }
  const shouldStop = makeShouldStop(deps);
  const sync = await syncFiscalInvoices({ shouldStop });
  let stoppedByTime = sync.stoppedByTime;
  const enrichRuns: Array<{ processed: number; settledFound: number; remaining: number }> = [];
  for (let i = 0; i < ENRICH_CHUNKS && !stoppedByTime; i++) {
    if (shouldStop()) {
      stoppedByTime = true;
      break;
    }
    const enrich = await enrichFiscalInvoiceDetails({ limit: ENRICH_LIMIT, shouldStop });
    enrichRuns.push({ processed: enrich.processed, settledFound: enrich.settledFound, remaining: enrich.remaining });
    if (enrich.stoppedByTime) stoppedByTime = true;
    if (enrich.remaining <= 0 || enrich.processed === 0) break;
  }
  if (!stoppedByTime && shouldStop()) stoppedByTime = true;
  // DB only, but skipped when the budget is spent: the next run matches the same payments.
  const match = stoppedByTime ? null : await runAutoMatch({ autoApply: true });
  const enrichProcessed = enrichRuns.reduce((n, r) => n + r.processed, 0);
  const enrichRemaining = enrichRuns.length > 0 ? enrichRuns[enrichRuns.length - 1]!.remaining : 0;
  return {
    value: {
      ok: true,
      sync,
      enrich: { chunks: enrichRuns.length, processed: enrichProcessed, remaining: enrichRemaining },
      match: match ?? { skipped: "time_budget" },
      stoppedByTime,
    },
    summary: salesSummary({
      fetched: sync.fetched,
      searchedListed: sync.searchedListed,
      archivedListed: sync.archivedListed,
      archivedCreated: sync.archivedCreated,
      statusUpdated: sync.statusUpdated,
      enrichProcessed,
      enrichRemaining,
      matched: match ? match.applied : null,
      stoppedByTime,
      failedLists: sync.failedLists,
    }),
  };
}

export async function handleEfacturaSalesCron(request: NextRequest, slot: JobSlot): Promise<NextResponse> {
  const denied = cronUnauthorized(request);
  if (denied) return denied;

  const run = await trackJob("efactura_sales", () => runEfacturaSalesJob(), { slot });
  if (!run.ok) return NextResponse.json({ error: "e-Factura sync failed" }, { status: 500 });
  return NextResponse.json(run.value);
}

// ── e-Factura purchases ─────────────────────────────────────────────────────

/** «Журнал» line of a purchases run: invoices to review first, their lines in brackets. */
export function purchasesSummary(r: PurchaseSyncResult): string {
  return (
    `найдено: ${r.discovered}, новых фактур: ${r.imported}, строк проведено авто: ${r.autoPosted}` +
    `, фактур к разбору: ${r.needsReviewInvoices} (строк: ${r.needsReview})` +
    (r.failedDetails > 0 ? `, не скачано XML: ${r.failedDetails}` : "") +
    (r.stoppedByTime ? `; ${STOPPED_BY_TIME_RU}` : "")
  );
}

/** Result of the bot questions after the sync (`{ error }` = they failed, the sync did not). */
export type PurchaseAsksOutcome = AskRunResult | { error: string };

/** «Журнал» tail of the bot questions (empty when nothing to say). */
export function asksSummary(a: PurchaseAsksOutcome | undefined): string {
  if (!a) return "";
  if ("error" in a) return `; вопросы в Telegram не отправлены (ошибка: ${a.error})`;
  if (a.skipped === "time_budget") return "; вопросы в Telegram — в следующий запуск";
  const parts: string[] = [];
  if (a.asked > 0 || a.rest > 0) parts.push(`вопросов в Telegram: ${a.asked}${a.rest > 0 ? ` (ещё ${a.rest} — в следующий запуск)` : ""}`);
  // A refused message (bot removed from the group, the group id changed) must be visible in «Журнал».
  if (a.failed > 0) parts.push(`вопросы в Telegram не отправлены: ${a.failed} (Telegram отказал — проверьте бота в группе)`);
  if (a.reopened) parts.push(`снова открыто вопросов без ответа 2 ч: ${a.reopened}`);
  return parts.length ? `; ${parts.join("; ")}` : "";
}

/**
 * Incoming supplier invoices (we are the buyer): import new e-Factura invoices
 * and auto-post lines covered by trusted supplier mappings (same time budget).
 * Then (stage 2 of the bookkeeping bot) the staff group is asked about the new
 * invoices — inside the same budget (no message once it is spent; those are
 * asked next run) and never failing the job.
 */
export async function runEfacturaPurchasesJob(
  deps: JobBudgetDeps & { askNewInvoices?: (shouldStop: () => boolean) => Promise<PurchaseAsksOutcome> } = {},
): Promise<JobOutcome<PurchaseSyncResult & { telegramAsks?: PurchaseAsksOutcome }>> {
  const shouldStop = makeShouldStop(deps);
  const result = await syncPurchaseInvoices({ shouldStop });
  if (result.skipped) return { value: result, skipped: result.skipped };
  let telegramAsks: PurchaseAsksOutcome;
  try {
    telegramAsks = await (deps.askNewInvoices ?? askAboutNewPurchaseInvoices)(shouldStop);
  } catch (error) {
    console.error("purchases job: telegram questions failed:", error);
    telegramAsks = { error: error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200) };
  }
  return { value: { ...result, telegramAsks }, summary: purchasesSummary(result) + asksSummary(telegramAsks) };
}

export async function handleEfacturaPurchasesCron(request: NextRequest, slot: JobSlot): Promise<NextResponse> {
  const denied = cronUnauthorized(request);
  if (denied) return denied;

  const run = await trackJob("efactura_purchases", () => runEfacturaPurchasesJob(), { slot });
  if (!run.ok) return NextResponse.json({ error: "purchase_sync_failed" }, { status: 500 });
  return NextResponse.json({ ok: true, ...run.value });
}

// ── MAIB statements ─────────────────────────────────────────────────────────

/**
 * MAIB statement pull: the last 7 days through today, read only. Runs at 05:00
 * UTC every day («main») and again at 11:00 / 16:00 UTC on weekdays («midday» /
 * «evening»), so payments of the day reach the debt book the same day.
 * Idempotent — rows already in «Сверка» are skipped by their dedupe key; new
 * rows are auto-matched. Does nothing until the keys are set AND
 * MAIB_API_AUTO_IMPORT=1 (recorded as a skipped run).
 */
export async function handleMaibStatementsCron(request: NextRequest, slot: JobSlot = "main"): Promise<NextResponse> {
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
        summary:
          `${from} – ${to}: из банка ${result.fetchedTotal}, новых: ${result.insertedTotal}` +
          (result.namelessTwinsTotal ? `, повторов без названия: ${result.namelessTwinsTotal}` : "") +
          (result.enrichedTotal ? `, дополнено плательщиком: ${result.enrichedTotal}` : ""),
      };
    },
    {
      slot,
      errorText: (e) => (e instanceof MaibApiError ? maibErrorTextRu(e) : e instanceof Error ? e.message : String(e)),
    },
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
