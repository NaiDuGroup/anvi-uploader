/**
 * Server side of «Создать платёжки в maib» and «Платёжки» (bookkeeping stage 4).
 *
 * Safety rules (each has a test):
 *  - Everything is recomputed here: amounts, IBANs, BICs and names come from the
 *    payables + cached bank accounts, never from the browser.
 *  - An invoice can be in one active order only (checked again under a lock
 *    inside the creating transaction).
 *  - One press = one batch, keyed by the browser's submitId: the same submitId
 *    again creates nothing new and never posts an order twice (a draft is
 *    claimed atomically draft → sending before its single POST).
 *  - Orders are posted one by one; a POST that ends without a clear answer
 *    (timeout / 5xx / unreadable) makes the order «send_unknown» and it is
 *    NEVER re-sent automatically.
 *  - The API only creates the transfer; signing stays in maib business.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { getMaibApiConfig, type MaibApiConfig } from "@/lib/maibApi/config";
import type { MaibClientOptions } from "@/lib/maibApi/client";
import { isValidBic, isValidIbanChecksum, compactIban } from "@/lib/maibApi/iban";
import { chisinauTodayIso } from "@/lib/maibApi/importStatements";
import {
  createOrdinaryTransfer,
  queryTransferStates,
  validateTransfer,
  type OrdinaryTransfer,
  type TransferProblem,
} from "@/lib/maibApi/transfers";
import { writeAudit, type AuditActor, type AuditEntry } from "@/lib/settlements/audit";
import { manualSupplierAllocate, SupplierMatchError } from "@/lib/settlements/supplierMatchLoad";
import { loadPayables } from "./payablesLoad";
import {
  ACTIVE_ORDER_STATUSES,
  canCancelLocally,
  documentNumberFor,
  effectiveStatus,
  isFinalOrderStatus,
  nextDocumentSeq,
  documentNumberPrefix,
  NOT_FOUND_GRACE_MS,
  orderStatusFromBank,
  planPaymentOrders,
  REFRESH_WINDOW_DAYS,
  STALE_SEND_MS,
  TRACKED_ORDER_STATUSES,
  type OrderStatus,
  type PaymentPlan,
  type PaymentRowChoice,
} from "./supplierPayments";
import { loadActiveAmountsBySupplier, loadActiveOrderInvoices } from "./supplierPaymentsRepo";

const DAY_MS = 86_400_000;
const TX_OPTIONS = { timeout: 30_000, maxWait: 10_000 };
/** Any constant: serialises «create orders» transactions (invoice double-booking guard). */
const ORDER_LOCK_KEY = 4_224_001;

export const MAIB_BUSINESS_URL = "https://business.maib.md";

export interface PaymentDeps {
  /** undefined = from the environment; null = not configured. */
  config?: MaibApiConfig | null;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

const nowOf = (deps: PaymentDeps): Date => (deps.now ? deps.now() : new Date());
const configOf = (deps: PaymentDeps): MaibApiConfig | null => (deps.config === undefined ? getMaibApiConfig() : deps.config);
const clientOf = (config: MaibApiConfig, deps: PaymentDeps): MaibClientOptions => ({ config, fetchImpl: deps.fetchImpl });
const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const cents = (n: number): number => Math.round(n * 100);
const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

export class SupplierPaymentError extends Error {
  constructor(
    public code:
      | "not_configured"
      | "bad_request"
      | "source_account"
      | "blocked"
      | "in_order"
      | "no_account"
      | "bad_bic"
      | "not_found"
      | "not_cancelable",
    public plan?: PaymentPlan,
    public documents?: string[],
  ) {
    super(code);
  }
}

// ── Review ──────────────────────────────────────────────────────────────────

export interface PaymentReviewResponse {
  plan: PaymentPlan;
  configured: boolean;
  sourceIban: string | null;
  today: string;
}

async function loadVatRates(ids: readonly string[]): Promise<Map<string, number | null>> {
  const rows = await prisma.purchaseInvoice.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, totalExVat: true, vatAmount: true },
  });
  return new Map(
    rows.map((r) => {
      const ex = num(r.totalExVat);
      return [r.id, r.totalExVat != null && r.vatAmount != null && ex > 0 ? (num(r.vatAmount) / ex) * 100 : null];
    }),
  );
}

async function freshPlan(
  invoiceIds: readonly string[],
  choices: readonly PaymentRowChoice[] | undefined,
  now: Date,
  payAgain: readonly string[] = [],
): Promise<PaymentPlan> {
  const [payables, inOrder, activeBySupplier, vatRates] = await Promise.all([
    loadPayables(now),
    loadActiveOrderInvoices(),
    loadActiveAmountsBySupplier(),
    loadVatRates(invoiceIds),
  ]);
  return planPaymentOrders({
    // Suppliers we owe + those with an advance whose invoices are still unpaid by links.
    suppliers: [...payables.suppliers, ...payables.prepaid],
    invoiceIds,
    inOrder,
    activeBySupplier,
    choices,
    today: chisinauTodayIso(now),
    vatRates,
    payAgain: new Set(payAgain),
  });
}

/** «Создать платёжки в maib» → review dialog rows (nothing is written). */
export async function buildPaymentReview(
  invoiceIds: readonly string[],
  choices: readonly PaymentRowChoice[] | undefined,
  deps: PaymentDeps = {},
  payAgain: readonly string[] = [],
): Promise<PaymentReviewResponse> {
  const now = nowOf(deps);
  const [plan, company] = await Promise.all([freshPlan(invoiceIds, choices, now, payAgain), getOrCreateCompanyProfile()]);
  return {
    plan,
    configured: configOf(deps) !== null,
    sourceIban: compactIban(company.iban),
    today: chisinauTodayIso(now),
  };
}

// ── Create + send ───────────────────────────────────────────────────────────

export interface OrderResultDto {
  id: string;
  idno: string;
  name: string;
  amount: number;
  documentNumber: string;
  status: string;
  instructionId: string | null;
  error: string | null;
}

export interface CreatePaymentsResult {
  batchId: string;
  /** true: this submitId was already used — nothing new was created. */
  replay: boolean;
  orders: OrderResultDto[];
}

const SUBMIT_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Creates one order per supplier for the selected invoices and posts them to
 * maib one by one. Throws SupplierPaymentError before writing anything when
 * the plan is blocked, an invoice is already in an active order, or the API
 * is not configured.
 */
export async function createSupplierPayments(
  input: {
    submitId: string;
    invoiceIds: readonly string[];
    choices?: readonly PaymentRowChoice[];
    /** «Оплатить ещё раз»: invoices «похоже, уже оплачена» chosen on purpose (others with it block). */
    payAgain?: readonly string[];
    actor: AuditActor | null;
  },
  deps: PaymentDeps = {},
): Promise<CreatePaymentsResult> {
  if (!SUBMIT_ID_RE.test(input.submitId)) throw new SupplierPaymentError("bad_request");
  const config = configOf(deps);
  if (!config) throw new SupplierPaymentError("not_configured");

  const existing = await prisma.supplierPaymentBatch.findUnique({ where: { submitId: input.submitId } });
  if (existing) return finishBatch(existing.id, true, config, input.actor, deps);

  if (input.invoiceIds.length === 0 || input.invoiceIds.length > 500) throw new SupplierPaymentError("bad_request");
  const now = nowOf(deps);
  const today = chisinauTodayIso(now);
  const company = await getOrCreateCompanyProfile();
  const sourceIban = compactIban(company.iban);
  if (!sourceIban || !isValidIbanChecksum(sourceIban)) throw new SupplierPaymentError("source_account");

  const plan = await freshPlan(input.invoiceIds, input.choices, now, input.payAgain ?? []);
  if (plan.blocked) throw new SupplierPaymentError("blocked", plan);

  let batchId: string;
  try {
    batchId = await prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT pg_advisory_xact_lock(${ORDER_LOCK_KEY})::text`;
      // Again under the lock: a parallel press may have taken these invoices meanwhile.
      const taken = await db.supplierPaymentOrderInvoice.findMany({
        where: {
          purchaseInvoiceId: { in: plan.rows.flatMap((r) => r.invoices.map((i) => i.id)) },
          order: { status: { in: [...ACTIVE_ORDER_STATUSES] }, linkedTransactionId: null },
        },
        select: { document: true },
      });
      if (taken.length > 0) throw new SupplierPaymentError("in_order", undefined, taken.map((t) => t.document));

      const used = await db.supplierPaymentOrder.findMany({
        where: { documentNumber: { startsWith: documentNumberPrefix(today) } },
        select: { documentNumber: true },
      });
      let seq = nextDocumentSeq(used.map((u) => u.documentNumber), today);
      const batch = await db.supplierPaymentBatch.create({
        data: { submitId: input.submitId, createdById: input.actor?.id ?? null, createdByName: input.actor?.name ?? null },
      });
      for (const r of plan.rows) {
        await db.supplierPaymentOrder.create({
          data: {
            batchId: batch.id,
            supplierIdno: r.idno,
            beneficiaryName: r.beneficiaryName,
            fiscalCode: r.idno,
            iban: r.iban!,
            bic: r.bic!,
            bicSource: r.bicSource,
            amount: new Prisma.Decimal(r.amount.toFixed(2)),
            purpose: r.purpose,
            paymentType: r.paymentType,
            paymentDate: new Date(`${r.paymentDate}T00:00:00Z`),
            documentNumber: documentNumberFor(today, seq++),
            status: "draft",
            createdById: input.actor?.id ?? null,
            createdByName: input.actor?.name ?? null,
            invoices: {
              create: r.invoices.map((i) => ({
                purchaseInvoiceId: i.id,
                document: i.document,
                issueDate: i.issueDate ? new Date(i.issueDate) : null,
                amount: new Prisma.Decimal(i.amount.toFixed(2)),
              })),
            },
          },
        });
      }
      return batch.id;
    }, TX_OPTIONS);
  } catch (error) {
    // The same submitId raced in from a second request: that one owns the batch.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await prisma.supplierPaymentBatch.findUnique({ where: { submitId: input.submitId } });
      if (again) return finishBatch(again.id, true, config, input.actor, deps);
    }
    throw error;
  }
  // «Оплатить ещё раз»: invoices that already seemed paid by our payment, chosen on purpose.
  const again = plan.rows.flatMap((r) =>
    r.warnings.filter((w) => w.code === "seems_paid_again").map((w) => ({ idno: r.idno, name: r.name, documents: w.documents ?? [] })),
  );
  if (again.length > 0) {
    await writeAudit(
      input.actor,
      again.map((a) => ({
        action: "supplier_pay_again" as const,
        entityType: "supplier_payment_batch",
        entityId: batchId,
        counterpartyIdno: a.idno,
        details: { supplierName: a.name, invoices: a.documents },
      })),
    ).catch((error) => console.error("supplier payments: pay-again journal entry not written:", error));
  }
  return finishBatch(batchId, false, config, input.actor, deps);
}

async function finishBatch(
  batchId: string,
  replay: boolean,
  config: MaibApiConfig,
  actor: AuditActor | null,
  deps: PaymentDeps,
): Promise<CreatePaymentsResult> {
  const drafts = await prisma.supplierPaymentOrder.findMany({
    where: { batchId, status: "draft" },
    orderBy: { documentNumber: "asc" },
    select: { id: true },
  });
  // Sequential on purpose: one POST at a time, each recorded before the next. A failure to
  // record one order (it stays «sending» → «send_unknown») does not stop the others.
  for (const d of drafts) {
    try {
      await sendDraft(d.id, config, actor, deps);
    } catch (error) {
      console.error(`supplier payment ${d.id}: send not recorded:`, error);
    }
  }
  const orders = await prisma.supplierPaymentOrder.findMany({
    where: { batchId },
    orderBy: { documentNumber: "asc" },
    include: { invoices: { select: { document: true } } },
  });
  const now = nowOf(deps);
  const names = await supplierNames(orders.map((o) => o.supplierIdno));
  return {
    batchId,
    replay,
    orders: orders.map((o) => ({
      id: o.id,
      idno: o.supplierIdno,
      name: names.get(o.supplierIdno) ?? o.beneficiaryName,
      amount: num(o.amount),
      documentNumber: o.documentNumber,
      status: effectiveStatus(o, now),
      instructionId: o.instructionId,
      error: o.lastError,
    })),
  };
}

function toTransfer(o: {
  documentNumber: string;
  paymentDate: Date;
  beneficiaryName: string;
  fiscalCode: string;
  paymentType: string;
  amount: Prisma.Decimal;
  purpose: string;
  iban: string;
  bic: string;
}, sourceAccount: string): OrdinaryTransfer {
  return {
    documentNumber: o.documentNumber,
    paymentDate: isoDay(o.paymentDate),
    sourceAccount,
    beneficiaryName: o.beneficiaryName,
    fiscalCode: o.fiscalCode,
    residence: "R",
    paymentType: o.paymentType === "URGENT" ? "URGENT" : "NORMAL",
    amountCents: cents(num(o.amount)),
    purpose: o.purpose,
    iban: o.iban,
    bic: o.bic,
  };
}

const PROBLEM_RU: Record<TransferProblem["field"], string> = {
  documentNumber: "номер документа",
  paymentDate: "дата платежа",
  sourceAccount: "наш счёт",
  beneficiaryName: "имя получателя",
  fiscalCode: "IDNO получателя",
  address: "адрес",
  amount: "сумма",
  purpose: "назначение",
  iban: "IBAN получателя",
  bic: "BIC банка",
};

/** Claims one draft (draft → sending, atomically) and posts it exactly once. */
async function sendDraft(orderId: string, config: MaibApiConfig, actor: AuditActor | null, deps: PaymentDeps): Promise<void> {
  const now = nowOf(deps);
  const claim = await prisma.supplierPaymentOrder.updateMany({
    where: { id: orderId, status: "draft" },
    data: { status: "sending", sentAt: now, sentById: actor?.id ?? null, sentByName: actor?.name ?? null },
  });
  if (claim.count !== 1) return; // another request has it
  const o = await prisma.supplierPaymentOrder.findUniqueOrThrow({
    where: { id: orderId },
    include: { invoices: { select: { document: true } } },
  });
  const company = await getOrCreateCompanyProfile();
  const transfer = toTransfer(o, compactIban(company.iban) ?? company.iban);
  const base = {
    supplierName: o.beneficiaryName,
    documentNumber: o.documentNumber,
    invoices: o.invoices.map((i) => i.document),
  };
  const audit = (action: AuditEntry["action"], details: Record<string, unknown>) =>
    writeAudit(actor, {
      action,
      entityType: "supplier_payment_order",
      entityId: o.id,
      counterpartyIdno: o.supplierIdno,
      amount: num(o.amount),
      details: { ...base, ...details },
    });

  const problems = validateTransfer(transfer, chisinauTodayIso(now));
  if (problems.length > 0) {
    const error = `Не отправлена: ${[...new Set(problems.map((p) => PROBLEM_RU[p.field]))].join(", ")}${problems.some((p) => p.code === "past_date") ? " (дата в прошлом)" : ""}`;
    await prisma.supplierPaymentOrder.update({ where: { id: o.id }, data: { status: "failed_validation", lastError: error, completedAt: now } });
    await audit("supplier_payment_failed", { status: "failed_validation", error });
    return;
  }

  const outcome = await createOrdinaryTransfer(clientOf(config, deps), transfer);
  const at = nowOf(deps);
  if (outcome.kind === "sent") {
    try {
      await prisma.supplierPaymentOrder.update({
        where: { id: o.id },
        data: { status: "sent", instructionId: outcome.instructionId, lastError: null, lastStateAt: at },
      });
    } catch (error) {
      // Created at the bank but not saved here (e.g. the id is already taken): keep the id in
      // the text and leave it for a person — never re-sent.
      console.error(`supplier payment ${o.id}: instruction ${outcome.instructionId} not saved:`, error);
      await prisma.supplierPaymentOrder.update({
        where: { id: o.id },
        data: { status: "send_unknown", lastError: `Создана в maib (id ${outcome.instructionId}), но не сохранена у нас — проверьте в maib business` },
      });
      await audit("supplier_payment_failed", { status: "send_unknown", instructionId: outcome.instructionId, error: "instruction id not saved" });
      return;
    }
    await audit("supplier_payment_created", { status: "sent", instructionId: outcome.instructionId });
  } else if (outcome.kind === "rejected") {
    await prisma.supplierPaymentOrder.update({
      where: { id: o.id },
      data: { status: "failed_validation", lastError: outcome.hintRu.slice(0, 1000), completedAt: at },
    });
    await audit("supplier_payment_failed", { status: "failed_validation", error: outcome.hintRu, httpStatus: outcome.status });
  } else {
    const error = "Банк не ответил ясно — проверьте в maib business, создалась ли платёжка";
    await prisma.supplierPaymentOrder.update({ where: { id: o.id }, data: { status: "send_unknown", lastError: error } });
    await audit("supplier_payment_failed", { status: "send_unknown", error, httpStatus: outcome.status, detail: outcome.message });
  }
}

async function supplierNames(idnos: readonly string[]): Promise<Map<string, string>> {
  const list = [...new Set(idnos)];
  if (list.length === 0) return new Map();
  const rows = await prisma.purchaseInvoice.findMany({
    where: { supplierIdno: { in: list }, supplierName: { not: null } },
    select: { supplierIdno: true, supplierName: true },
    orderBy: { issueDate: "desc" },
    distinct: ["supplierIdno"],
  });
  return new Map(rows.filter((r) => r.supplierIdno && r.supplierName).map((r) => [r.supplierIdno!, r.supplierName!]));
}

// ── States ──────────────────────────────────────────────────────────────────

export interface RefreshResult {
  checked: number;
  changed: number;
  errors: number;
  linked: number;
}

/**
 * State query for orders the bank has (instruction id, not final). `ids`:
 * these orders («Проверить статус»); otherwise every such order created in the
 * last 35 days (after the morning bank import). Then matches orders to new
 * outgoing statement rows. A stale «sending» becomes «send_unknown».
 */
export async function refreshSupplierPaymentStates(
  input: { ids?: readonly string[]; actor: AuditActor | null },
  deps: PaymentDeps = {},
): Promise<RefreshResult> {
  const now = nowOf(deps);
  const scope: Prisma.SupplierPaymentOrderWhereInput = input.ids
    ? { id: { in: [...input.ids] } }
    : { createdAt: { gte: new Date(now.getTime() - REFRESH_WINDOW_DAYS * DAY_MS) } };

  await prisma.supplierPaymentOrder.updateMany({
    where: { ...scope, status: "sending", sentAt: { lt: new Date(now.getTime() - STALE_SEND_MS) } },
    data: { status: "send_unknown", lastError: "Отправка прервалась — проверьте в maib business, создалась ли платёжка" },
  });

  const orders = await prisma.supplierPaymentOrder.findMany({
    where: { ...scope, instructionId: { not: null }, status: { in: [...TRACKED_ORDER_STATUSES] } },
    include: { invoices: { select: { document: true } } },
  });
  const result: RefreshResult = { checked: 0, changed: 0, errors: 0, linked: 0 };
  const config = configOf(deps);
  if (orders.length > 0 && config) {
    const states = await queryTransferStates(clientOf(config, deps), orders.map((o) => o.instructionId!));
    const log: AuditEntry[] = [];
    for (const o of orders) {
      const r = states.get(o.instructionId!);
      if (!r) continue;
      result.checked += 1;
      const entry = (status: OrderStatus, extra: Record<string, unknown> = {}): AuditEntry => ({
        action: "supplier_payment_status",
        entityType: "supplier_payment_order",
        entityId: o.id,
        counterpartyIdno: o.supplierIdno,
        amount: num(o.amount),
        details: {
          supplierName: o.beneficiaryName,
          documentNumber: o.documentNumber,
          invoices: o.invoices.map((i) => i.document),
          instructionId: o.instructionId,
          previousStatus: o.status,
          status,
          ...extra,
        },
      });
      if (r.kind === "error") {
        result.errors += 1;
        await prisma.supplierPaymentOrder.update({ where: { id: o.id }, data: { lastError: `Статус не получен: ${r.message}`.slice(0, 1000) } });
        continue;
      }
      if (r.kind === "not_found") {
        const age = now.getTime() - (o.sentAt ?? o.createdAt).getTime();
        if (age < NOT_FOUND_GRACE_MS) continue; // the bank has not registered it yet
        const error = "Банк не нашёл платёжку — она не прошла проверку банка после отправки";
        await prisma.supplierPaymentOrder.update({
          where: { id: o.id },
          data: { status: "failed", bankStatus: "NotFound", lastError: error, lastStateAt: now, completedAt: now },
        });
        result.changed += 1;
        log.push(entry("failed", { error }));
        continue;
      }
      const mapped = orderStatusFromBank(r.state.status);
      if (!mapped) {
        await prisma.supplierPaymentOrder.update({
          where: { id: o.id },
          data: { bankStatus: r.state.status, lastStateAt: now, lastError: `Неизвестный статус банка: ${r.state.status}` },
        });
        continue;
      }
      const changed = mapped !== o.status;
      await prisma.supplierPaymentOrder.update({
        where: { id: o.id },
        data: {
          status: mapped,
          bankStatus: r.state.status,
          lastStateAt: now,
          lastError: null,
          ...(isFinalOrderStatus(mapped) ? { completedAt: r.state.updatedAt ? new Date(`${r.state.updatedAt}Z`) : now } : {}),
        },
      });
      if (changed) {
        result.changed += 1;
        log.push(entry(mapped, { bankStatus: r.state.status }));
      }
    }
    await writeAudit(input.actor, log);
  }
  result.linked = await linkOrdersToStatement({ actor: input.actor, now, ids: input.ids });
  return result;
}

// ── Statement match ─────────────────────────────────────────────────────────

/** Orders that may already have left the account. */
const LINKABLE: readonly OrderStatus[] = ["succeeded", "processing", "waiting_signature", "sent", "send_unknown"];

/**
 * Rule: an order not yet matched, in a state where the money may have left,
 * and a DEBIT statement row with the SAME amount (to the cent), to the same
 * beneficiary (IBAN, or IDNO when the bank gave no IBAN), booked from the day
 * before the payment date up to 40 days after it, and not matched to another
 * order. Exactly one such row → match (several: the one carrying our document
 * number; still several → leave it to the person). The order becomes
 * «succeeded» (the statement proves the money left) and its invoices get
 * confirmed links for their order amounts, capped as any manual link.
 */
export async function linkOrdersToStatement(input: { actor: AuditActor | null; now?: Date; ids?: readonly string[] }): Promise<number> {
  const now = input.now ?? new Date();
  const orders = await prisma.supplierPaymentOrder.findMany({
    where: {
      linkedTransactionId: null,
      status: { in: [...LINKABLE] },
      createdAt: { gte: new Date(now.getTime() - 60 * DAY_MS) },
      ...(input.ids ? { id: { in: [...input.ids] } } : {}),
    },
    include: { invoices: true },
  });
  if (orders.length === 0) return 0;
  const taken = new Set(
    (
      await prisma.supplierPaymentOrder.findMany({
        where: { linkedTransactionId: { not: null } },
        select: { linkedTransactionId: true },
      })
    ).map((o) => o.linkedTransactionId!),
  );
  let linked = 0;
  for (const o of orders) {
    const from = new Date(o.paymentDate.getTime() - DAY_MS);
    const to = new Date(o.paymentDate.getTime() + 41 * DAY_MS);
    const candidates = (
      await prisma.bankTransaction.findMany({
        where: {
          direction: "DEBIT",
          amount: o.amount,
          bookingDate: { gte: from, lt: to },
          OR: [{ counterpartyIban: o.iban }, { counterpartyIban: null, counterpartyIdno: o.fiscalCode }, { counterpartyIban: "", counterpartyIdno: o.fiscalCode }],
        },
        select: { id: true, documentNumber: true, bookingDate: true },
        orderBy: { bookingDate: "asc" },
      })
    ).filter((t) => !taken.has(t.id));
    let tx = candidates.length === 1 ? candidates[0]! : null;
    if (!tx && candidates.length > 1) {
      const byDoc = candidates.filter((t) => (t.documentNumber ?? "").replace(/\D/g, "") === o.documentNumber);
      tx = byDoc.length === 1 ? byDoc[0]! : null;
    }
    if (!tx) continue;

    let done = 0;
    let skipped = 0;
    let error: string | null = null;
    try {
      const r = await manualSupplierAllocate(
        {
          bankTransactionId: tx.id,
          allocations: o.invoices.map((i) => ({ purchaseInvoiceId: i.purchaseInvoiceId, amount: num(i.amount) })),
        },
        input.actor,
        { reason: `Платёжка maib № ${o.documentNumber}`, audit: false },
      );
      done = r.done;
      skipped = r.skipped;
    } catch (e) {
      error = e instanceof SupplierMatchError ? e.code : "allocate_failed";
      console.error(`supplier payment ${o.id}: statement link failed:`, e);
    }
    taken.add(tx.id);
    await prisma.supplierPaymentOrder.update({
      where: { id: o.id },
      data: {
        linkedTransactionId: tx.id,
        linkedAt: now,
        ...(o.status !== "succeeded" ? { status: "succeeded", completedAt: tx.bookingDate } : {}),
      },
    });
    linked += 1;
    await writeAudit(input.actor, {
      action: "supplier_payment_status",
      entityType: "supplier_payment_order",
      entityId: o.id,
      counterpartyIdno: o.supplierIdno,
      amount: num(o.amount),
      details: {
        supplierName: o.beneficiaryName,
        documentNumber: o.documentNumber,
        invoices: o.invoices.map((i) => i.document),
        instructionId: o.instructionId,
        ...(o.status !== "succeeded" ? { previousStatus: o.status } : {}),
        status: "succeeded",
        linked: true,
        bankTransactionId: tx.id,
        done,
        skipped,
        ...(error ? { error } : {}),
      },
    });
  }
  return linked;
}

// ── Local cancel, BIC, list ─────────────────────────────────────────────────

export async function cancelSupplierPaymentLocally(id: string, actor: AuditActor | null, now: Date = new Date()): Promise<void> {
  const o = await prisma.supplierPaymentOrder.findUnique({ where: { id }, include: { invoices: { select: { document: true } } } });
  if (!o) throw new SupplierPaymentError("not_found");
  if (!canCancelLocally(o, now)) throw new SupplierPaymentError("not_cancelable");
  const r = await prisma.supplierPaymentOrder.updateMany({
    where: { id, status: o.status },
    // The old «Банк не ответил ясно…» note no longer applies.
    data: { status: "canceled", canceledByName: actor?.name ?? null, completedAt: now, lastError: null },
  });
  if (r.count !== 1) throw new SupplierPaymentError("not_cancelable");
  await writeAudit(actor, {
    action: "supplier_payment_status",
    entityType: "supplier_payment_order",
    entityId: o.id,
    counterpartyIdno: o.supplierIdno,
    amount: num(o.amount),
    details: {
      supplierName: o.beneficiaryName,
      documentNumber: o.documentNumber,
      invoices: o.invoices.map((i) => i.document),
      previousStatus: effectiveStatus(o, now),
      status: "canceled",
      local: true,
    },
  });
}

export async function setSupplierManualBic(idno: string, bic: string | null, actor: AuditActor | null): Promise<void> {
  const value = bic?.trim().toUpperCase().replace(/\s+/g, "") || null;
  if (value && !(isValidBic(value) && value.slice(4, 6) === "MD")) throw new SupplierPaymentError("bad_bic");
  const row = await prisma.supplierBankAccount.findUnique({ where: { supplierIdno: idno } });
  if (!row) throw new SupplierPaymentError("no_account");
  await prisma.supplierBankAccount.update({
    where: { supplierIdno: idno },
    data: { manualBic: value, manualBicBy: value ? actor?.name ?? null : null, manualBicAt: value ? new Date() : null },
  });
  const names = await supplierNames([idno]);
  await writeAudit(actor, {
    action: "supplier_bic_set",
    entityType: "supplier_bank_account",
    entityId: idno,
    counterpartyIdno: idno,
    details: { supplierName: names.get(idno) ?? null, bic: value, iban: row.iban },
  });
}

export interface PaymentOrderDto {
  id: string;
  createdAt: string;
  createdByName: string | null;
  idno: string;
  name: string;
  amount: number;
  iban: string;
  bic: string;
  purpose: string;
  paymentType: string;
  paymentDate: string;
  documentNumber: string;
  status: string;
  bankStatus: string | null;
  instructionId: string | null;
  lastError: string | null;
  lastStateAt: string | null;
  linked: boolean;
  invoices: Array<{ id: string; document: string; issueDate: string | null; amount: number }>;
  canCancel: boolean;
  canRefresh: boolean;
}

export interface PaymentOrdersResponse {
  orders: PaymentOrderDto[];
  configured: boolean;
  maibUrl: string;
}

export async function listSupplierPaymentOrders(opts: { active?: boolean; limit?: number } = {}, now: Date = new Date()): Promise<PaymentOrdersResponse> {
  const rows = await prisma.supplierPaymentOrder.findMany({
    where: opts.active ? { status: { notIn: ["canceled", "expired", "failed_validation", "rejected", "failed"] }, linkedTransactionId: null } : {},
    orderBy: [{ createdAt: "desc" }, { documentNumber: "desc" }],
    take: Math.min(Math.max(opts.limit ?? 300, 1), 1000),
    include: { invoices: { orderBy: { issueDate: "asc" } } },
  });
  const names = await supplierNames(rows.map((r) => r.supplierIdno));
  return {
    configured: getMaibApiConfig() !== null,
    maibUrl: MAIB_BUSINESS_URL,
    orders: rows.map((o) => {
      const status = effectiveStatus(o, now);
      return {
        id: o.id,
        createdAt: o.createdAt.toISOString(),
        createdByName: o.createdByName,
        idno: o.supplierIdno,
        name: names.get(o.supplierIdno) ?? o.beneficiaryName,
        amount: num(o.amount),
        iban: o.iban,
        bic: o.bic,
        purpose: o.purpose,
        paymentType: o.paymentType,
        paymentDate: isoDay(o.paymentDate),
        documentNumber: o.documentNumber,
        status,
        bankStatus: o.bankStatus,
        instructionId: o.instructionId,
        lastError: o.lastError,
        lastStateAt: o.lastStateAt?.toISOString() ?? null,
        linked: Boolean(o.linkedTransactionId),
        invoices: o.invoices.map((i) => ({
          id: i.purchaseInvoiceId,
          document: i.document,
          issueDate: i.issueDate?.toISOString() ?? null,
          amount: num(i.amount),
        })),
        canCancel: canCancelLocally(o, now),
        canRefresh: Boolean(o.instructionId) && (TRACKED_ORDER_STATUSES as readonly string[]).includes(status),
      };
    }),
  };
}
