/**
 * Server loaders for the debt book («Клиенты» / «Поставщики») and «Сегодня».
 * One bulk settlements load per request (a handful of queries, no per-party lookups).
 */
import { prisma } from "@/lib/prisma";
import { countQuestions } from "@/lib/accountantQuestions/server";
import { countOpenPurchaseInvoices } from "@/lib/purchasing/purchaseQueries";
import { loadOperationalIdnos } from "@/lib/reconciliation/operational";
import { queueWhere } from "@/lib/reconciliation/queueWhere";
import { loadSettlementsWithChecksFull } from "@/lib/settlements/checksLoad";
import { computeSettlementsReportFull, type SettlementsInternals } from "@/lib/settlements/load";
import type { CutoverDto } from "@/lib/settlements/cutover";
import type { SettlementRow, SettlementsResponse } from "@/lib/settlements/types";
import {
  buildToday,
  MONEY_DECISION_PREFIX,
  moneyDecisionsFrom,
  moneyWithoutInvoice,
  sideOf,
  summarizeClients,
  summarizeSuppliers,
  type ClientSummary,
  type DebtSide,
  type MoneyItem,
  type SupplierSummary,
  type TodayResponse,
} from "./debtBook";
import { countPurchaseReview } from "@/lib/purchasing/supplierRulesApply";
import { todaySupplierBlocks } from "./payablesLoad";
import { loadLastReminders, loadPausedIdnos, loadReminderSettings } from "./reminderLoad";
import type { LastReminder } from "./reminders";

export interface DebtBookRow extends SettlementRow {
  side: DebtSide;
}

export interface DebtBookResponse {
  rows: DebtBookRow[];
  clients: ClientSummary;
  suppliers: SupplierSummary;
  /** All payments without an invoice, decided ones included (marked). */
  money: MoneyItem[];
  paymentTermDays: number;
  cutover: CutoverDto | null;
  generatedAt: string;
  /** Newest reminder per IDNO (client side only). */
  reminders: Record<string, LastReminder>;
  /** IDNOs whose reminders are on pause. */
  paused: string[];
  reminderIntervalDays: number;
}

async function loadReminderState() {
  const [last, paused, settings] = await Promise.all([loadLastReminders(), loadPausedIdnos(), loadReminderSettings()]);
  return { last, paused, intervalDays: settings.intervalDays };
}

async function loadMoney(report: SettlementsResponse, internals: SettlementsInternals): Promise<MoneyItem[]> {
  const decisions = await prisma.settlementCheckDismissal.findMany({
    where: { signalKey: { startsWith: MONEY_DECISION_PREFIX } },
    select: { signalKey: true, note: true, dismissedByName: true, createdAt: true },
  });
  return moneyWithoutInvoice({
    rows: report.rows,
    credits: internals.credits,
    cutover: internals.cutover,
    decisions: moneyDecisionsFrom(decisions),
  });
}

export async function loadDebtBook(): Promise<DebtBookResponse> {
  const [{ report, internals }, reminders] = await Promise.all([computeSettlementsReportFull(), loadReminderState()]);
  const money = await loadMoney(report, internals);
  const rows: DebtBookRow[] = [];
  for (const r of report.rows) {
    const side = sideOf(r);
    // The flags are «Проверить» material; the list does not need them.
    if (side) rows.push({ ...r, flags: [], side });
  }
  return {
    rows,
    clients: summarizeClients(report.rows),
    suppliers: summarizeSuppliers(report.rows),
    money,
    paymentTermDays: internals.paymentTermDays,
    cutover: report.cutover ?? null,
    generatedAt: report.generatedAt,
    reminders: Object.fromEntries([...reminders.last].filter(([idno]) => rows.some((r) => r.idno === idno && r.side === "clients"))),
    paused: [...reminders.paused],
    reminderIntervalDays: reminders.intervalDays,
  };
}

async function loadQueueCounts(): Promise<{ suggested: number; unmatched: number }> {
  const where = queueWhere([...(await loadOperationalIdnos())]);
  const groups = await prisma.bankTransaction.groupBy({ by: ["matchStatus"], where, _count: { _all: true } });
  const of = (s: string) => groups.find((g) => g.matchStatus === s)?._count._all ?? 0;
  return { suggested: of("SUGGESTED"), unmatched: of("UNMATCHED") };
}

export async function loadToday(now: Date = new Date()): Promise<TodayResponse> {
  const [{ report, internals }, queue, purchasesToReview, questions, reminders] = await Promise.all([
    loadSettlementsWithChecksFull(),
    loadQueueCounts(),
    countPurchaseReview().catch((error) => {
      console.error("today: purchase review not counted:", error);
      return null;
    }),
    countQuestions(),
    loadReminderState(),
  ]);
  const [money, suppliers] = await Promise.all([
    loadMoney(report, internals),
    todaySupplierBlocks({ rows: report.rows, internals, now }).catch((error) => {
      console.error("today: supplier blocks not built:", error);
      return null;
    }),
  ]);
  return buildToday({
    suppliersDue: suppliers?.due ?? null,
    supplierTermDays: suppliers?.termDays,
    supplierPayments: suppliers ? suppliers.pendingCount : null,
    supplierOrdersWaiting: suppliers ? suppliers.waitingOrders : null,
    now,
    paymentTermDays: internals.paymentTermDays,
    rows: report.rows,
    summary: report.summary,
    signals: report.checks ? report.checks.signals : null,
    money,
    queue,
    purchasesToReview: purchasesToReview ?? (await countOpenPurchaseInvoices()),
    questions: { open: questions.open ?? 0, answered: questions.answered ?? 0 },
    reminders,
  });
}
