/**
 * Nightly data jobs, server side: every cron run (ok, skipped or failed) is one
 * `job_run` row in the «Журнал» (ReconciliationAuditLog, entity_type `job`,
 * entity_id = job key); a failure also goes to the staff Telegram chat. The
 * watchdog alerts once a day per job that has had no successful run for more
 * than 26 hours (whatever the cause: the cron never fired, or kept failing).
 */
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/settlements/audit";
import { sendTelegram } from "@/lib/notify/telegram";
import {
  JOB_ENTITY_TYPE,
  JOB_KEYS,
  JOB_RUN_AUDIT_ACTION,
  JOB_STALE_ALERT_AUDIT_ACTION,
  cleanJobError,
  formatJobFailedAlert,
  formatStaleJobsAlert,
  isStale,
  staleJobsToAlert,
  type JobKey,
  type JobStatusDto,
} from "./jobStatus";

export * from "./jobStatus";

/** The bank import's own «Журнал» action (manual «Обновить из банка» counts as fresh data too). */
const BANK_IMPORT_ACTION = "bank_api_import";

export type JobSlot = "main" | "retry";

export interface JobRunRecord {
  job: JobKey;
  ok: boolean;
  startedAt: Date;
  durationMs: number;
  /** Short counts line, e.g. «новых фактур: 3». */
  summary?: string | null;
  /** Failed run: trimmed error text (no secrets). */
  error?: string | null;
  /** Deliberate skip (job switched off / mock mode): why. Counts as ok. */
  skipped?: string | null;
  slot?: JobSlot;
}

/** Writes one `job_run` row. Never throws (the log write is best effort). */
export async function recordJobRun(r: JobRunRecord): Promise<void> {
  await writeAudit(null, {
    action: JOB_RUN_AUDIT_ACTION,
    entityType: JOB_ENTITY_TYPE,
    entityId: r.job,
    details: {
      job: r.job,
      ok: r.ok,
      startedAt: r.startedAt.toISOString(),
      durationMs: Math.max(0, Math.round(r.durationMs)),
      summary: r.skipped ? `skipped: ${r.skipped}` : (r.summary ?? null),
      skipped: r.skipped ?? null,
      error: r.ok ? null : cleanJobError(r.error ?? "неизвестная ошибка"),
      slot: r.slot ?? "main",
    },
  });
}

export interface JobOutcome<T> {
  value: T;
  summary?: string;
  skipped?: string | null;
}

export interface TrackJobDeps {
  notify?: (html: string) => Promise<unknown>;
  now?: () => number;
  /** Turns a thrown error into the Russian text for the log / alert (default: its message). */
  errorText?: (error: unknown) => string;
}

export type TrackedJob<T> = { ok: true; value: T; durationMs: number } | { ok: false; error: string; durationMs: number };

/**
 * Runs one nightly job: records the run, alerts the staff chat on failure.
 * Never throws — the cron route answers from the returned outcome.
 */
export async function trackJob<T>(
  job: JobKey,
  task: () => Promise<JobOutcome<T>>,
  opts: { slot?: JobSlot } & TrackJobDeps = {},
): Promise<TrackedJob<T>> {
  const now = opts.now ?? Date.now;
  const started = now();
  try {
    const out = await task();
    const durationMs = now() - started;
    await recordJobRun({
      job,
      ok: true,
      startedAt: new Date(started),
      durationMs,
      summary: out.summary ?? null,
      skipped: out.skipped ?? null,
      slot: opts.slot,
    });
    return { ok: true, value: out.value, durationMs };
  } catch (error) {
    const durationMs = now() - started;
    console.error(`[jobs] ${job} failed:`, error);
    let text: string;
    try {
      text = cleanJobError(opts.errorText ? opts.errorText(error) : error);
    } catch {
      text = cleanJobError(error);
    }
    await recordJobRun({ job, ok: false, startedAt: new Date(started), durationMs, error: text, slot: opts.slot });
    try {
      await (opts.notify ?? sendTelegram)(formatJobFailedAlert(job, text));
    } catch (e) {
      console.error("[jobs] failure alert not sent:", e);
    }
    return { ok: false, error: text, durationMs };
  }
}

// ── Status («Данные обновлены» strip, watchdog) ─────────────────────────────

type Details = Record<string, unknown>;

function detailsOf(v: unknown): Details {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Details) : {};
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function newer(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() >= b.getTime() ? a : b;
}

/** Fallback when a job never recorded a run (first days after this feature went live). */
async function fallbackOkAt(job: JobKey): Promise<Date | null> {
  if (job === "efactura_sales") {
    const r = await prisma.fiscalInvoice.aggregate({ _max: { lastSyncedAt: true } });
    return r._max.lastSyncedAt ?? null;
  }
  if (job === "efactura_purchases") {
    const r = await prisma.purchaseInvoice.aggregate({ _max: { lastSyncedAt: true } });
    return r._max.lastSyncedAt ?? null;
  }
  return null;
}

async function lastBankImportOkAt(): Promise<Date | null> {
  const row = await prisma.reconciliationAuditLog.findFirst({
    where: { action: BANK_IMPORT_ACTION, details: { path: ["ok"], equals: true } },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { at: true },
  });
  return row?.at ?? null;
}

export async function getJobStatus(job: JobKey): Promise<JobStatusDto> {
  const where = { action: JOB_RUN_AUDIT_ACTION, entityType: JOB_ENTITY_TYPE, entityId: job };
  const [lastRun, lastOk] = await Promise.all([
    prisma.reconciliationAuditLog.findFirst({ where, orderBy: [{ at: "desc" }, { id: "desc" }] }),
    prisma.reconciliationAuditLog.findFirst({
      where: { ...where, details: { path: ["ok"], equals: true } },
      orderBy: [{ at: "desc" }, { id: "desc" }],
    }),
  ]);
  const runDetails = detailsOf(lastRun?.details);
  let okAt: Date | null = lastOk?.at ?? null;
  let skipped = lastOk ? str(detailsOf(lastOk.details).skipped) : null;
  if (!lastRun) okAt = await fallbackOkAt(job);
  if (job === "maib_statements") {
    const bankAt = await lastBankImportOkAt();
    if (bankAt && (!okAt || bankAt.getTime() > okAt.getTime())) skipped = null;
    okAt = newer(okAt, bankAt);
  }
  return {
    job,
    lastOkAt: okAt?.toISOString() ?? null,
    lastOkSkipped: skipped,
    lastRunAt: lastRun?.at.toISOString() ?? null,
    lastRunOk: lastRun ? runDetails.ok === true : null,
    lastError: lastRun && runDetails.ok !== true ? str(runDetails.error) : null,
  };
}

export async function getJobStatuses(): Promise<JobStatusDto[]> {
  return Promise.all(JOB_KEYS.map((job) => getJobStatus(job)));
}

export interface WatchdogResult {
  stale: JobKey[];
  alerted: JobKey[];
}

/** Daily check: one Telegram alert listing stale jobs, at most once per job per Chișinău day. */
export async function runJobsWatchdog(deps: { notify?: (html: string) => Promise<{ status?: string } | unknown>; now?: Date } = {}): Promise<WatchdogResult> {
  const now = deps.now ?? new Date();
  const statuses = await getJobStatuses();
  const alerts = await Promise.all(
    JOB_KEYS.map((job) =>
      prisma.reconciliationAuditLog.findFirst({
        where: { action: JOB_STALE_ALERT_AUDIT_ACTION, entityType: JOB_ENTITY_TYPE, entityId: job },
        orderBy: [{ at: "desc" }, { id: "desc" }],
        select: { at: true },
      }),
    ),
  );
  const alertedAt: Partial<Record<JobKey, Date | null>> = {};
  JOB_KEYS.forEach((job, i) => {
    alertedAt[job] = alerts[i]?.at ?? null;
  });
  const stale = statuses.filter((s) => isStale(s.lastOkAt, now)).map((s) => s.job);
  const toAlert = staleJobsToAlert(statuses, alertedAt, now);
  if (toAlert.length === 0) return { stale, alerted: [] };

  let telegram = "failed";
  try {
    const res = (await (deps.notify ?? sendTelegram)(formatStaleJobsAlert(toAlert))) as { status?: string } | undefined;
    telegram = res?.status ?? "sent";
  } catch (e) {
    console.error("[jobs] watchdog alert not sent:", e);
  }
  await writeAudit(
    null,
    toAlert.map((s) => ({
      action: JOB_STALE_ALERT_AUDIT_ACTION,
      entityType: JOB_ENTITY_TYPE,
      entityId: s.job,
      details: { job: s.job, lastOkAt: s.lastOkAt, telegram },
    })),
  );
  return { stale, alerted: toAlert.map((s) => s.job) };
}
