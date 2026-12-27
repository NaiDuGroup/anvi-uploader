/**
 * Bookkeeping bot — Prisma side: the webhook repo, the conversation lookups, photo storage
 * and the admin list. The conversation itself is `flow.ts`, the webhook `handler.ts`,
 * «Верно» / «Отклонить» `confirm.ts`.
 */
import { Prisma, type TelegramBookEntry } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { searchKnownSuppliers, knownSupplierName, storePaperInvoicePhoto } from "@/lib/purchasing/paperInvoices";
import { purchaseDocument } from "@/lib/purchasing/purchaseDocument";
import { PURCHASE_BALANCE_STATUSES } from "@/lib/settlements/load";
import { openFiscalInvoiceWhere, storeReceiptPhoto } from "@/lib/reconciliation/posSettleDb";
import { dayKeyOf } from "@/lib/shop/report/period";
import type { FiscalPick, FlowEntry, FlowLookups, PurchasePick, Step } from "./flow";
import type { BookRepo, PhotoTarget, StoredEntry } from "./handler";
import { isTgKind, TG_STATUSES, type TgData, type TgEntryDto, type TgStatus } from "./types";

const num = (d: Prisma.Decimal | null | undefined): number | null => (d == null ? null : Number(d));

function asData(v: Prisma.JsonValue): TgData {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as TgData) : {};
}

/** JSON without `undefined` keys. */
function jsonData(d: TgData): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(d)) as Prisma.InputJsonValue;
}

type EntryRow = TelegramBookEntry;

function toStored(r: EntryRow): StoredEntry {
  return {
    id: r.id,
    kind: isTgKind(r.kind) ? r.kind : null,
    status: r.status === "cancelled" ? "cancelled" : "draft",
    step: r.step as Step,
    data: asData(r.data),
    fileIds: r.fileIds,
    telegramUserId: r.telegramUserId,
    senderName: r.senderName,
    chatId: r.chatId,
    updatedAt: r.updatedAt,
  };
}

const flowFields = (e: FlowEntry) => ({
  kind: e.kind,
  status: e.status,
  step: e.step,
  data: jsonData(e.data),
  fileIds: e.fileIds,
});

export const prismaBookRepo: BookRepo = {
  async claimUpdate(updateId) {
    try {
      await prisma.telegramBookUpdate.create({ data: { updateId: BigInt(updateId) } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
      throw error;
    }
  },
  async pruneUpdates(before) {
    await prisma.telegramBookUpdate.deleteMany({ where: { createdAt: { lt: before } } });
  },
  async findOpenDraft(telegramUserId, chatId) {
    const row = await prisma.telegramBookEntry.findFirst({
      where: { telegramUserId, chatId, status: "draft" },
      orderBy: { updatedAt: "desc" },
    });
    return row ? toStored(row) : null;
  },
  async createEntry(e) {
    // One open draft per sender in a chat: an older one (should not exist) is closed first.
    // His draft in another chat (private vs the group) stays as it is.
    await prisma.telegramBookEntry.updateMany({
      where: { telegramUserId: e.telegramUserId, chatId: e.chatId, status: "draft" },
      data: { status: "cancelled" },
    });
    const row = await prisma.telegramBookEntry.create({
      data: { ...flowFields(e), telegramUserId: e.telegramUserId, senderName: e.senderName, chatId: e.chatId },
    });
    return toStored(row);
  },
  async saveEntry(id, e) {
    await prisma.telegramBookEntry.update({ where: { id }, data: flowFields(e) });
  },
  async submitEntry(id, photoKeys, at) {
    await prisma.telegramBookEntry.update({
      where: { id },
      data: { status: "pending", step: "summary", photoKeys, submittedAt: at, error: null },
    });
  },
};

// ── Lookups ─────────────────────────────────────────────────────────────────

const FISCAL_SELECT = {
  id: true,
  seria: true,
  number: true,
  buyerName: true,
  buyerIdno: true,
  totalAmount: true,
} satisfies Prisma.FiscalInvoiceSelect;

function fiscalPick(r: Prisma.FiscalInvoiceGetPayload<{ select: typeof FISCAL_SELECT }>): FiscalPick {
  return {
    id: r.id,
    document: `${r.seria}${r.number}`,
    buyerName: r.buyerName?.trim() || null,
    buyerIdno: r.buyerIdno,
    amount: num(r.totalAmount),
  };
}

/** Number fragment («EBN000123», «000123», «123»), buyer name or IDNO → search condition. */
export function fiscalSearchWhere(q: string): Prisma.FiscalInvoiceWhereInput {
  const compact = q.toUpperCase().replace(/[\s\-_.№]+/g, "");
  const sn = /^([A-Z]{2,4})(\d+)$/.exec(compact);
  if (sn) return { seria: sn[1], number: { contains: sn[2] } };
  if (/^\d{3,}$/.test(compact)) {
    return { OR: [{ number: { contains: compact } }, { buyerIdno: { startsWith: compact } }] };
  }
  return { buyerName: { contains: q.trim(), mode: "insensitive" } };
}

const UNPAID_PURCHASE_WHERE: Prisma.PurchaseInvoiceWhereInput = {
  cashPaidAt: null,
  receiptSettledAt: null,
  eFacturaStatus: { in: [...PURCHASE_BALANCE_STATUSES] },
  totalAmount: { gt: 0 },
  paymentAllocations: { none: { status: "confirmed", staleReason: null } },
};

const PURCHASE_SELECT = {
  id: true,
  seria: true,
  number: true,
  supplierIdno: true,
  issueDate: true,
  totalAmount: true,
} satisfies Prisma.PurchaseInvoiceSelect;

function purchasePick(r: Prisma.PurchaseInvoiceGetPayload<{ select: typeof PURCHASE_SELECT }>): PurchasePick {
  return {
    id: r.id,
    document: purchaseDocument(r.seria, r.number),
    supplierIdno: r.supplierIdno,
    issueDate: r.issueDate ? dayKeyOf(r.issueDate) : null,
    amount: num(r.totalAmount),
  };
}

const UUID_RE = /^[0-9a-f-]{36}$/i;

export const prismaBookLookups: FlowLookups = {
  async searchSuppliers(q) {
    return searchKnownSuppliers(q, 6);
  },
  async supplierName(idno) {
    return knownSupplierName(idno);
  },
  async searchOpenFiscalInvoices(q) {
    const rows = await prisma.fiscalInvoice.findMany({
      where: { AND: [openFiscalInvoiceWhere(), fiscalSearchWhere(q), { totalAmount: { gt: 0 } }] },
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      select: FISCAL_SELECT,
      take: 6,
    });
    return rows.map(fiscalPick);
  },
  async openFiscalInvoice(id) {
    if (!UUID_RE.test(id)) return null;
    const row = await prisma.fiscalInvoice.findFirst({ where: { id, ...openFiscalInvoiceWhere() }, select: FISCAL_SELECT });
    return row ? fiscalPick(row) : null;
  },
  async openPurchaseInvoices(idno) {
    const rows = await prisma.purchaseInvoice.findMany({
      where: { supplierIdno: idno, ...UNPAID_PURCHASE_WHERE },
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      select: PURCHASE_SELECT,
      take: 6,
    });
    return rows.map(purchasePick);
  },
  async openPurchaseInvoice(id) {
    if (!UUID_RE.test(id)) return null;
    const row = await prisma.purchaseInvoice.findFirst({ where: { id, ...UNPAID_PURCHASE_WHERE }, select: PURCHASE_SELECT });
    return row ? purchasePick(row) : null;
  },
};

export async function storeBookPhoto(
  target: PhotoTarget,
  idno: string,
  fileName: string,
  contentType: string,
  data: Buffer,
): Promise<string> {
  if (target === "receipt") return storeReceiptPhoto({ idno, fileName, contentType, data });
  return storePaperInvoicePhoto({ idno, fileName, contentType, data });
}

// ── Admin list ──────────────────────────────────────────────────────────────

const asStatus = (s: string): TgStatus => ((TG_STATUSES as readonly string[]).includes(s) ? (s as TgStatus) : "pending");

export function toEntryDto(r: EntryRow): TgEntryDto {
  const data = asData(r.data);
  // Internal conversation fields stay on the server.
  delete data.mediaGroupId;
  return {
    id: r.id,
    kind: isTgKind(r.kind) ? r.kind : null,
    status: asStatus(r.status),
    senderName: r.senderName,
    telegramUserId: r.telegramUserId,
    createdAt: r.createdAt.toISOString(),
    submittedAt: r.submittedAt?.toISOString() ?? null,
    data,
    photoKeys: r.photoKeys,
    resultRef: r.resultRef,
    error: r.error,
    reviewedByName: r.reviewedByName,
    reviewedAt: r.reviewedAt?.toISOString() ?? null,
    rejectReason: r.rejectReason,
  };
}

/** Waiting for «Верно» (oldest first) + the last 50 checked / turned down. */
export async function listBookEntries(): Promise<{ pending: TgEntryDto[]; checked: TgEntryDto[] }> {
  const [pending, checked] = await Promise.all([
    prisma.telegramBookEntry.findMany({
      where: { status: { in: ["pending", "processing"] } },
      orderBy: { submittedAt: "asc" },
      take: 200,
    }),
    prisma.telegramBookEntry.findMany({
      where: { status: { in: ["confirmed", "rejected"] } },
      orderBy: { reviewedAt: "desc" },
      take: 50,
    }),
  ]);
  return { pending: pending.map(toEntryDto), checked: checked.map(toEntryDto) };
}

export function countPendingBookEntries(): Promise<number> {
  return prisma.telegramBookEntry.count({ where: { status: { in: ["pending", "processing"] } } });
}
