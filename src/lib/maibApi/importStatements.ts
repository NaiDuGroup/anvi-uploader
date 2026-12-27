/**
 * «Выписка из банка (API maib)»: pulls statements from the MAIB Business API
 * into the same BankStatement / BankTransaction store as the CSV upload.
 *
 *  - dry run: reads from the bank, writes nothing; tells per account how many
 *    rows are already in the system (same dedupe key as the CSV import) and
 *    shows a sample of the new ones — the owner's check before the cron is on;
 *  - real run: saves each account's new rows through `saveParsedStatement`
 *    (format "maib_api"), leaves no empty statements, then auto-matches once.
 *
 * Every real run (ok or failed) is written to the «Журнал» as
 * `bank_api_import`; the latest entry is the «Последняя загрузка» line.
 *
 * History mode («Старый период», super admin): for months first loaded from
 * the MAIB «extras» TXT, rows are compared by day + direction + amount as
 * multisets (see `historyMatch.ts`), so only the operations really missing
 * (collapsed same-day fees, a lost payment…) are saved — not the whole period
 * again under different document numbers.
 *
 * «Повторы без названия» (`bankStatement/namelessTwins.ts`) are handled by
 * `saveParsedStatement` on real runs: an API row repeating a card-CSV row of
 * the same card account, day, direction and amount without any payer details
 * is not saved, and a named API row fills in a nameless card-CSV twin. The
 * API sends payer names, so in practice only the second case can occur. The
 * dry run counts by dedupe key only.
 */
import { prisma } from "@/lib/prisma";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { saveParsedStatement } from "@/lib/reconciliation/importStatement";
import { runAutoMatch, type AutoMatchResult } from "@/lib/reconciliation/autoMatch";
import { runSupplierAutoMatchFor, type SupplierAutoRunResult } from "@/lib/settlements/supplierMatchLoad";
import { writeAudit, type AuditActor } from "@/lib/settlements/audit";
import { notifyDebtorPayments } from "@/lib/bookkeeping/debtorPaidNoticeServer";
import { getMaibApiConfig, type MaibApiConfig } from "./config";
import {
  fetchMaibStatements,
  listMaibAccounts,
  pickStatementAccounts,
  type MaibAccount,
  type MaibAccountGroup,
  type MaibClientOptions,
} from "./client";
import { MaibApiError, maibErrorTextRu, toMaibApiError, type MaibApiErrorKind } from "./errors";
import { mergeAccountStatements, parseMaibApiStatement, type ParsedApiAccountStatement } from "./parseStatement";
import { pickHistoryNewKeys, type LooseRow } from "./historyMatch";

export const MAIB_API_FORMAT = "maib_api";
export const MAIB_IMPORT_AUDIT_ACTION = "bank_api_import";
/** Longest period one run may cover (3 bank requests per 5 accounts; stays well under 300 s). */
export const MAIB_MAX_IMPORT_DAYS = 93;
const SAMPLE_SIZE = 20;
const DAY_MS = 86_400_000;

// ── Dates (Chișinău calendar days, YYYY-MM-DD) ─────────────────────────────

export function chisinauTodayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Chisinau" }).format(now);
}

export function shiftIsoDay(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Cron / «Обновить из банка» window: the last 7 days through today. */
export function recentImportWindow(now: Date = new Date()): { from: string; to: string } {
  const to = chisinauTodayIso(now);
  return { from: shiftIsoDay(to, -7), to };
}

/** «17.12–24.12.2026» (or «28.12.2026–03.01.2027» across years). */
export function formatPeriodLabel(from: string, to: string): string {
  const [fy, fm, fd] = from.split("-");
  const [ty, tm, td] = to.split("-");
  const left = fy === ty ? `${fd}.${fm}` : `${fd}.${fm}.${fy}`;
  return `${left}–${td}.${tm}.${ty}`;
}

export function apiStatementFileName(
  account: { number: string; group: MaibAccountGroup },
  from: string,
  to: string,
  opts: { history?: boolean } = {},
): string {
  const acc = account.group === "Card" ? `карта ${account.number}` : account.number;
  return `maib API${opts.history ? " · история" : ""} · ${acc} · ${formatPeriodLabel(from, to)}`;
}

/** Validates a manual period; returns an error text (Russian) or null. */
export function validateImportPeriod(from: string, to: string, today: string = chisinauTodayIso()): string | null {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(from) || !iso.test(to) || !Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to))) {
    return "Укажите даты периода";
  }
  if (to < from) return "Дата «по» раньше даты «с»";
  if (from > today) return "Период ещё не наступил";
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
  if (days > MAIB_MAX_IMPORT_DAYS) return `Слишком длинный период: не больше ${MAIB_MAX_IMPORT_DAYS} дней за раз`;
  return null;
}

// ── Result shapes ───────────────────────────────────────────────────────────

export interface MaibSampleRow {
  date: string;
  direction: "CREDIT" | "DEBIT";
  amount: string;
  currency: string;
  documentNumber: string | null;
  counterpartyName: string | null;
  counterpartyIdno: string | null;
  purpose: string | null;
}

export interface MaibImportAccountResult {
  accountNumber: string;
  group: MaibAccountGroup;
  name: string | null;
  iban: string | null;
  pan: string | null;
  currency: string;
  /** Rows the bank returned for the period. */
  fetched: number;
  /** Of those, already in «Сверка» (same dedupe key, e.g. from a CSV upload). */
  alreadyInSystem: number;
  /** Rows that are not in the system yet. */
  newCount: number;
  /** Real run: rows actually saved. */
  inserted: number;
  /** Real run: rows without payer details not saved, a named row of the same operation is stored («повторы без названия»). */
  namelessTwins: number;
  /** Real run: named rows that filled in a stored nameless row instead of a new row. */
  enriched: number;
  statementId: string | null;
  /** Dry run: up to 20 of the new rows. */
  sample: MaibSampleRow[];
  warnings: string[];
}

export interface MaibImportResult {
  dryRun: boolean;
  /** «Старый период»: compared by day + direction + amount. */
  history: boolean;
  from: string;
  to: string;
  accounts: MaibImportAccountResult[];
  fetchedTotal: number;
  newTotal: number;
  insertedTotal: number;
  /** Real run: «повторы без названия» not saved (see `namelessTwins.ts`). */
  namelessTwinsTotal: number;
  /** Real run: stored nameless rows filled in with the bank's payer details. */
  enrichedTotal: number;
  /** All bank rows already stored with a booking date inside the period (any account / source). */
  systemRowsInPeriod: number;
  match: AutoMatchResult | null;
  /** «Подобрать» for the suppliers of the new outgoing rows (null: not run or failed — the import stands). */
  supplierMatch: SupplierAutoRunResult | null;
}

export interface MaibImportOptions {
  from: string;
  to: string;
  dryRun: boolean;
  /** Session user for a manual run; null = automatic (cron). */
  triggeredBy: AuditActor | null;
  /** Overrides for tests. */
  config?: MaibApiConfig | null;
  fetchImpl?: typeof fetch;
  /** Run auto-match after inserts (default true). */
  runMatch?: boolean;
  /**
   * «Старый период»: a row counts as stored when a stored row has the same
   * day + direction + amount (multiset), not only the same dedupe key — for
   * months loaded from the MAIB TXT, whose rows carry other document numbers.
   */
  history?: boolean;
  /** Overrides the «Оплаты от должников» notice for tests (default: the real one). */
  notifyDebtors?: (creditIds: readonly string[]) => Promise<unknown>;
}

// ── Last run («Последняя загрузка») ────────────────────────────────────────

export interface MaibLastRun {
  at: string;
  ok: boolean;
  auto: boolean;
  inserted: number;
  from: string | null;
  to: string | null;
  errorKind: MaibApiErrorKind | null;
  errorText: string | null;
}

export async function getLastMaibImportRun(): Promise<MaibLastRun | null> {
  const row = await prisma.reconciliationAuditLog.findFirst({
    where: { action: MAIB_IMPORT_AUDIT_ACTION },
    orderBy: [{ at: "desc" }, { id: "desc" }],
  });
  if (!row) return null;
  const d = (row.details && typeof row.details === "object" && !Array.isArray(row.details)
    ? row.details
    : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    at: row.at.toISOString(),
    ok: d.ok === true,
    auto: row.userId == null,
    inserted: typeof d.inserted === "number" ? d.inserted : 0,
    from: str(d.from),
    to: str(d.to),
    errorKind: (str(d.errorKind) as MaibApiErrorKind | null) ?? null,
    errorText: str(d.errorText),
  };
}

// ── Import ──────────────────────────────────────────────────────────────────

function accountKey(a: { group: string; number: string }): string {
  return `${a.group}|${a.number}`;
}

async function existingKeys(keys: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < keys.length; i += 1000) {
    const rows = await prisma.bankTransaction.findMany({
      where: { dedupeKey: { in: keys.slice(i, i + 1000) } },
      select: { dedupeKey: true },
    });
    for (const r of rows) found.add(r.dedupeKey);
  }
  return found;
}

/**
 * History mode: every stored bank row of the period (any statement — current
 * account and card, CSV, TXT or API: the TXT stamps each account's own IBAN,
 * the CSV/API the company IBAN, so the IBAN cannot tell them apart), plus any
 * row with one of the bank rows' exact keys.
 */
async function storedRowsForHistory(
  periodWhere: { bookingDate: { gte: Date; lt: Date } },
  bankKeys: string[],
): Promise<LooseRow[]> {
  const select = { dedupeKey: true, bookingDate: true, direction: true, amount: true, documentNumber: true } as const;
  const rows = await prisma.bankTransaction.findMany({ where: periodWhere, select });
  const byKey = new Map<string, LooseRow>(rows.map((r) => [r.dedupeKey, r]));
  for (let i = 0; i < bankKeys.length; i += 1000) {
    const extra = await prisma.bankTransaction.findMany({
      where: { dedupeKey: { in: bankKeys.slice(i, i + 1000) } },
      select,
    });
    for (const r of extra) byKey.set(r.dedupeKey, r);
  }
  return [...byKey.values()];
}

function toSample(tx: ParsedApiAccountStatement["statement"]["transactions"][number]): MaibSampleRow {
  return {
    date: tx.bookingDate.toISOString().slice(0, 10),
    direction: tx.direction,
    amount: tx.amount,
    currency: tx.currency,
    documentNumber: tx.documentNumber,
    counterpartyName: tx.counterpartyName,
    counterpartyIdno: tx.counterpartyIdno,
    purpose: tx.purpose,
  };
}

export async function importFromMaibApi(opts: MaibImportOptions): Promise<MaibImportResult> {
  try {
    const { result, creditIds } = await runImport(opts);
    if (!opts.dryRun) {
      await writeAudit(opts.triggeredBy, {
        action: MAIB_IMPORT_AUDIT_ACTION,
        details: {
          ok: true,
          ...(result.history ? { history: true } : {}),
          from: result.from,
          to: result.to,
          fetched: result.fetchedTotal,
          inserted: result.insertedTotal,
          ...(result.namelessTwinsTotal ? { namelessTwins: result.namelessTwinsTotal } : {}),
          ...(result.enrichedTotal ? { enriched: result.enrichedTotal } : {}),
          accounts: result.accounts.map((a) => ({
            account: a.accountNumber,
            group: a.group,
            fetched: a.fetched,
            inserted: a.inserted,
          })),
        },
      });
      // «💰 Оплаты от должников» (cron and the manual button; not for «Старый период»). Never throws.
      if (!result.history && creditIds.length > 0) await (opts.notifyDebtors ?? notifyDebtorPayments)(creditIds);
    }
    return result;
  } catch (error) {
    const err = toMaibApiError(error);
    if (!(error instanceof MaibApiError)) console.error("[maib-api] import failed:", error);
    if (!opts.dryRun) {
      await writeAudit(opts.triggeredBy, {
        action: MAIB_IMPORT_AUDIT_ACTION,
        details: {
          ok: false,
          ...(opts.history ? { history: true } : {}),
          from: opts.from,
          to: opts.to,
          inserted: 0,
          errorKind: err.kind,
          errorText: maibErrorTextRu(err),
        },
      });
    }
    throw err;
  }
}

async function runImport(opts: MaibImportOptions): Promise<{ result: MaibImportResult; creditIds: string[] }> {
  const config = opts.config === undefined ? getMaibApiConfig() : opts.config;
  if (!config) throw new MaibApiError("not_configured", "MAIB API keys are not set");
  const client: MaibClientOptions = { config, fetchImpl: opts.fetchImpl };
  const { from, to } = opts;

  const allAccounts = await listMaibAccounts(client);
  const accounts = pickStatementAccounts(allAccounts);
  const meta = new Map<string, MaibAccount>(accounts.map((a) => [accountKey(a), a]));

  const profile = await getOrCreateCompanyProfile();
  const chunks = await fetchMaibStatements(client, accounts, from, to);
  const parts: ParsedApiAccountStatement[] = [];
  const rawByAccount = new Map<string, string[]>();
  for (const chunk of chunks) {
    const parsed = parseMaibApiStatement(chunk.root, {
      ourIban: profile.iban || null,
      ownIdno: profile.fiscalCode || null,
      periodFrom: chunk.plan.from,
      periodTo: chunk.plan.to,
    });
    parts.push(...parsed);
    for (const a of chunk.plan.accounts) {
      const list = rawByAccount.get(accountKey(a)) ?? [];
      list.push(chunk.raw);
      rawByAccount.set(accountKey(a), list);
    }
  }
  const merged = new Map(mergeAccountStatements(parts).map((p) => [accountKey({ group: p.group, number: p.accountNumber }), p]));

  const allKeys = [...merged.values()].flatMap((p) => p.statement.transactions.map((t) => t.dedupeKey));
  const known = await existingKeys(allKeys);
  const periodWhere = {
    bookingDate: {
      gte: new Date(`${from}T00:00:00Z`),
      lt: new Date(`${shiftIsoDay(to, 1)}T00:00:00Z`),
    },
  };
  const systemRowsInPeriod = await prisma.bankTransaction.count({ where: periodWhere });
  const history = opts.history === true;
  // History mode: the bank rows that are really missing (multiset by day + direction + amount).
  const historyNew = history
    ? pickHistoryNewKeys(
        [...merged.values()].flatMap((p) => p.statement.transactions),
        await storedRowsForHistory(periodWhere, allKeys),
      )
    : null;
  const isFresh = (t: { dedupeKey: string }) => (historyNew ? historyNew.has(t.dedupeKey) : !known.has(t.dedupeKey));

  const results: MaibImportAccountResult[] = [];
  // One card account can come once per card (PAN) with the same rows: count
  // and save each account's rows once.
  const freshKeys = new Set<string>();
  const saved = new Set<string>();
  const debitIds: string[] = [];
  const creditIds: string[] = [];
  for (const account of accounts) {
    const key = accountKey(account);
    const parsed = merged.get(key) ?? null;
    const txs = parsed?.statement.transactions ?? [];
    const fresh = txs.filter(isFresh);
    for (const t of fresh) freshKeys.add(t.dedupeKey);
    const row: MaibImportAccountResult = {
      accountNumber: account.number,
      group: account.group,
      name: meta.get(key)?.name ?? null,
      iban: account.iban,
      pan: account.pan,
      currency: parsed?.statement.currency ?? account.currency ?? "MDL",
      fetched: txs.length,
      alreadyInSystem: txs.length - fresh.length,
      newCount: fresh.length,
      inserted: 0,
      namelessTwins: 0,
      enriched: 0,
      statementId: null,
      sample: opts.dryRun ? fresh.slice(0, SAMPLE_SIZE).map(toSample) : [],
      warnings: parsed?.statement.warnings.map((w) => w.message) ?? [],
    };

    if (!opts.dryRun && parsed && fresh.length > 0 && !saved.has(key)) {
      saved.add(key);
      const raw = (rawByAccount.get(key) ?? []).join("\n");
      const savedStatement = await saveParsedStatement({
        // History mode saves only the picked rows: the others are already in the
        // system under another dedupe key, and `skipDuplicates` would not see that.
        parsed: history ? { ...parsed.statement, transactions: fresh } : parsed.statement,
        fileName: apiStatementFileName(account, from, to, { history }),
        format: MAIB_API_FORMAT,
        uploadedById: opts.triggeredBy?.id ?? null,
        raw: raw
          ? {
              body: Buffer.from(raw, "utf8"),
              contentType: "application/xml",
              name: `maib-api-${history ? "history-" : ""}${account.number}-${from}-${to}.xml`,
            }
          : null,
        dropIfNothingInserted: true,
      });
      row.inserted = savedStatement.insertedCount;
      row.namelessTwins = savedStatement.namelessTwinCount;
      row.enriched = savedStatement.enrichedCount;
      row.statementId = savedStatement.statement?.id ?? null;
      debitIds.push(...(savedStatement.debitIds ?? []));
      creditIds.push(...(savedStatement.creditIds ?? []));
    }
    results.push(row);
  }

  const insertedTotal = results.reduce((n, r) => n + r.inserted, 0);
  const enrichedAny = results.some((r) => r.enriched > 0);
  let match: AutoMatchResult | null = null;
  if (!opts.dryRun && (insertedTotal > 0 || enrichedAny) && opts.runMatch !== false) {
    try {
      match = await runAutoMatch({ autoApply: true });
    } catch (error) {
      console.error("[maib-api] auto-match after import failed:", error);
    }
  }
  // Supplier payments: «Подобрать» for the suppliers of the new outgoing rows (never throws).
  const supplierMatch =
    !opts.dryRun && debitIds.length > 0 && opts.runMatch !== false
      ? await runSupplierAutoMatchFor({ paymentIds: debitIds }, "bank_import")
      : null;

  const result: MaibImportResult = {
    dryRun: opts.dryRun,
    history,
    from,
    to,
    accounts: results,
    fetchedTotal: results.reduce((n, r) => n + r.fetched, 0),
    newTotal: freshKeys.size,
    insertedTotal,
    namelessTwinsTotal: results.reduce((n, r) => n + r.namelessTwins, 0),
    enrichedTotal: results.reduce((n, r) => n + r.enriched, 0),
    systemRowsInPeriod,
    match,
    supplierMatch,
  };
  return { result, creditIds };
}
