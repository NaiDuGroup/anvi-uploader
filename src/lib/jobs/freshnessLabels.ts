/**
 * «Данные обновлены» strip texts (ru / ro / en) and the per-job decision:
 * fresh, stale (> 26 h without a successful run) or switched off. Pure.
 */
import { formatChisinauShort, isStale, type JobStatusDto } from "./jobStatus";

const LABELS = {
  ru: {
    title: "Данные обновлены",
    jobs: { efactura_sales: "e-Factura продажи", efactura_purchases: "e-Factura закупки", maib_statements: "Банк maib" },
    staleSince: (at: string) => `не обновлялось с ${at}`,
    never: "ещё не загружалось",
    lastFailed: (at: string, err: string) => `Последняя попытка ${at} не прошла: ${err}`,
    aborted: "оборвана — не закончила за 5 минут",
    timeout: "прервано (таймаут)",
    staleHint: "Больше 26 часов без успешной загрузки",
    skipped: {
      efactura_mock: "тестовый режим",
      maib_api_not_configured: "не подключено",
      maib_api_auto_import_off: "автозагрузка выключена",
    } as Record<string, string>,
    skippedOther: "пропущено",
  },
  ro: {
    title: "Date actualizate",
    jobs: { efactura_sales: "e-Factura vânzări", efactura_purchases: "e-Factura achiziții", maib_statements: "Banca maib" },
    staleSince: (at: string) => `neactualizat din ${at}`,
    never: "încă nu s-a încărcat",
    lastFailed: (at: string, err: string) => `Ultima încercare ${at} a eșuat: ${err}`,
    aborted: "întreruptă — nu s-a terminat în 5 minute",
    timeout: "întrerupt (timp expirat)",
    staleHint: "Peste 26 de ore fără o încărcare reușită",
    skipped: {
      efactura_mock: "mod de test",
      maib_api_not_configured: "neconectat",
      maib_api_auto_import_off: "încărcarea automată e oprită",
    } as Record<string, string>,
    skippedOther: "omis",
  },
  en: {
    title: "Data updated",
    jobs: { efactura_sales: "e-Factura sales", efactura_purchases: "e-Factura purchases", maib_statements: "maib bank" },
    staleSince: (at: string) => `not updated since ${at}`,
    never: "never loaded yet",
    lastFailed: (at: string, err: string) => `Last attempt ${at} failed: ${err}`,
    aborted: "cut off — did not finish within 5 minutes",
    timeout: "aborted (timeout)",
    staleHint: "More than 26 hours without a successful load",
    skipped: {
      efactura_mock: "test mode",
      maib_api_not_configured: "not connected",
      maib_api_auto_import_off: "auto-load is off",
    } as Record<string, string>,
    skippedOther: "skipped",
  },
};

export type FreshnessLabels = (typeof LABELS)["ru"];

export function freshnessLabels(locale: string): FreshnessLabels {
  return (LABELS as Record<string, FreshnessLabels>)[locale] ?? LABELS.ru;
}

export type FreshnessTone = "ok" | "stale" | "off";

/** Text, tone and tooltip of one strip item. */
export function describeJob(s: JobStatusDto, L: FreshnessLabels, now: Date = new Date()): { text: string; tone: FreshnessTone; title: string | undefined } {
  const name = L.jobs[s.job];
  // A run killed at the 5-minute limit leaves only its «started» row: shown as failed.
  // Fetch timeouts come as «This operation was aborted»: words instead.
  const raw = s.lastRunState === "aborted" ? L.aborted : s.lastError;
  const error = raw && /operation was aborted|aborterror|timed? ?out|timeout/i.test(raw) ? L.timeout : raw;
  const failed = s.lastRunOk === false && s.lastRunAt && error ? L.lastFailed(formatChisinauShort(s.lastRunAt), error) : undefined;
  if (s.lastOkSkipped && !failed) {
    return { text: `${name} · ${L.skipped[s.lastOkSkipped] ?? L.skippedOther}`, tone: "off", title: undefined };
  }
  if (!s.lastOkAt) return { text: `${name} · ${L.never}`, tone: "stale", title: failed ?? L.staleHint };
  const at = formatChisinauShort(s.lastOkAt);
  if (isStale(s.lastOkAt, now)) return { text: `${name} · ${L.staleSince(at)}`, tone: "stale", title: failed ?? L.staleHint };
  return { text: `${name} · ${at}`, tone: "ok", title: failed };
}
