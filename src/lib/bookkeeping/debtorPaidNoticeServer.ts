/**
 * «💰 Оплаты от должников» after a real bank import (server side): loads the new
 * incoming rows, the settlements balances and the last reminders, sends one message
 * — to the bookkeeping group (TELEGRAM_BOOK_CHAT_ID through the bookkeeping bot)
 * when that is set up, otherwise to the staff alerts chat — and writes one
 * `debtor_paid_notice` «Журнал» entry. Never throws: a failed notice must not fail
 * the import or the cron.
 */
import { prisma } from "@/lib/prisma";
import { sendTelegram } from "@/lib/notify/telegram";
import { loadOperationalIdnos } from "@/lib/reconciliation/operational";
import { computeSettlementsReport } from "@/lib/settlements/load";
import { SERVICE_CATEGORIES } from "@/lib/settlements/categories";
import { writeAudit } from "@/lib/settlements/audit";
import { bookChatId } from "@/lib/telegramBook/config";
import { bookNotifier } from "@/lib/telegramBook/notify";
import { loadLastReminders } from "./reminderLoad";
import {
  formatDebtorPaidNotice,
  OWN_IDNO,
  pickDebtorPayments,
  type NewCreditRow,
  type PartyBalance,
} from "./debtorPaidNotice";

export interface DebtorPaidNoticeResult {
  told: number;
  sentTo: "book" | "staff" | null;
  telegram: "sent" | "logged" | "failed" | null;
}

/** Sends the notice to the bookkeeping group when it is configured, else to the staff chat. */
async function sendNotice(items: Parameters<typeof formatDebtorPaidNotice>[0]): Promise<Omit<DebtorPaidNoticeResult, "told">> {
  const notifier = bookNotifier();
  const chatId = bookChatId();
  if (notifier && chatId) {
    const text = formatDebtorPaidNotice(items, { html: false })!;
    const ok = await notifier(chatId, text);
    return { sentTo: "book", telegram: ok ? "sent" : "failed" };
  }
  const res = await sendTelegram(formatDebtorPaidNotice(items, { html: true })!);
  return { sentTo: "staff", telegram: res.status };
}

/** `creditIds` = incoming rows inserted (or filled in) by this import run. */
export async function notifyDebtorPayments(creditIds: readonly string[], now: Date = new Date()): Promise<DebtorPaidNoticeResult> {
  const none: DebtorPaidNoticeResult = { told: 0, sentTo: null, telegram: null };
  if (creditIds.length === 0) return none;
  try {
    const [rows, operational] = await Promise.all([
      prisma.bankTransaction.findMany({
        where: { id: { in: [...creditIds] }, direction: "CREDIT" },
        select: { id: true, amount: true, bookingDate: true, counterpartyIdno: true, counterpartyName: true, matchStatus: true },
      }),
      loadOperationalIdnos(),
    ]);
    const credits: NewCreditRow[] = rows.map((r) => ({
      id: r.id,
      idno: r.counterpartyIdno,
      name: r.counterpartyName,
      amount: Number(r.amount),
      bookingDate: r.bookingDate,
      matchStatus: r.matchStatus,
    }));
    // Nothing from a possible debtor: skip the settlements load.
    const candidates = credits.filter(
      (c) => c.idno?.trim() && c.idno.trim() !== OWN_IDNO && !operational.has(c.idno.trim()) && c.matchStatus !== "IGNORED",
    );
    if (candidates.length === 0) return none;

    const idnos = [...new Set(candidates.map((c) => c.idno!.trim()))];
    const [report, reminders] = await Promise.all([computeSettlementsReport(), loadLastReminders(idnos)]);
    const balances = new Map<string, PartyBalance>();
    for (const r of report.rows) {
      if (!idnos.includes(r.idno)) continue;
      balances.set(r.idno, {
        name: r.name,
        balance: r.balance,
        service: r.state === "service" || (r.category != null && SERVICE_CATEGORIES.has(r.category)),
      });
    }
    const items = pickDebtorPayments({
      credits: candidates,
      balances,
      reminders: new Map([...reminders].map(([idno, last]) => [idno, last.at])),
      ignoredIdnos: operational,
      now,
    });
    if (items.length === 0) return none;

    const sent = await sendNotice(items);
    await writeAudit(null, {
      action: "debtor_paid_notice",
      counterpartyIdno: items.length === 1 ? items[0]!.idno : null,
      amount: items.reduce((n, p) => n + p.paid, 0),
      details: {
        items: items.map((p) => ({
          idno: p.idno,
          name: p.name,
          paid: p.paid,
          debtBefore: p.debtBefore,
          balanceAfter: p.balanceAfter,
          remindedDay: p.remindedDay,
        })),
        sentTo: sent.sentTo,
        telegram: sent.telegram,
      },
    });
    return { told: items.length, ...sent };
  } catch (error) {
    console.error("[debtor-paid] notice not sent:", error);
    return none;
  }
}
