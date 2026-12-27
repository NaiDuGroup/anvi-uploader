/**
 * «💵 Клиент заплатил» on an invoice the client seems to have paid by bank already (a transfer
 * not linked to any invoice yet — QA: DUCONT EBP000646732, transfer of 22.12 citing the invoice): the bot warns
 * when it lists / takes the invoice, and the admin card warns before «Верно». Only a warning:
 * nothing is blocked, the owner decides.
 *
 * Rule: a CREDIT row of the statement from the buyer's IDNO with no payment link at all (unmatched,
 * only suggested, or marked «settled by the act» = counted in the balance without an invoice), booked
 * within {@link BANK_HINT_DAYS} days of the invoice day, amount = invoice total ±1%. The closest
 * amount wins, then the closest day.
 */
import { prisma } from "@/lib/prisma";
import { dayKeyOf } from "@/lib/shop/report/period";

export const BANK_HINT_DAYS = 60;
export const BANK_HINT_TOLERANCE = 0.01;

const DAY_MS = 86_400_000;

export interface BankPaidHint {
  bankTransactionId: string;
  amount: number;
  /** Booking day, YYYY-MM-DD. */
  day: string;
}

export interface HintInvoice {
  id: string;
  buyerIdno: string | null;
  amount: number | null;
  /** YYYY-MM-DD. */
  issueDate: string | null;
}

export interface HintCredit {
  id: string;
  idno: string;
  amount: number;
  day: string;
}

const dayNum = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;

/** Pure: the unlinked transfer that looks like this invoice's payment, or null. */
export function pickBankPaidHint(inv: HintInvoice, credits: readonly HintCredit[]): BankPaidHint | null {
  if (!inv.buyerIdno || inv.amount == null || inv.amount <= 0 || !inv.issueDate) return null;
  const issue = dayNum(inv.issueDate);
  const tol = Math.max(inv.amount * BANK_HINT_TOLERANCE, 0.005);
  const fit = credits
    .filter((c) => c.idno === inv.buyerIdno && Math.abs(c.amount - inv.amount!) <= tol && Math.abs(dayNum(c.day) - issue) <= BANK_HINT_DAYS)
    .sort((a, b) => Math.abs(a.amount - inv.amount!) - Math.abs(b.amount - inv.amount!) || Math.abs(dayNum(a.day) - issue) - Math.abs(dayNum(b.day) - issue));
  const best = fit[0];
  return best ? { bankTransactionId: best.id, amount: best.amount, day: best.day } : null;
}

/** Hints for several invoices (one query). Never throws: a failure → no hints. */
export async function loadBankPaidHints(invoices: readonly HintInvoice[]): Promise<Map<string, BankPaidHint>> {
  const out = new Map<string, BankPaidHint>();
  const usable = invoices.filter((i) => i.buyerIdno && i.amount != null && i.amount > 0 && i.issueDate);
  if (usable.length === 0) return out;
  try {
    const days = usable.map((i) => dayNum(i.issueDate!));
    const from = new Date((Math.min(...days) - BANK_HINT_DAYS) * DAY_MS);
    const to = new Date((Math.max(...days) + BANK_HINT_DAYS + 1) * DAY_MS);
    const rows = await prisma.bankTransaction.findMany({
      where: {
        direction: "CREDIT",
        counterpartyIdno: { in: [...new Set(usable.map((i) => i.buyerIdno!))] },
        bookingDate: { gte: from, lt: to },
        allocations: { none: {} },
        // Counted in the balance but linked to no invoice: unmatched, only suggested, or left over by
        // the act balance (ACT_SETTLED — QA DUCONT). Set aside (IGNORED) / HISTORICAL ones are not money for this.
        matchStatus: { in: ["UNMATCHED", "SUGGESTED", "ACT_SETTLED"] },
      },
      select: { id: true, counterpartyIdno: true, amount: true, bookingDate: true },
      take: 500,
    });
    const credits: HintCredit[] = rows.map((r) => ({ id: r.id, idno: r.counterpartyIdno!, amount: Number(r.amount), day: dayKeyOf(r.bookingDate) }));
    for (const inv of usable) {
      const hint = pickBankPaidHint(inv, credits);
      if (hint) out.set(inv.id, hint);
    }
  } catch (error) {
    console.error("[telegram-book] bank paid hints not loaded:", error);
  }
  return out;
}
