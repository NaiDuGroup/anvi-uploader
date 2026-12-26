/**
 * DB side of «Оплачено наличными»: mark / unmark supplier invoices and the
 * accountant list. Every mark and unmark goes to «Журнал».
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dayKeyOf } from "@/lib/shop/report/period";
import { writeAudit, type AuditActor, type AuditEntry } from "./audit";
import {
  asCashSource,
  cashMarkBlock,
  groupCashPaid,
  type CashMarkBlock,
  type CashPaidListResponse,
  type CashSource,
} from "./cashPaid";
import { isBeforeStart } from "./cutover";
import { loadCutover } from "./cutoverLoad";
import { PURCHASE_BALANCE_STATUSES } from "./load";
import { ACTIVE_ORDER_STATUSES } from "@/lib/bookkeeping/supplierPayments";
import { purchaseDocument } from "@/lib/purchasing/purchaseDocument";

const num = (d: Prisma.Decimal | null | undefined): number | null => (d == null ? null : Number(d));

export interface CashMarkInput {
  /** Explicit invoice ids… */
  ids?: string[];
  /** …or every markable invoice of this supplier issued on / before `until` (YYYY-MM-DD, Chișinău day). */
  idno?: string;
  until?: string;
  source: CashSource;
  /** Payment day for every invoice; null = each invoice's own issue date. */
  paidAt?: Date | null;
  note?: string | null;
}

export interface CashMarkResult {
  done: number;
  skipped: number;
  /** Invoice id → why it was not marked. */
  skippedReasons: Record<string, CashMarkBlock>;
  /** Sum of the marked invoices (MDL). */
  sum: number;
}

const CANDIDATE_SELECT = {
  id: true,
  seria: true,
  number: true,
  supplierIdno: true,
  totalAmount: true,
  issueDate: true,
  eFacturaStatus: true,
  receiptSettledAt: true,
  cashPaidAt: true,
  paymentAllocations: {
    where: { status: "confirmed", staleReason: null },
    select: { amount: true },
  },
} satisfies Prisma.PurchaseInvoiceSelect;

type Candidate = Prisma.PurchaseInvoiceGetPayload<{ select: typeof CANDIDATE_SELECT }>;

function blockOf(inv: Candidate | undefined, inOrder: ReadonlySet<string> = new Set()): CashMarkBlock | null {
  if (!inv) return "not_found";
  return cashMarkBlock({
    inPaymentOrder: inOrder.has(inv.id),
    live: PURCHASE_BALANCE_STATUSES.includes(inv.eFacturaStatus) && Boolean(inv.supplierIdno),
    total: num(inv.totalAmount),
    receiptSettledAt: inv.receiptSettledAt,
    cashPaidAt: inv.cashPaidAt,
    confirmedAllocated: inv.paymentAllocations.reduce((s, a) => s + Number(a.amount), 0),
  });
}

/**
 * Marks invoices as paid in cash (whole invoice). Refused: not live, credit
 * notes, B/f receipts, already marked, or with confirmed bank / card links —
 * those would count twice. Open suggestions on marked invoices are dropped.
 */
export async function markCashPaid(input: CashMarkInput, actor: AuditActor | null): Promise<CashMarkResult> {
  const skippedReasons: Record<string, CashMarkBlock> = {};
  const log: AuditEntry[] = [];
  let sumCents = 0;

  const byRange = !input.ids?.length && input.idno && input.until;
  const candidates = await prisma.purchaseInvoice.findMany({
    where: byRange
      ? { supplierIdno: input.idno, cashPaidAt: null }
      : { id: { in: input.ids ?? [] } },
    select: CANDIDATE_SELECT,
  });

  // Invoices a maib payment order is paying (not cancelled / refused): never «оплачено наличными».
  const inOrder = new Set(
    candidates.length === 0
      ? []
      : (
          await prisma.supplierPaymentOrderInvoice.findMany({
            where: { purchaseInvoiceId: { in: candidates.map((c) => c.id) }, order: { status: { in: [...ACTIVE_ORDER_STATUSES] } } },
            select: { purchaseInvoiceId: true },
          })
        ).map((r) => r.purchaseInvoiceId),
  );

  let targets: Candidate[];
  if (byRange) {
    // A range only takes what can be marked; the rest is not reported as skipped.
    targets = candidates.filter(
      (c) => c.issueDate && dayKeyOf(c.issueDate) <= input.until! && blockOf(c, inOrder) === null,
    );
  } else {
    const byId = new Map(candidates.map((c) => [c.id, c]));
    targets = [];
    for (const id of input.ids ?? []) {
      const c = byId.get(id);
      const why = blockOf(c, inOrder);
      if (why || !c) skippedReasons[id] = why ?? "not_found";
      else targets.push(c);
    }
  }

  const now = new Date();
  const note = input.note?.trim() || null;
  let done = 0;
  if (targets.length > 0) {
    await prisma.$transaction(async (db) => {
      for (const c of targets) {
        const paidAt = input.paidAt ?? c.issueDate ?? now;
        // Guarded update: a parallel mark / link in between loses, never doubles.
        const res = await db.purchaseInvoice.updateMany({
          where: { id: c.id, cashPaidAt: null, receiptSettledAt: null },
          data: {
            cashPaidAt: paidAt,
            cashSource: input.source,
            cashNote: note,
            cashMarkedById: actor?.id ?? null,
            cashMarkedByName: actor?.name ?? null,
            cashMarkedAt: now,
          },
        });
        if (res.count === 0) {
          skippedReasons[c.id] = "already_cash";
          continue;
        }
        const total = Number(c.totalAmount);
        sumCents += Math.round(total * 100);
        done += 1;
        log.push({
          action: "cash_paid_marked",
          entityType: "purchase_invoice",
          entityId: c.id,
          counterpartyIdno: c.supplierIdno,
          amount: total,
          details: {
            document: purchaseDocument(c.seria, c.number),
            source: input.source,
            paidAt: paidAt.toISOString(),
            note,
          },
        });
      }
      const marked = log.map((l) => l.entityId!);
      if (marked.length > 0) {
        await db.supplierPaymentAllocation.deleteMany({
          where: { purchaseInvoiceId: { in: marked }, status: "suggested" },
        });
      }
    });
  }
  await writeAudit(actor, log);
  return { done, skipped: Object.keys(skippedReasons).length, skippedReasons, sum: sumCents / 100 };
}

/**
 * «Оплачено картой фирмы» on one supplier invoice (e-Factura or paper): a receipt mark like a
 * B/f card receipt from the XML (`receiptMethod = "card"`, `receiptSettledAt`, `receiptRef`) —
 * the balance counts it as paid on the spot (`receipt_out`; a matching card purchase from the
 * bank statement covers it instead, `receiptsNotCoveredByCard`). Refused for the same reasons
 * as a cash mark (`cashMarkBlock`): never counted twice.
 */
export async function markCardPaid(
  input: { id: string; paidAt: Date; ref: string; note?: Record<string, unknown> },
  actor: AuditActor | null,
): Promise<{ done: boolean; block: CashMarkBlock | null; sum: number }> {
  const c = await prisma.purchaseInvoice.findUnique({ where: { id: input.id }, select: CANDIDATE_SELECT });
  const inOrder = new Set(
    c
      ? (
          await prisma.supplierPaymentOrderInvoice.findMany({
            where: { purchaseInvoiceId: c.id, order: { status: { in: [...ACTIVE_ORDER_STATUSES] } } },
            select: { purchaseInvoiceId: true },
          })
        ).map((r) => r.purchaseInvoiceId)
      : [],
  );
  const block = blockOf(c ?? undefined, inOrder);
  if (block || !c) return { done: false, block: block ?? "not_found", sum: 0 };
  const ref = input.ref.trim().slice(0, 200);
  const done = await prisma.$transaction(async (db) => {
    const res = await db.purchaseInvoice.updateMany({
      where: { id: c.id, cashPaidAt: null, receiptSettledAt: null },
      data: { receiptMethod: "card", receiptSettledAt: input.paidAt, receiptRef: ref },
    });
    if (res.count === 0) return false;
    await db.supplierPaymentAllocation.deleteMany({ where: { purchaseInvoiceId: { in: [c.id] }, status: "suggested" } });
    return true;
  });
  if (!done) return { done: false, block: "receipt", sum: 0 };
  const total = Number(c.totalAmount);
  await writeAudit(actor, {
    action: "card_paid_marked",
    entityType: "purchase_invoice",
    entityId: c.id,
    counterpartyIdno: c.supplierIdno,
    amount: total,
    details: {
      document: purchaseDocument(c.seria, c.number),
      paidAt: input.paidAt.toISOString(),
      ref,
      ...(input.note ?? {}),
    },
  });
  return { done: true, block: null, sum: total };
}

/** Removes the cash mark: the invoices count as unpaid again (unless something else pays them). */
export async function unmarkCashPaid(
  ids: string[],
  actor: AuditActor | null,
): Promise<{ done: number; skipped: number }> {
  const rows = await prisma.purchaseInvoice.findMany({
    where: { id: { in: ids }, cashPaidAt: { not: null } },
    select: { id: true, seria: true, number: true, supplierIdno: true, totalAmount: true, cashPaidAt: true, cashSource: true, cashNote: true },
  });
  const log: AuditEntry[] = [];
  if (rows.length > 0) {
    await prisma.$transaction(async (db) => {
      for (const r of rows) {
        const res = await db.purchaseInvoice.updateMany({
          where: { id: r.id, cashPaidAt: { not: null } },
          data: {
            cashPaidAt: null,
            cashSource: null,
            cashNote: null,
            cashMarkedById: null,
            cashMarkedByName: null,
            cashMarkedAt: null,
          },
        });
        if (res.count === 0) continue;
        log.push({
          action: "cash_paid_unmarked",
          entityType: "purchase_invoice",
          entityId: r.id,
          counterpartyIdno: r.supplierIdno,
          amount: num(r.totalAmount),
          details: {
            document: purchaseDocument(r.seria, r.number),
            source: r.cashSource,
            paidAt: r.cashPaidAt?.toISOString() ?? null,
            note: r.cashNote,
          },
        });
      }
    });
  }
  await writeAudit(actor, log);
  return { done: log.length, skipped: ids.length - log.length };
}

/**
 * Live cash-marked invoices (B/f ones left out: the receipt pays them),
 * grouped by supplier for the accountant. `idno` narrows to one supplier.
 */
export async function listCashPaid(idno?: string | null): Promise<CashPaidListResponse> {
  const rows = await prisma.purchaseInvoice.findMany({
    where: {
      cashPaidAt: { not: null },
      receiptSettledAt: null,
      eFacturaStatus: { in: [...PURCHASE_BALANCE_STATUSES] },
      supplierIdno: idno ? idno : { not: null },
      totalAmount: { not: null },
    },
    select: {
      id: true,
      seria: true,
      number: true,
      supplierIdno: true,
      supplierName: true,
      totalAmount: true,
      issueDate: true,
      cashPaidAt: true,
      cashSource: true,
      cashNote: true,
      cashMarkedByName: true,
      cashMarkedAt: true,
    },
    orderBy: [{ supplierIdno: "asc" }, { issueDate: "asc" }],
  });
  const [names, cutover] = await Promise.all([
    prisma.counterpartyCategory.findMany({
      where: { idno: { in: [...new Set(rows.map((r) => r.supplierIdno!))] }, name: { not: null } },
      select: { idno: true, name: true },
    }),
    loadCutover(),
  ]);
  const manualName = new Map(names.map((n) => [n.idno, n.name]));
  return groupCashPaid(
    rows.map((r) => ({
      idno: r.supplierIdno!,
      name: manualName.get(r.supplierIdno!)?.trim() || r.supplierName,
      id: r.id,
      document: purchaseDocument(r.seria, r.number),
      issueDate: r.issueDate?.toISOString() ?? null,
      total: Number(r.totalAmount),
      paidAt: r.cashPaidAt!.toISOString(),
      source: asCashSource(r.cashSource),
      note: r.cashNote,
      markedBy: r.cashMarkedByName,
      markedAt: r.cashMarkedAt?.toISOString() ?? null,
      beforeStart: isBeforeStart(cutover, r.supplierIdno!, r.issueDate),
    })),
  );
}
