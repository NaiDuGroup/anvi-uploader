/**
 * «Бумажная накладная» — DB side: create / edit / delete / «Верно» for supplier invoices
 * received on paper. One entry point for the admin form, the API routes and a future
 * Telegram bot (`createPaperInvoice(input, actor, { reviewed: false })` leaves the row
 * «на проверке»). Every change goes to «Журнал» (reconciliation_audit_log).
 *
 * A paper row is a `PurchaseInvoice` with `source = "paper"`, `eFacturaStatus = 3`,
 * `historical = true`, `status = ignored`, `detailsFetchedAt` set, no XML, no lines — it
 * counts in the balances like a signed e-Factura and never enters the e-Factura sync or
 * the stock review (see the schema comment).
 */
import { Prisma } from "@prisma/client";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { writeAudit, type AuditActor } from "@/lib/settlements/audit";
import { copyObject, getObjectMeta, isLocalObjectStorage, putObjectBuffer } from "@/lib/r2";
import { readLocalFile, saveLocalFile, statLocalFile } from "@/lib/local-storage";
import { PurchaseInvoiceStatus } from "./types";
import { ACTIVE_ORDER_STATUSES } from "@/lib/bookkeeping/supplierPayments";
import { isSafeKeyPath } from "@/lib/uploads/keyPath";
import {
  buildPaperPhotoKey,
  computePaperVat,
  documentKey,
  findDuplicateWarnings,
  numberErrorCode,
  paperDocument,
  paperEditBlock,
  paperPaymentModeOf,
  parseDay,
  parsePaperInvoiceNumber,
  repeatNumber,
  PAPER_CARD_RECEIPT_REF,
  PAPER_EFACTURA_STATUS,
  PAPER_ERROR_TEXT,
  PAPER_MAX_PHOTO_BYTES,
  PAPER_MAX_PHOTOS,
  PAPER_PHOTO_PREFIX,
  PAPER_SOURCE,
  isPaperPhotoKey,
  paperPhotoContentType,
  type DuplicateWarning,
  type PaperErrorCode,
  type PaperInvoiceInput,
  type PaperInvoiceLock,
  type PaperInvoicePatch,
  type PaperPaymentInput,
  type PaperPaymentMode,
  type PaperVatMode,
} from "./paperInvoiceCore";

export class PaperInvoiceError extends Error {
  constructor(
    public code: PaperErrorCode,
    public status: number = 400,
    public warnings: DuplicateWarning[] = [],
  ) {
    super(PAPER_ERROR_TEXT[code]);
  }
}

const num = (d: Prisma.Decimal | null | undefined): number | null => (d == null ? null : Number(d));
const dec = (n: number): Prisma.Decimal => new Prisma.Decimal(n.toFixed(2));

/** Everything the card / edit form shows of a paper row. */
export interface PaperInvoiceDto {
  id: string;
  seria: string;
  number: string;
  document: string;
  supplierIdno: string | null;
  supplierName: string | null;
  issueDate: string | null;
  totalAmount: number | null;
  vatAmount: number | null;
  totalExVat: number | null;
  vatMode: PaperVatMode | null;
  note: string | null;
  photoKeys: string[];
  paymentMode: PaperPaymentMode;
  cashSource: string | null;
  paidAt: string | null;
  enteredByName: string | null;
  enteredAt: string | null;
  reviewedAt: string | null;
  reviewedByName: string | null;
  /** Being paid (active maib order / confirmed links): amount, VAT and cash / card are fixed. Null = free. */
  lock?: PaperInvoiceLock | null;
}

const DTO_SELECT = {
  id: true,
  seria: true,
  number: true,
  source: true,
  supplierIdno: true,
  supplierName: true,
  issueDate: true,
  totalAmount: true,
  vatAmount: true,
  totalExVat: true,
  paperVatMode: true,
  paperNote: true,
  paperPhotoKeys: true,
  cashPaidAt: true,
  cashSource: true,
  receiptSettledAt: true,
  receiptMethod: true,
  enteredByName: true,
  enteredAt: true,
  reviewedAt: true,
  reviewedByName: true,
} satisfies Prisma.PurchaseInvoiceSelect;

type DtoRow = Prisma.PurchaseInvoiceGetPayload<{ select: typeof DTO_SELECT }>;

function asVatMode(v: string | null): PaperVatMode | null {
  return v === "20" || v === "8" || v === "0" || v === "none" || v === "amount" ? v : null;
}

export function toPaperInvoiceDto(r: DtoRow): PaperInvoiceDto {
  const paymentMode = paperPaymentModeOf(r);
  const paidAt = paymentMode === "cash" ? r.cashPaidAt : paymentMode === "card" ? r.receiptSettledAt : null;
  return {
    id: r.id,
    seria: r.seria,
    number: r.number,
    document: paperDocument(r.seria, r.number),
    supplierIdno: r.supplierIdno,
    supplierName: r.supplierName,
    issueDate: r.issueDate?.toISOString() ?? null,
    totalAmount: num(r.totalAmount),
    vatAmount: num(r.vatAmount),
    totalExVat: num(r.totalExVat),
    vatMode: asVatMode(r.paperVatMode),
    note: r.paperNote,
    photoKeys: r.paperPhotoKeys,
    paymentMode,
    cashSource: paymentMode === "cash" ? r.cashSource : null,
    paidAt: paidAt?.toISOString() ?? null,
    enteredByName: r.enteredByName,
    enteredAt: r.enteredAt?.toISOString() ?? null,
    reviewedAt: r.reviewedAt?.toISOString() ?? null,
    reviewedByName: r.reviewedByName,
  };
}

/**
 * Paper invoices being paid, by id: in a maib payment order that is not cancelled /
 * refused (`ACTIVE_ORDER_STATUSES`), or with confirmed non-stale payment links.
 * Free ones are absent.
 */
export async function loadPaperLocks(ids: readonly string[]): Promise<Map<string, PaperInvoiceLock>> {
  const list = [...new Set(ids)];
  if (list.length === 0) return new Map();
  const [orders, links] = await Promise.all([
    prisma.supplierPaymentOrderInvoice.findMany({
      where: { purchaseInvoiceId: { in: list }, order: { status: { in: [...ACTIVE_ORDER_STATUSES] } } },
      select: { purchaseInvoiceId: true, order: { select: { documentNumber: true, createdAt: true } } },
      orderBy: { order: { createdAt: "asc" } },
    }),
    prisma.supplierPaymentAllocation.groupBy({
      by: ["purchaseInvoiceId"],
      where: { purchaseInvoiceId: { in: list }, status: "confirmed", staleReason: null },
      _sum: { amount: true },
    }),
  ]);
  const out = new Map<string, PaperInvoiceLock>();
  const get = (id: string) => out.get(id) ?? { orderNumber: null, allocated: 0 };
  for (const o of orders) out.set(o.purchaseInvoiceId, { ...get(o.purchaseInvoiceId), orderNumber: o.order.documentNumber });
  for (const l of links) {
    const allocated = Number(l._sum.amount ?? 0);
    if (Math.round(allocated * 100) > 0) out.set(l.purchaseInvoiceId, { ...get(l.purchaseInvoiceId), allocated });
  }
  return out;
}

export async function getPaperInvoice(id: string): Promise<PaperInvoiceDto | null> {
  const row = await prisma.purchaseInvoice.findUnique({ where: { id }, select: DTO_SELECT });
  if (!row || row.source !== PAPER_SOURCE) return null;
  const locks = await loadPaperLocks([id]);
  return { ...toPaperInvoiceDto(row), lock: locks.get(id) ?? null };
}

/** Paper rows by id (supplier card / purchases list decorate their rows with these). */
export async function loadPaperInvoices(ids: readonly string[]): Promise<Map<string, PaperInvoiceDto>> {
  if (ids.length === 0) return new Map();
  const [rows, locks] = await Promise.all([
    prisma.purchaseInvoice.findMany({
      where: { id: { in: [...new Set(ids)] }, source: PAPER_SOURCE },
      select: DTO_SELECT,
    }),
    loadPaperLocks(ids),
  ]);
  return new Map(rows.map((r) => [r.id, { ...toPaperInvoiceDto(r), lock: locks.get(r.id) ?? null }]));
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Payment fields of the row for a payment choice (cash / card reuse the existing marks). */
type PaymentFields = Pick<
  Prisma.PurchaseInvoiceUncheckedCreateInput,
  | "cashPaidAt"
  | "cashSource"
  | "cashNote"
  | "cashMarkedById"
  | "cashMarkedByName"
  | "cashMarkedAt"
  | "receiptRef"
  | "receiptMethod"
  | "receiptSettledAt"
>;

function paymentData(
  payment: PaperPaymentInput,
  issueDate: Date,
  actor: AuditActor | null,
  now: Date,
): PaymentFields {
  const clearCash = {
    cashPaidAt: null,
    cashSource: null,
    cashNote: null,
    cashMarkedById: null,
    cashMarkedByName: null,
    cashMarkedAt: null,
  };
  const clearReceipt = { receiptRef: null, receiptMethod: null, receiptSettledAt: null };
  if (payment.mode === "cash") {
    return {
      ...clearReceipt,
      cashPaidAt: (payment.paidAt ? parseDay(payment.paidAt) : null) ?? issueDate,
      cashSource: payment.source,
      cashNote: "Бумажная накладная",
      cashMarkedById: actor?.id ?? null,
      cashMarkedByName: actor?.name ?? null,
      cashMarkedAt: now,
    };
  }
  if (payment.mode === "card") {
    return {
      ...clearCash,
      receiptRef: PAPER_CARD_RECEIPT_REF,
      receiptMethod: "card",
      receiptSettledAt: (payment.paidAt ? parseDay(payment.paidAt) : null) ?? issueDate,
    };
  }
  return { ...clearCash, ...clearReceipt };
}

function numberOrThrow(raw: string): { seria: string; number: string; kind: "standard" | "free" } {
  const parsed = parsePaperInvoiceNumber(raw);
  if (!parsed.ok) throw new PaperInvoiceError(numberErrorCode(parsed.error));
  return parsed;
}

function vatOrThrow(total: number, mode: PaperVatMode, typed: number | null | undefined) {
  const v = computePaperVat(total, mode, typed);
  if (!v) throw new PaperInvoiceError("vat_invalid");
  return v;
}

/**
 * Internal number to store, unique with the seria. The visible number never changes:
 * a repeat gets an internal tail «#2», «#3»… (see `purchaseDocument`), so
 * - a free-text number may repeat between suppliers («12/45» at two suppliers);
 * - the same supplier's same number is saved on «Всё равно сохранить» (`force`).
 * A standard number («3 letters + 7 digits» is a printed blank) taken by another
 * supplier is refused: that is a typo, not a second invoice.
 */
async function uniqueNumber(
  seria: string,
  number: string,
  kind: "standard" | "free",
  idno: string,
  excludeId: string | null,
  force: boolean,
): Promise<string> {
  const rows = await prisma.purchaseInvoice.findMany({
    where: { seria, OR: [{ number }, { number: { startsWith: `${number}#` } }] },
    select: { id: true, number: true, supplierIdno: true },
  });
  const taken = rows.filter((r) => r.id !== excludeId && repeatNumber(r.number, 1) === number);
  if (taken.length === 0) return number;
  if (kind === "standard" && taken.some((r) => r.supplierIdno !== idno)) throw new PaperInvoiceError("number_taken", 409);
  // The same supplier's number again: only on purpose (the duplicate guard asked first).
  if (!force && taken.some((r) => r.supplierIdno === idno)) throw new PaperInvoiceError("duplicate", 409);
  const used = new Set(taken.map((r) => r.number));
  for (let n = 1; n <= 99; n++) {
    const candidate = repeatNumber(number, n);
    if (!used.has(candidate)) return candidate;
  }
  throw new PaperInvoiceError("number_taken", 409);
}

/**
 * Photo keys of a create / edit: uploaded through `POST …/paper/photos` (key format,
 * checked by the schema) and really in storage. Keys already on the row are not
 * checked again. One HEAD per new key (at most 10).
 */
async function assertPhotosStored(keys: readonly string[], known: readonly string[] = []): Promise<void> {
  const fresh = [...new Set(keys)].filter((k) => !known.includes(k));
  const found = await Promise.all(
    fresh.map(async (k) => {
      try {
        return isLocalObjectStorage() ? (await statLocalFile(k)) !== null : (await getObjectMeta(k)) !== null;
      } catch (error) {
        // Storage not answering: do not block the entry (the format was checked).
        console.error("paper invoice photo check:", error);
        return true;
      }
    }),
  );
  if (found.some((ok) => !ok)) throw new PaperInvoiceError("invalid_photo_key", 400);
}

/** Same supplier's invoices that look like this one (any source). */
export async function findPaperDuplicates(entry: {
  supplierIdno: string;
  seria: string;
  number: string;
  totalAmount: number;
  issueDate: Date;
  excludeId?: string | null;
}): Promise<DuplicateWarning[]> {
  const rows = await prisma.purchaseInvoice.findMany({
    where: { supplierIdno: entry.supplierIdno },
    select: { id: true, seria: true, number: true, totalAmount: true, issueDate: true, source: true },
  });
  return findDuplicateWarnings(
    entry,
    rows.map((r) => ({ ...r, totalAmount: num(r.totalAmount) })),
  );
}

function auditDetails(r: DtoRow | PaperInvoiceDto, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const dto = "document" in r ? r : toPaperInvoiceDto(r);
  return {
    document: dto.document,
    supplierName: dto.supplierName,
    issueDate: dto.issueDate,
    total: dto.totalAmount,
    vat: dto.vatAmount,
    vatMode: dto.vatMode,
    payment: dto.paymentMode,
    cashSource: dto.cashSource,
    photos: dto.photoKeys.length,
    note: dto.note,
    ...extra,
  };
}

// ── Create ──────────────────────────────────────────────────────────────────

export interface PaperCreateOptions {
  /** Staff entry in the admin: checked at once. A bot entry: false → «на проверке». */
  reviewed: boolean;
  /** Where it came from (audit only): admin | api | telegram. */
  channel?: string;
}

export async function createPaperInvoice(
  input: PaperInvoiceInput,
  actor: AuditActor | null,
  options: PaperCreateOptions,
): Promise<{ invoice: PaperInvoiceDto; warnings: DuplicateWarning[] }> {
  const parsed = numberOrThrow(input.number);
  const issueDate = parseDay(input.issueDate)!;
  const vat = vatOrThrow(input.totalAmount, input.vatMode, input.vatAmount);
  const idno = input.supplierIdno.trim();

  const warnings = await findPaperDuplicates({
    supplierIdno: idno,
    seria: parsed.seria,
    number: parsed.number,
    totalAmount: input.totalAmount,
    issueDate,
  });
  if (warnings.length > 0 && !input.force) throw new PaperInvoiceError("duplicate", 409, warnings);
  // «Всё равно сохранить» on the same number: saved under an internal tail («#2»), shown as typed.
  const number = await uniqueNumber(parsed.seria, parsed.number, parsed.kind, idno, null, input.force === true);
  await assertPhotosStored(input.photoKeys);

  const now = new Date();
  let row: DtoRow;
  try {
    row = await prisma.purchaseInvoice.create({
      data: {
        seria: parsed.seria,
        number,
        source: PAPER_SOURCE,
        eFacturaStatus: PAPER_EFACTURA_STATUS,
        historical: true,
        status: PurchaseInvoiceStatus.Ignored,
        detailsFetchedAt: now,
        receiptCheckedAt: now,
        supplierIdno: idno,
        supplierName: input.supplierName.trim(),
        issueDate,
        deliveryDate: issueDate,
        totalAmount: dec(input.totalAmount),
        vatAmount: dec(vat.vatAmount),
        totalExVat: dec(vat.totalExVat),
        paperVatMode: input.vatMode,
        paperNote: input.note?.trim() || null,
        paperPhotoKeys: input.photoKeys,
        enteredById: actor?.id ?? null,
        enteredByName: actor?.name ?? null,
        enteredAt: now,
        reviewedAt: options.reviewed ? now : null,
        reviewedById: options.reviewed ? actor?.id ?? null : null,
        reviewedByName: options.reviewed ? actor?.name ?? null : null,
        ...paymentData(input.payment, issueDate, actor, now),
      },
      select: DTO_SELECT,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new PaperInvoiceError("number_taken", 409);
    }
    throw error;
  }
  await writeAudit(actor, {
    action: "paper_invoice_create",
    entityType: "purchase_invoice",
    entityId: row.id,
    counterpartyIdno: idno,
    amount: input.totalAmount,
    details: auditDetails(row, {
      channel: options.channel ?? "admin",
      reviewed: options.reviewed,
      warnings: warnings.map((w) => `${w.kind}:${w.document}`),
    }),
  });
  return { invoice: toPaperInvoiceDto(row), warnings };
}

// ── Edit ────────────────────────────────────────────────────────────────────

async function loadPaperRow(id: string) {
  const row = await prisma.purchaseInvoice.findUnique({
    where: { id },
    select: {
      ...DTO_SELECT,
      paymentAllocations: { select: { id: true, status: true, staleReason: true, amount: true } },
    },
  });
  if (!row) throw new PaperInvoiceError("not_found", 404);
  if (row.source !== PAPER_SOURCE) throw new PaperInvoiceError("not_paper", 409);
  return row;
}

export async function updatePaperInvoice(
  id: string,
  patch: PaperInvoicePatch,
  actor: AuditActor | null,
): Promise<{ invoice: PaperInvoiceDto; warnings: DuplicateWarning[] }> {
  const before = await loadPaperRow(id);
  const idno = patch.supplierIdno?.trim() || before.supplierIdno || "";
  const total = patch.totalAmount ?? num(before.totalAmount) ?? 0;
  const issueDate = patch.issueDate ? parseDay(patch.issueDate)! : before.issueDate ?? new Date();
  const vatMode: PaperVatMode = patch.vatMode ?? asVatMode(before.paperVatMode) ?? "amount";
  const typedVat = patch.vatAmount !== undefined ? patch.vatAmount : num(before.vatAmount);
  const vat = vatOrThrow(total, vatMode, typedVat);

  // Being paid (active maib order / confirmed links): amount, VAT and cash / card are fixed, and
  // the amount never goes below what is already paid. Checked before the duplicate guard.
  const lock = (await loadPaperLocks([id])).get(id) ?? { orderNumber: null, allocated: 0 };
  const c = (n: number | null | undefined) => Math.round((n ?? 0) * 100);
  const blocked = paperEditBlock({
    lock,
    before: { total: c(num(before.totalAmount)), vat: c(num(before.vatAmount)), exVat: c(num(before.totalExVat)) },
    after: { total: c(total), vat: c(vat.vatAmount), exVat: c(vat.totalExVat) },
    payment: patch.payment?.mode,
  });
  if (blocked) throw new PaperInvoiceError(blocked, 409);

  let seria = before.seria;
  let number = before.number;
  let renumber: { seria: string; number: string; kind: "standard" | "free" } | null = null;
  if (patch.number !== undefined || idno !== before.supplierIdno) {
    const parsed = numberOrThrow(patch.number ?? paperDocument(before.seria, before.number));
    if (documentKey(parsed.seria, parsed.number) !== documentKey(before.seria, before.number) || idno !== before.supplierIdno) {
      renumber = parsed;
    }
  }

  const warnings = await findPaperDuplicates({
    supplierIdno: idno,
    seria: renumber?.seria ?? seria,
    number: renumber?.number ?? number,
    totalAmount: total,
    issueDate,
    excludeId: id,
  });
  const changedKey =
    renumber !== null ||
    idno !== before.supplierIdno ||
    Math.round(total * 100) !== Math.round((num(before.totalAmount) ?? 0) * 100) ||
    issueDate.getTime() !== before.issueDate?.getTime();
  if (changedKey && warnings.length > 0 && !patch.force) throw new PaperInvoiceError("duplicate", 409, warnings);
  if (renumber) {
    seria = renumber.seria;
    number = await uniqueNumber(renumber.seria, renumber.number, renumber.kind, idno, id, patch.force === true);
  }
  if (patch.photoKeys) await assertPhotosStored(patch.photoKeys, before.paperPhotoKeys);

  const live = before.paymentAllocations.filter((a) => a.status === "confirmed" && !a.staleReason);
  const now = new Date();
  const data: Prisma.PurchaseInvoiceUncheckedUpdateInput = {
    seria,
    number,
    supplierIdno: idno,
    supplierName: patch.supplierName?.trim() || before.supplierName,
    issueDate,
    deliveryDate: issueDate,
    totalAmount: dec(total),
    vatAmount: dec(vat.vatAmount),
    totalExVat: dec(vat.totalExVat),
    paperVatMode: vatMode,
    paperNote: patch.note !== undefined ? patch.note?.trim() || null : before.paperNote,
    paperPhotoKeys: patch.photoKeys ?? before.paperPhotoKeys,
  };
  if (patch.payment) {
    const was = paperPaymentModeOf(before);
    // A link appearing after the lock read is caught here too.
    if (patch.payment.mode !== "unpaid" && live.length > 0) throw new PaperInvoiceError("linked_payment_mode", 409);
    const samePayment =
      was === patch.payment.mode &&
      (patch.payment.mode !== "cash" || patch.payment.source === before.cashSource) &&
      !("paidAt" in patch.payment && patch.payment.paidAt);
    if (!samePayment) Object.assign(data, paymentData(patch.payment, issueDate, actor, now));
  }

  let after: DtoRow;
  try {
    after = await prisma.$transaction(async (db) => {
      const updated = await db.purchaseInvoice.update({ where: { id }, data, select: DTO_SELECT });
      if (patch.payment && patch.payment.mode !== "unpaid") {
        // Paid on the spot: open suggestions to bank payments make no sense any more.
        await db.supplierPaymentAllocation.deleteMany({ where: { purchaseInvoiceId: id, status: "suggested" } });
      }
      return updated;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new PaperInvoiceError("number_taken", 409);
    }
    throw error;
  }
  const b = toPaperInvoiceDto(before);
  const a: PaperInvoiceDto = { ...toPaperInvoiceDto(after), lock: isLockEmpty(lock) ? null : lock };
  const changed: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of ["document", "supplierIdno", "supplierName", "issueDate", "totalAmount", "vatAmount", "vatMode", "note", "paymentMode", "cashSource", "paidAt"] as const) {
    if (JSON.stringify(b[k]) !== JSON.stringify(a[k])) changed[k] = { from: b[k], to: a[k] };
  }
  if (JSON.stringify(b.photoKeys) !== JSON.stringify(a.photoKeys)) changed.photos = { from: b.photoKeys.length, to: a.photoKeys.length };
  await writeAudit(actor, {
    action: "paper_invoice_update",
    entityType: "purchase_invoice",
    entityId: id,
    counterpartyIdno: a.supplierIdno,
    amount: a.totalAmount,
    details: { document: a.document, changed },
  });
  return { invoice: a, warnings };
}

const isLockEmpty = (l: PaperInvoiceLock): boolean => l.orderNumber === null && Math.round(l.allocated * 100) <= 0;

// ── Delete / confirm ────────────────────────────────────────────────────────

export async function deletePaperInvoice(id: string, actor: AuditActor | null): Promise<void> {
  const row = await loadPaperRow(id);
  if (row.paymentAllocations.some((a) => a.status === "confirmed")) throw new PaperInvoiceError("has_payments", 409);
  const inOrder = await prisma.supplierPaymentOrderInvoice.count({ where: { purchaseInvoiceId: id } });
  if (inOrder > 0) throw new PaperInvoiceError("in_payment_order", 409);
  await prisma.$transaction(async (db) => {
    // Suggested / rejected links go with it (cascade); a confirmed one appearing meanwhile blocks.
    const res = await db.purchaseInvoice.deleteMany({
      where: { id, source: PAPER_SOURCE, paymentAllocations: { none: { status: "confirmed" } } },
    });
    if (res.count === 0) throw new PaperInvoiceError("has_payments", 409);
  });
  await writeAudit(actor, {
    action: "paper_invoice_delete",
    entityType: "purchase_invoice",
    entityId: id,
    counterpartyIdno: row.supplierIdno,
    amount: num(row.totalAmount),
    details: auditDetails(row, { photoKeys: row.paperPhotoKeys }),
  });
}

/** «Верно»: a super admin checked a bot-entered invoice. */
export async function confirmPaperInvoice(id: string, actor: AuditActor | null): Promise<PaperInvoiceDto> {
  const row = await loadPaperRow(id);
  if (row.reviewedAt) return toPaperInvoiceDto(row);
  const now = new Date();
  const after = await prisma.purchaseInvoice.update({
    where: { id },
    data: { reviewedAt: now, reviewedById: actor?.id ?? null, reviewedByName: actor?.name ?? null },
    select: DTO_SELECT,
  });
  await writeAudit(actor, {
    action: "paper_invoice_confirm",
    entityType: "purchase_invoice",
    entityId: id,
    counterpartyIdno: row.supplierIdno,
    amount: num(row.totalAmount),
    details: auditDetails(after, { enteredByName: row.enteredByName }),
  });
  return toPaperInvoiceDto(after);
}

// ── Photos ──────────────────────────────────────────────────────────────────

/**
 * Stores one photo / scan on the server side (multipart API, future bot) and returns its
 * key under `paper-invoices/<idno>/`. The admin form uploads straight to storage instead
 * (presigned PUT, no body size limit) and passes the keys.
 */
export async function storePaperInvoicePhoto(input: {
  idno: string;
  fileName: string;
  contentType: string | null;
  data: Buffer;
}): Promise<string> {
  const type = paperPhotoContentType(input.fileName, input.contentType);
  if (!type) throw new PaperInvoiceError("photo_type", 415);
  if (input.data.byteLength === 0 || input.data.byteLength > PAPER_MAX_PHOTO_BYTES) throw new PaperInvoiceError("photo_size", 413);
  const key = buildPaperPhotoKey(input.idno, input.fileName, type, Date.now(), nanoid(8));
  if (isLocalObjectStorage()) await saveLocalFile(key, input.data);
  else await putObjectBuffer(key, input.data, type);
  return key;
}

/**
 * Photos already in storage (e.g. a «🛒 Купил» note's receipt) as keys a paper invoice of `idno`
 * may use: those already under `paper-invoices/<idno>/` are kept, any other is copied there on the
 * server (nothing is downloaded by the browser). A file that is gone or of another type is skipped.
 */
export async function photosForPaperInvoice(idno: string, keys: readonly string[]): Promise<string[]> {
  const safeIdno = idno.replace(/[^0-9A-Za-z]/g, "").slice(0, 20) || "unknown";
  const own = `${PAPER_PHOTO_PREFIX}${safeIdno}/`;
  const out: string[] = [];
  for (const key of [...new Set(keys)].slice(0, PAPER_MAX_PHOTOS)) {
    if (isPaperPhotoKey(key) && key.startsWith(own)) {
      out.push(key);
      continue;
    }
    const name = key.split("/").pop() ?? "";
    const type = paperPhotoContentType(name, null);
    if (!type || !isSafeKeyPath(key)) continue;
    const dest = buildPaperPhotoKey(idno, name.replace(/^\d{10,16}-[A-Za-z0-9_-]{8}-/, ""), type, Date.now(), nanoid(8));
    try {
      if (isLocalObjectStorage()) {
        const data = await readLocalFile(key);
        if (!data) continue;
        await saveLocalFile(dest, data);
      } else if (!(await copyObject(key, dest))) {
        continue;
      }
      out.push(dest);
    } catch (error) {
      console.error("paper invoice photo copy:", error);
    }
  }
  return out;
}

// ── Supplier picker ─────────────────────────────────────────────────────────

export interface KnownSupplier {
  idno: string;
  name: string;
}

/** Known suppliers (invoices + our bank transfers) by IDNO / name fragment, for the global form. */
export async function searchKnownSuppliers(q: string, limit = 20): Promise<KnownSupplier[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const byIdno = /^\d+$/.test(term);
  const [invoices, debits] = await Promise.all([
    prisma.purchaseInvoice.findMany({
      where: {
        supplierIdno: byIdno ? { startsWith: term } : { not: null },
        ...(byIdno ? {} : { supplierName: { contains: term, mode: "insensitive" as const } }),
      },
      distinct: ["supplierIdno"],
      orderBy: [{ supplierIdno: "asc" }, { issueDate: "desc" }],
      select: { supplierIdno: true, supplierName: true },
      take: limit,
    }),
    prisma.bankTransaction.findMany({
      where: {
        direction: "DEBIT",
        counterpartyIdno: byIdno ? { startsWith: term } : { not: null },
        ...(byIdno ? {} : { counterpartyName: { contains: term, mode: "insensitive" as const } }),
      },
      distinct: ["counterpartyIdno"],
      select: { counterpartyIdno: true, counterpartyName: true },
      take: limit,
    }),
  ]);
  const out = new Map<string, string>();
  for (const r of invoices) if (r.supplierIdno && r.supplierName) out.set(r.supplierIdno, r.supplierName.trim());
  for (const r of debits) {
    if (r.counterpartyIdno && r.counterpartyName && !out.has(r.counterpartyIdno)) out.set(r.counterpartyIdno, r.counterpartyName.trim());
  }
  return [...out].map(([idno, name]) => ({ idno, name })).slice(0, limit);
}

/** Supplier name for an IDNO (newest invoice, else bank transfer), for the card button. */
export async function knownSupplierName(idno: string): Promise<string | null> {
  const inv = await prisma.purchaseInvoice.findFirst({
    where: { supplierIdno: idno, supplierName: { not: null } },
    orderBy: { issueDate: "desc" },
    select: { supplierName: true },
  });
  if (inv?.supplierName) return inv.supplierName.trim();
  const tx = await prisma.bankTransaction.findFirst({
    where: { counterpartyIdno: idno, counterpartyName: { not: null } },
    orderBy: { bookingDate: "desc" },
    select: { counterpartyName: true },
  });
  return tx?.counterpartyName?.trim() ?? null;
}
