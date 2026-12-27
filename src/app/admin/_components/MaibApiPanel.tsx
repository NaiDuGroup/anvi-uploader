"use client";

/**
 * «Сверка» → «Выписка из банка (API maib)»: status of the automatic MAIB
 * statement pull, «Обновить из банка» (last 7 days) and «Проверить без
 * загрузки» (read from the bank, compare with what is stored, save nothing).
 * Running is super admin only; the accountant sees the status line.
 */
import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Download, Landmark, Loader2, RefreshCw, SearchCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetcher } from "@/lib/swr/fetcher";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { formatMoney } from "@/lib/reconciliation/labels";
import { countEn, countRo, countRu } from "@/lib/settlements/plural";
import { cn } from "@/lib/utils";
import type { MaibApiErrorKind } from "@/lib/maibApi/errors";
import type { MaibImportAccountResult, MaibImportResult, MaibLastRun } from "@/lib/maibApi/importStatements";
import { DateRangeFilter } from "./DateRangeFilter";

type Loc = ReturnType<typeof useLanguageStore.getState>["locale"];

interface StatusResponse {
  configured: boolean;
  autoImport: boolean;
  canRun: boolean;
  lastRun: MaibLastRun | null;
}

type ErrorKind = MaibApiErrorKind | "invalid_period";

const LABELS = {
  ru: {
    title: "Выписка из банка (API maib)",
    notConfigured: "Не подключено: нужны ключи API maib в настройках сервера",
    lastRun: "Последняя загрузка",
    never: "ещё не загружалось",
    auto: "автоматически",
    ops: (n: number) => countRu(n, "операция", "операции", "операций"),
    nothingNew: "новых операций нет",
    failed: "ошибка",
    autoOn: "Выписка загружается сама: каждый день в 07:00, по будням ещё в 13:00 и 18:00",
    autoOff: "Автозагрузка выключена — сначала проверьте без загрузки",
    refresh: "Обновить из банка",
    refreshing: "Загружаю…",
    check: "Проверить без загрузки",
    refreshOk: (n: number) => (n > 0 ? `Из банка добавлено: ${countRu(n, "операция", "операции", "операций")}` : "Новых операций в банке нет"),
    errors: {
      not_configured: "Не подключено: нужны ключи API maib в настройках сервера",
      invalid_keys: "Банк не принял ключи API — проверьте Client ID и Secret",
      forbidden: "Банк отказал в доступе (возможно, ограничение по IP)",
      unavailable: "Банк не ответил, попробуйте позже",
      bank_error: "Банк вернул ошибку",
      bad_response: "Банк прислал ответ, который не удалось прочитать",
      invalid_period: "Проверьте даты периода",
    } satisfies Record<ErrorKind, string>,
    fail: "Не удалось загрузить выписку",
    dryTitle: "Проверка выписки без загрузки",
    dryHint:
      "Читаем выписку из банка и сравниваем с тем, что уже есть в «Сверке». Ничего не сохраняется. За дни, которые уже загружены из CSV, «новых» должно быть 0.",
    period: "Период",
    run: "Проверить",
    running: "Спрашиваю банк…",
    close: "Закрыть",
    account: "Счёт",
    card: "Карта",
    fetched: "Пришло из банка",
    already: "Уже в системе",
    fresh: "Новых",
    inSystem: (n: number) => `В «Сверке» за этот период уже лежит операций: ${n}`,
    sampleTitle: (shown: number, total: number) =>
      shown < total ? `Новые операции (первые ${shown} из ${total})` : "Новые операции",
    colDate: "Дата",
    colAmount: "Сумма",
    colDoc: "№ док.",
    colParty: "Контрагент",
    colPurpose: "Назначение",
    noAccounts: "Банк не вернул ни одного счёта",
    noRows: "За этот период операций нет",
    pickDates: "Выберите период",
    loadNew: (n: number) => `Загрузить новые: ${countRu(n, "операция", "операции", "операций")}`,
    loading: "Загружаю…",
    loadedOk: (n: number) => (n > 0 ? `Загружено: ${countRu(n, "операция", "операции", "операций")}` : "Новых операций нет"),
    nothingToLoad: "Всё уже в системе — загружать нечего",
    historyLabel: "Старый период: сверять по дате и сумме (для выписок, загруженных из TXT)",
    historyHint:
      "Операция считается загруженной, если в «Сверке» уже есть операция того же дня, направления и суммы — даже с другим номером документа. Добавятся только недостающие, например комиссии банка, которые TXT слил в одну строку.",
  },
  ro: {
    title: "Extras din bancă (API maib)",
    notConfigured: "Neconectat: sunt necesare cheile API maib în setările serverului",
    lastRun: "Ultima încărcare",
    never: "încă nu s-a încărcat",
    auto: "automat",
    ops: (n: number) => countRo(n, "operație", "operații"),
    nothingNew: "nicio operație nouă",
    failed: "eroare",
    autoOn: "Extrasul se încarcă singur: zilnic la 07:00, iar în zilele lucrătoare și la 13:00 și 18:00",
    autoOff: "Încărcarea automată este oprită — verificați întâi fără încărcare",
    refresh: "Actualizează din bancă",
    refreshing: "Se încarcă…",
    check: "Verifică fără încărcare",
    refreshOk: (n: number) => (n > 0 ? `Adăugate din bancă: ${countRo(n, "operație", "operații")}` : "Nicio operație nouă în bancă"),
    errors: {
      not_configured: "Neconectat: sunt necesare cheile API maib în setările serverului",
      invalid_keys: "Banca nu a acceptat cheile API — verificați Client ID și Secret",
      forbidden: "Banca a refuzat accesul (posibil restricție după IP)",
      unavailable: "Banca nu a răspuns, încercați mai târziu",
      bank_error: "Banca a returnat o eroare",
      bad_response: "Banca a trimis un răspuns care nu a putut fi citit",
      invalid_period: "Verificați datele perioadei",
    } satisfies Record<ErrorKind, string>,
    fail: "Extrasul nu a putut fi încărcat",
    dryTitle: "Verificarea extrasului fără încărcare",
    dryHint:
      "Citim extrasul din bancă și îl comparăm cu ce există deja în «Reconciliere». Nu se salvează nimic. Pentru zilele deja încărcate din CSV, «noi» trebuie să fie 0.",
    period: "Perioada",
    run: "Verifică",
    running: "Întreb banca…",
    close: "Închide",
    account: "Cont",
    card: "Card",
    fetched: "Primite din bancă",
    already: "Deja în sistem",
    fresh: "Noi",
    inSystem: (n: number) => `În «Reconciliere» pentru această perioadă sunt deja operații: ${n}`,
    sampleTitle: (shown: number, total: number) =>
      shown < total ? `Operații noi (primele ${shown} din ${total})` : "Operații noi",
    colDate: "Data",
    colAmount: "Suma",
    colDoc: "Nr. doc.",
    colParty: "Contragent",
    colPurpose: "Destinația",
    noAccounts: "Banca nu a returnat niciun cont",
    noRows: "Nicio operație în această perioadă",
    pickDates: "Alegeți perioada",
    loadNew: (n: number) => `Încarcă cele noi: ${n}`,
    loading: "Se încarcă…",
    loadedOk: (n: number) => (n > 0 ? `Încărcate: ${n}` : "Nu sunt operațiuni noi"),
    nothingToLoad: "Totul este deja în sistem — nimic de încărcat",
    historyLabel: "Perioadă veche: compară după dată și sumă (pentru extrase încărcate din TXT)",
    historyHint:
      "O operație se consideră încărcată dacă în «Reconciliere» există deja o operație din aceeași zi, cu aceeași direcție și sumă — chiar cu alt număr de document. Se adaugă doar cele lipsă, de exemplu comisioanele băncii unite de TXT într-un singur rând.",
  },
  en: {
    title: "Bank statement (maib API)",
    notConfigured: "Not connected: maib API keys are needed in the server settings",
    lastRun: "Last load",
    never: "never loaded yet",
    auto: "automatic",
    ops: (n: number) => countEn(n, "transaction", "transactions"),
    nothingNew: "no new transactions",
    failed: "error",
    autoOn: "The statement loads by itself: every day at 07:00, on weekdays also at 13:00 and 18:00",
    autoOff: "Auto-load is off — check without loading first",
    refresh: "Update from bank",
    refreshing: "Loading…",
    check: "Check without loading",
    refreshOk: (n: number) => (n > 0 ? `Added from the bank: ${countEn(n, "transaction", "transactions")}` : "No new transactions at the bank"),
    errors: {
      not_configured: "Not connected: maib API keys are needed in the server settings",
      invalid_keys: "The bank rejected the API keys — check the Client ID and Secret",
      forbidden: "The bank denied access (possibly an IP restriction)",
      unavailable: "The bank did not answer, try again later",
      bank_error: "The bank returned an error",
      bad_response: "The bank sent an answer that could not be read",
      invalid_period: "Check the period dates",
    } satisfies Record<ErrorKind, string>,
    fail: "Could not load the statement",
    dryTitle: "Check the statement without loading",
    dryHint:
      "We read the statement from the bank and compare it with what is already in «Reconciliation». Nothing is saved. For days already loaded from CSV, «new» should be 0.",
    period: "Period",
    run: "Check",
    running: "Asking the bank…",
    close: "Close",
    account: "Account",
    card: "Card",
    fetched: "From the bank",
    already: "Already in the system",
    fresh: "New",
    inSystem: (n: number) => `Transactions already in «Reconciliation» for this period: ${n}`,
    sampleTitle: (shown: number, total: number) =>
      shown < total ? `New transactions (first ${shown} of ${total})` : "New transactions",
    colDate: "Date",
    colAmount: "Amount",
    colDoc: "Doc no.",
    colParty: "Counterparty",
    colPurpose: "Purpose",
    noAccounts: "The bank returned no accounts",
    noRows: "No transactions in this period",
    pickDates: "Pick a period",
    loadNew: (n: number) => `Load new: ${n}`,
    loading: "Loading…",
    loadedOk: (n: number) => (n > 0 ? `Loaded: ${n}` : "No new operations"),
    nothingToLoad: "Everything is already in the system — nothing to load",
    historyLabel: "Old period: match by date and amount (for statements loaded from TXT)",
    historyHint:
      "A transaction counts as loaded when «Reconciliation» already has one of the same day, direction and amount — even with another document number. Only the missing ones are added, e.g. bank fees the TXT merged into one row.",
  },
};

type Labels = (typeof LABELS)["ru"];

function labelsFor(locale: Loc): Labels {
  return (LABELS as Record<string, Labels>)[locale] ?? LABELS.ru;
}

/** «24.12 07:00» in Chișinău time. */
function formatRunTime(iso: string): string {
  const d = new Date(iso);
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
  return `${get("day")}.${get("month")} ${get("hour")}:${get("minute")}`;
}

function isoDayToShort(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

function todayLocalIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Chisinau" }).format(new Date());
}

function errorText(L: Labels, locale: Loc, data: { error?: string; errorKind?: string; bankMessage?: string | null } | null): string {
  const kind = data?.errorKind as ErrorKind | undefined;
  // Russian texts come ready from the server (with the bank's own message, if any).
  if (locale === "ru" && data?.error) return data.error;
  if (kind && kind in L.errors) {
    const base = L.errors[kind];
    return kind === "bank_error" && data?.bankMessage ? `${base}: ${data.bankMessage}` : base;
  }
  return data?.error ?? L.fail;
}

export function MaibApiPanel({ onImported }: { onImported?: () => void }) {
  const locale = useLanguageStore((s) => s.locale);
  const L = labelsFor(locale);
  const { data, mutate } = useSWR<StatusResponse>("/api/admin/bank-statements/maib-api", fetcher, {
    revalidateOnFocus: false,
  });
  const [importing, setImporting] = useState(false);
  const [dryOpen, setDryOpen] = useState(false);

  if (!data) return null;

  async function runImport() {
    setImporting(true);
    try {
      const res = await fetch("/api/admin/bank-statements/maib-api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "import" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(errorText(L, locale, json));
        void mutate();
        return;
      }
      const result = json.result as MaibImportResult;
      toast.success(L.refreshOk(result.insertedTotal));
      void mutate();
      if (result.insertedTotal > 0) onImported?.();
    } catch {
      toast.error(L.errors.unavailable);
    } finally {
      setImporting(false);
    }
  }

  const last = data.lastRun;
  let lastLine: string;
  if (!last) lastLine = L.never;
  else if (last.ok) {
    lastLine = `${formatRunTime(last.at)} · ${last.inserted > 0 ? `+${L.ops(last.inserted)}` : L.nothingNew}${last.auto ? ` · ${L.auto}` : ""}`;
  } else {
    const kindText = last.errorKind && last.errorKind in L.errors ? L.errors[last.errorKind] : null;
    const text = locale === "ru" ? last.errorText ?? kindText : kindText ?? last.errorText;
    lastLine = `${formatRunTime(last.at)} · ${L.failed}: ${text ?? L.fail}`;
  }

  return (
    <section className="mb-4 rounded-xl border border-gray-200 bg-white px-3 py-3 shadow-sm sm:px-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <Landmark className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-medium text-gray-900">{L.title}</div>
            {!data.configured ? (
              <p className="text-xs text-gray-500">{L.notConfigured}</p>
            ) : (
              <>
                <p className={cn("text-xs", last && !last.ok ? "text-red-700" : "text-gray-600")}>
                  {L.lastRun}: {lastLine}
                </p>
                <p className="text-xs text-gray-400">{data.autoImport ? L.autoOn : L.autoOff}</p>
              </>
            )}
          </div>
        </div>
        {data.configured && data.canRun ? (
          <div className="grid w-full grid-cols-2 gap-2 md:flex md:w-auto">
            <Button
              size="sm"
              variant="outline"
              className="h-auto min-h-10 whitespace-normal md:h-9 md:min-h-0 md:whitespace-nowrap"
              onClick={() => void runImport()}
              disabled={importing}
            >
              {importing ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              {importing ? L.refreshing : L.refresh}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-auto min-h-10 whitespace-normal md:h-9 md:min-h-0 md:whitespace-nowrap"
              onClick={() => setDryOpen(true)}
              disabled={importing}
            >
              <SearchCheck className="mr-2 h-4 w-4" />
              {L.check}
            </Button>
          </div>
        ) : null}
      </div>
      {dryOpen ? (
        <DryRunModal
          L={L}
          locale={locale}
          onClose={() => setDryOpen(false)}
          onImported={(inserted) => {
            void mutate();
            if (inserted > 0) onImported?.();
          }}
        />
      ) : null}
    </section>
  );
}

function DryRunModal({
  L,
  locale,
  onClose,
  onImported,
}: {
  L: Labels;
  locale: Loc;
  onClose: () => void;
  onImported: (inserted: number) => void;
}) {
  useBodyScrollLock(true);
  const { t } = useLanguageStore();
  const today = todayLocalIso();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<MaibImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** «Старый период»: compare by day + direction + amount (both the check and the load). */
  const [history, setHistory] = useState(false);
  /** The period (and mode) the shown result belongs to (dates may be changed after a check). */
  const [checked, setChecked] = useState<{ from: string; to: string; history: boolean } | null>(null);

  async function loadChecked() {
    if (!checked) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/bank-statements/maib-api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "import", from: checked.from, to: checked.to, history: checked.history }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const text = errorText(L, locale, json);
        setError(text);
        toast.error(text);
        return;
      }
      const inserted = (json.result as MaibImportResult).insertedTotal;
      toast.success(L.loadedOk(inserted));
      onImported(inserted);
      await run(checked);
    } catch {
      setError(L.errors.unavailable);
      toast.error(L.errors.unavailable);
    } finally {
      setLoading(false);
    }
  }

  async function run(period: { from: string; to: string; history: boolean } = { from, to, history }) {
    const { from, to, history } = period;
    if (!from || !to) {
      setError(L.pickDates);
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    setChecked(null);
    try {
      const res = await fetch("/api/admin/bank-statements/maib-api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "dry_run", from, to, history }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const text = errorText(L, locale, json);
        setError(text);
        toast.error(text);
        return;
      }
      setResult(json.result as MaibImportResult);
      setChecked({ from, to, history });
    } catch {
      setError(L.errors.unavailable);
      toast.error(L.errors.unavailable);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 touch-none bg-black/50" />
      <div
        role="dialog"
        aria-modal
        aria-labelledby="maib-dry-run-title"
        className="relative max-h-[90vh] w-full max-w-4xl overflow-y-auto overscroll-contain rounded-2xl bg-white p-5 text-gray-900 shadow-xl sm:p-6"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="maib-dry-run-title" className="text-lg font-bold">
            {L.dryTitle}
          </h2>
          <button
            type="button"
            aria-label={L.close}
            className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            onClick={onClose}
            disabled={busy || loading}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mb-4 text-sm text-gray-600">{L.dryHint}</p>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-gray-600">{L.period}:</span>
          <DateRangeFilter
            dateFrom={from}
            dateTo={to}
            onChange={(f, tt) => {
              setFrom(f);
              setTo(tt);
            }}
            locale={locale}
            t={t}
            floating
          />
          <Button size="sm" onClick={() => void run()} disabled={busy || loading} className="min-h-10 md:min-h-0">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <SearchCheck className="mr-2 h-4 w-4" />}
            {busy ? L.running : L.run}
          </Button>
        </div>

        <div className="mb-4">
          <label className="flex cursor-pointer items-start gap-2 text-sm text-gray-800">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 accent-amber-600"
              checked={history}
              disabled={busy || loading}
              onChange={(ev) => {
                setHistory(ev.target.checked);
                // A shown result belongs to the other mode: check again.
                setResult(null);
                setChecked(null);
              }}
            />
            <span>{L.historyLabel}</span>
          </label>
          <p className="ml-6 mt-1 text-xs text-gray-500">{L.historyHint}</p>
        </div>

        {error ? (
          <p role="alert" className="mb-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-100">
            {error}
          </p>
        ) : null}

        {result ? (
          <div className="space-y-4">
            <p className="text-xs text-gray-500">
              {isoDayToShort(result.from)}–{isoDayToShort(result.to)} · {L.inSystem(result.systemRowsInPeriod)}
            </p>
            {result.accounts.length === 0 ? (
              <p className="text-sm text-gray-500">{L.noAccounts}</p>
            ) : (
              result.accounts.map((a) => (
                <AccountResult key={`${a.group}-${a.accountNumber}-${a.pan ?? ""}`} a={a} L={L} locale={locale} />
              ))
            )}
            {result.accounts.length > 0 ? (
              result.newTotal > 0 ? (
                <div className="flex justify-end">
                  <Button onClick={() => void loadChecked()} disabled={busy || loading} className="min-h-10 md:min-h-0">
                    {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                    {loading ? L.loading : L.loadNew(result.newTotal)}
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-emerald-700">{L.nothingToLoad}</p>
              )
            ) : null}
          </div>
        ) : null}

        <div className="mt-5 flex justify-end border-t border-gray-100 pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy || loading}>
            {L.close}
          </Button>
        </div>
      </div>
    </div>
  );
}

function AccountResult({ a, L, locale }: { a: MaibImportAccountResult; L: Labels; locale: Loc }) {
  const title =
    a.group === "Card"
      ? `${L.card}${a.pan ? ` ••${a.pan}` : ""} · ${a.accountNumber}`
      : `${L.account} ${a.accountNumber}${a.iban ? ` · ${a.iban}` : ""}`;
  return (
    <div className="rounded-xl border border-gray-200 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0 break-all text-sm font-medium">
          {title} <span className="text-gray-400">({a.currency})</span>
        </div>
        <div className="flex flex-wrap gap-3 text-xs tabular-nums text-gray-600">
          <span>
            {L.fetched}: <b>{a.fetched}</b>
          </span>
          <span>
            {L.already}: <b>{a.alreadyInSystem}</b>
          </span>
          <span className={a.newCount > 0 ? "text-amber-700" : undefined}>
            {L.fresh}: <b>{a.newCount}</b>
          </span>
        </div>
      </div>
      {a.fetched === 0 ? <p className="mt-2 text-xs text-gray-500">{L.noRows}</p> : null}
      {a.sample.length > 0 ? (
        <div className="mt-3">
          <div className="mb-1 text-xs font-medium text-gray-600">{L.sampleTitle(a.sample.length, a.newCount)}</div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-gray-100 text-left text-gray-500">
                <tr>
                  <th className="px-2 py-1.5">{L.colDate}</th>
                  <th className="px-2 py-1.5 text-right">{L.colAmount}</th>
                  <th className="px-2 py-1.5">{L.colDoc}</th>
                  <th className="px-2 py-1.5">{L.colParty}</th>
                  <th className="px-2 py-1.5">{L.colPurpose}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {a.sample.map((r, i) => (
                  <tr key={i} className="align-top">
                    <td className="whitespace-nowrap px-2 py-1.5">{isoDayToShort(r.date)}</td>
                    <td
                      className={cn(
                        "whitespace-nowrap px-2 py-1.5 text-right tabular-nums",
                        r.direction === "CREDIT" ? "text-emerald-700" : "text-gray-900",
                      )}
                    >
                      {r.direction === "CREDIT" ? "+" : "−"}
                      {formatMoney(r.amount, r.currency, locale)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5">{r.documentNumber ?? "—"}</td>
                    <td className="px-2 py-1.5">
                      <div>{r.counterpartyName ?? "—"}</div>
                      {r.counterpartyIdno ? <div className="text-gray-400">{r.counterpartyIdno}</div> : null}
                    </td>
                    <td className="min-w-[16rem] px-2 py-1.5 text-gray-600">{r.purpose ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
