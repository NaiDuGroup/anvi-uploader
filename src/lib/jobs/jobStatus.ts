/**
 * Nightly data jobs (e-Factura sales / purchases, MAIB statements): keys,
 * staleness rule and display helpers. Pure — no Prisma, safe for client
 * components and unit tests. The server side (writing runs, the watchdog)
 * lives in `jobRun.ts`.
 */

export const JOB_KEYS = ["efactura_sales", "efactura_purchases", "maib_statements"] as const;
export type JobKey = (typeof JOB_KEYS)[number];

export function isJobKey(v: unknown): v is JobKey {
  return typeof v === "string" && (JOB_KEYS as readonly string[]).includes(v);
}

/** «Журнал» action of one run (ok or failed) and of one watchdog alert. */
export const JOB_RUN_AUDIT_ACTION = "job_run";
export const JOB_STALE_ALERT_AUDIT_ACTION = "job_stale_alert";
export const JOB_ENTITY_TYPE = "job";

/** A job without a successful run for longer than this is «stale». */
export const JOB_STALE_HOURS = 26;
const HOUR_MS = 3_600_000;

/**
 * A run is written as «started» before it begins and updated when it ends. A
 * started row older than this never finished: Vercel killed the function at
 * its 5-minute limit (maxDuration 300 s), so it counts as a failed run.
 */
export const JOB_ABORTED_AFTER_MS = 10 * 60_000;
/** Log / alert text of such a killed run. */
export const JOB_ABORTED_TEXT_RU = "оборван (не закончил за 5 минут)";

/** `details.state` of a run row: written before the task, then replaced by «finished». */
export const JOB_RUN_STATE_STARTED = "started";
export const JOB_RUN_STATE_FINISHED = "finished";

/** Outcome of the newest run as shown to people. */
export type JobRunState = "ok" | "failed" | "aborted" | "running";

/**
 * Reads one `job_run` row's details: finished ok / failed, still running
 * (started less than {@link JOB_ABORTED_AFTER_MS} ago) or aborted (started
 * long ago and never finished). `at` = the row's own time, used when the
 * details carry no startedAt.
 */
export function jobRunState(details: Record<string, unknown> | null | undefined, at: Date | string | null, now: Date = new Date()): JobRunState {
  const d = details ?? {};
  if (d.ok === true) return "ok";
  if (d.state === JOB_RUN_STATE_STARTED && typeof d.ok !== "boolean") {
    const started = typeof d.startedAt === "string" ? Date.parse(d.startedAt) : at ? new Date(at).getTime() : NaN;
    if (!Number.isFinite(started)) return "aborted";
    return now.getTime() - started > JOB_ABORTED_AFTER_MS ? "aborted" : "running";
  }
  return "failed";
}

/** What the «Данные обновлены» strip gets per job. */
export interface JobStatusDto {
  job: JobKey;
  /** Newest successful run (or the fallback source when the job never recorded a run). */
  lastOkAt: string | null;
  /** The newest run was a deliberate skip (e.g. MAIB auto-import off): its text. */
  lastOkSkipped: string | null;
  /** Newest run of any outcome. */
  lastRunAt: string | null;
  /** false when the newest run failed or was aborted; null while it is still running (or none yet). */
  lastRunOk: boolean | null;
  /** Error text of the newest run when it failed (aborted: {@link JOB_ABORTED_TEXT_RU}). */
  lastError: string | null;
  /** Outcome of the newest run (null = no run recorded yet). */
  lastRunState: JobRunState | null;
}

export interface DataFreshnessResponse {
  jobs: JobStatusDto[];
}

export function isStale(lastOkAt: string | Date | null, now: Date = new Date(), hours: number = JOB_STALE_HOURS): boolean {
  if (!lastOkAt) return true;
  const t = typeof lastOkAt === "string" ? Date.parse(lastOkAt) : lastOkAt.getTime();
  if (!Number.isFinite(t)) return true;
  return now.getTime() - t > hours * HOUR_MS;
}

/** «25.12 06:02» in Chișinău time. */
export function formatChisinauShort(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Chisinau",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  // Some ICU builds print midnight as «24».
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("day")}.${get("month")} ${hour}:${get("minute")}`;
}

/** Chișinău calendar day «YYYY-MM-DD» of an instant. */
export function chisinauDay(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Chisinau" }).format(at);
}

/** Russian names for alerts / the strip. */
export const JOB_NAMES_RU: Readonly<Record<JobKey, string>> = {
  efactura_sales: "e-Factura продажи",
  efactura_purchases: "e-Factura закупки",
  maib_statements: "Банк maib",
};

/** «Ночная загрузка <…> не прошла»: genitive-ish phrase per job. */
const JOB_ALERT_SUBJECT_RU: Readonly<Record<JobKey, string>> = {
  efactura_sales: "e-Factura (продажи)",
  efactura_purchases: "e-Factura (закупки)",
  maib_statements: "выписки maib",
};

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Telegram text (HTML) for a failed run. */
export function formatJobFailedAlert(job: JobKey, error: string): string {
  return `⚠️ Ночная загрузка ${JOB_ALERT_SUBJECT_RU[job]} не прошла: ${escapeHtml(error)}. Данные в бухгалтерии устаревают.`;
}

/** Telegram text (HTML) for the watchdog: jobs without a successful run for > 26 h. */
export function formatStaleJobsAlert(
  stale: readonly { job: JobKey; lastOkAt: string | null; lastRunState?: JobRunState | null; lastRunAt?: string | null }[],
): string {
  const rows = stale.map(
    (s) =>
      `• ${JOB_NAMES_RU[s.job]}: ${s.lastOkAt ? `не обновлялось с ${formatChisinauShort(s.lastOkAt)}` : "ещё ни разу не загружалось"}` +
      (s.lastRunState === "aborted"
        ? `; последний запуск${s.lastRunAt ? ` ${formatChisinauShort(s.lastRunAt)}` : ""} ${JOB_ABORTED_TEXT_RU}`
        : ""),
  );
  return [
    `⚠️ <b>Данные в бухгалтерии устарели</b> (больше ${JOB_STALE_HOURS} ч без успешной загрузки):`,
    ...rows,
    "Проверьте ночные загрузки или запустите их вручную.",
  ].join("\n");
}

/**
 * Watchdog decision: stale jobs that were not alerted yet today (Chișinău day).
 * `alertedAt` = newest watchdog alert per job.
 */
export function staleJobsToAlert<S extends Pick<JobStatusDto, "job" | "lastOkAt">>(
  statuses: readonly S[],
  alertedAt: Readonly<Partial<Record<JobKey, string | Date | null>>>,
  now: Date = new Date(),
): S[] {
  const today = chisinauDay(now);
  return statuses
    .filter((s) => isStale(s.lastOkAt, now))
    .filter((s) => {
      const a = alertedAt[s.job];
      if (!a) return true;
      const d = typeof a === "string" ? new Date(a) : a;
      return Number.isNaN(d.getTime()) || chisinauDay(d) !== today;
    });
}

/**
 * Error text safe for the log and a chat: one line, at most 300 characters,
 * no credentials (bearer tokens, URL passwords, key=value secrets).
 */
export function cleanJobError(error: unknown, max = 300): string {
  let text =
    error instanceof Error
      ? error.message || error.name
      : typeof error === "string"
        ? error
        : (() => {
            try {
              return JSON.stringify(error) ?? String(error);
            } catch {
              return String(error);
            }
          })();
  text = text
    .replace(/(bearer|basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 ***")
    .replace(/(\/\/[^/\s:@]+:)[^@\s/]+@/g, "$1***@")
    .replace(/\bbot\d+:[A-Za-z0-9_-]+/g, "bot***")
    .replace(/((?:password|passwd|secret|token|api[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, "$1***")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) text = "неизвестная ошибка";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
