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
import { activeOrdersOf } from "./paymentOrders";
import { loadBankPaidHints } from "./bankPaidHint";
import { loadWaitingAskInvoices } from "./asksServer";
import { isStaleProcessing, isTgKind, TG_STATUSES, type TgData, type TgEntryDto, type TgMuteDto, type TgMuteMode, type TgStatus, type TgWaitingAsk } from "./types";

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
  async submitEntry(id, photoKeys, at, status = "pending") {
    await prisma.telegramBookEntry.update({
      where: { id },
      data: { status, step: "summary", photoKeys, submittedAt: at, error: null },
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
  issueDate: true,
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

/** Picks + «похоже, уже оплачена по банку» (an unlinked transfer of the buyer, `bankPaidHint.ts`). */
async function withBankHints(rows: Array<Prisma.FiscalInvoiceGetPayload<{ select: typeof FISCAL_SELECT }>>): Promise<FiscalPick[]> {
  const hints = await loadBankPaidHints(
    rows.map((r) => ({ id: r.id, buyerIdno: r.buyerIdno, amount: num(r.totalAmount), issueDate: r.issueDate ? dayKeyOf(r.issueDate) : null })),
  );
  return rows.map((r) => {
    const h = hints.get(r.id);
    return { ...fiscalPick(r), ...(h ? { bankPaid: { amount: h.amount, day: h.day } } : {}) };
  });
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

/** Invoices offered as buttons; a few more are read because those in a maib payment order drop out. */
const OFFERED_INVOICES = 6;
const OVERFETCH = 30;

/** Unpaid invoices minus those a maib payment order is paying (`paymentOrders.ts`). */
async function withoutActiveOrders<T extends { id: string }>(rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows;
  const inOrder = await activeOrdersOf(rows.map((r) => r.id));
  return inOrder.size === 0 ? rows : rows.filter((r) => !inOrder.has(r.id));
}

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
const DAY_MS = 86_400_000;
/** «🛒 Купил»: top suppliers by invoices of the last 90 days; invoices offered from the last 14 days. */
export const TOP_SUPPLIER_DAYS = 90;
export const TOP_SUPPLIER_COUNT = 8;
export const RECENT_INVOICE_DAYS = 14;

/** Top suppliers by the number of live purchase invoices since `since` (muted «не покупка» left out). */
export async function loadTopSuppliers(now: Date = new Date()): Promise<Array<{ idno: string; name: string }>> {
  const since = new Date(now.getTime() - TOP_SUPPLIER_DAYS * DAY_MS);
  const [groups, mutes] = await Promise.all([
    prisma.purchaseInvoice.groupBy({
      by: ["supplierIdno"],
      where: { supplierIdno: { not: null }, issueDate: { gte: since }, eFacturaStatus: { in: [...PURCHASE_BALANCE_STATUSES] } },
      _count: { _all: true },
      orderBy: { _count: { supplierIdno: "desc" } },
      take: TOP_SUPPLIER_COUNT + 12,
    }),
    prisma.telegramBookSupplierMute.findMany({ where: { mode: "not_purchase" }, select: { supplierIdno: true } }),
  ]);
  const muted = new Set(mutes.map((m) => m.supplierIdno));
  const idnos = groups
    .map((g) => g.supplierIdno)
    .filter((idno): idno is string => !!idno && !muted.has(idno))
    .slice(0, TOP_SUPPLIER_COUNT);
  if (idnos.length === 0) return [];
  const named = await prisma.purchaseInvoice.findMany({
    where: { supplierIdno: { in: idnos }, supplierName: { not: null } },
    distinct: ["supplierIdno"],
    orderBy: [{ supplierIdno: "asc" }, { issueDate: "desc" }],
    select: { supplierIdno: true, supplierName: true },
  });
  const names = new Map(named.map((r) => [r.supplierIdno!, r.supplierName!.trim()]));
  return idnos.map((idno) => ({ idno, name: names.get(idno) || idno }));
}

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
    return withBankHints(rows);
  },
  async openFiscalInvoice(id) {
    if (!UUID_RE.test(id)) return null;
    const row = await prisma.fiscalInvoice.findFirst({ where: { id, ...openFiscalInvoiceWhere() }, select: FISCAL_SELECT });
    return row ? (await withBankHints([row]))[0]! : null;
  },
  async openPurchaseInvoices(idno) {
    const rows = await prisma.purchaseInvoice.findMany({
      where: { supplierIdno: idno, ...UNPAID_PURCHASE_WHERE },
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      select: PURCHASE_SELECT,
      take: OFFERED_INVOICES + OVERFETCH,
    });
    return (await withoutActiveOrders(rows)).slice(0, OFFERED_INVOICES).map(purchasePick);
  },
  async openPurchaseInvoice(id) {
    if (!UUID_RE.test(id)) return null;
    const row = await prisma.purchaseInvoice.findFirst({ where: { id, ...UNPAID_PURCHASE_WHERE }, select: PURCHASE_SELECT });
    if (!row || (await withoutActiveOrders([row])).length === 0) return null;
    return purchasePick(row);
  },
  async topSuppliers() {
    return loadTopSuppliers();
  },
  async recentPurchaseInvoices(idno) {
    const rows = await prisma.purchaseInvoice.findMany({
      where: {
        supplierIdno: idno,
        ...UNPAID_PURCHASE_WHERE,
        issueDate: { gte: new Date(Date.now() - RECENT_INVOICE_DAYS * DAY_MS) },
      },
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      select: PURCHASE_SELECT,
      take: OFFERED_INVOICES + OVERFETCH,
    });
    return (await withoutActiveOrders(rows)).slice(0, OFFERED_INVOICES).map(purchasePick);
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

export function toEntryDto(r: EntryRow, now: Date = new Date()): TgEntryDto {
  const data = asData(r.data);
  // A «Верно» cut off midway (crash): the owner may press it again (the paper invoice is reused).
  const stale = isStaleProcessing(r, now);
  // Internal conversation fields stay on the server.
  delete data.mediaGroupId;
  delete data.overflowAlbum;
  delete data.summaryMessageId;
  return {
    id: r.id,
    kind: isTgKind(r.kind) ? r.kind : null,
    status: stale ? "pending" : asStatus(r.status),
    ...(stale ? { staleProcessing: true } : {}),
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

function toMuteDto(r: { supplierIdno: string; supplierName: string | null; mode: string; createdByName: string | null; createdAt: Date }): TgMuteDto {
  return {
    supplierIdno: r.supplierIdno,
    supplierName: r.supplierName,
    mode: (r.mode === "always_transfer" ? "always_transfer" : "not_purchase") as TgMuteMode,
    createdByName: r.createdByName,
    createdAt: r.createdAt.toISOString(),
  };
}

/**
 * Waiting for «Верно» (oldest first) + the last 50 checked / turned down + (stage 2) the «🛒 Купил»
 * notes waiting for an invoice, the bot questions still open (last 20) and the muted suppliers.
 */
export async function listBookEntries(): Promise<{
  pending: TgEntryDto[];
  checked: TgEntryDto[];
  waiting: TgEntryDto[];
  asks: TgEntryDto[];
  mutes: TgMuteDto[];
  asksWaiting: { total: number; invoices: TgWaitingAsk[] };
}> {
  const [pending, checked, waiting, asks, mutes, asksWaiting] = await Promise.all([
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
    prisma.telegramBookEntry.findMany({
      where: { kind: "purchase_note", status: "waiting_invoice" },
      orderBy: { submittedAt: "desc" },
      take: 100,
    }),
    prisma.telegramBookEntry.findMany({
      where: { kind: "invoice_ask", status: "asking" },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.telegramBookSupplierMute.findMany({ orderBy: { createdAt: "desc" } }),
    loadWaitingAskInvoices(20).catch((error) => {
      console.error("[telegram-book] waiting questions not loaded:", error);
      return { total: 0, invoices: [] as TgWaitingAsk[] };
    }),
  ]);
  // Pending purchases of invoices a maib payment order is paying meanwhile: the card says so before «Верно».
  const pendingDtos = pending.map((r) => toEntryDto(r));
  const invoiceIds = pendingDtos.flatMap((e) =>
    e.kind === "purchase_paid" && !e.data.noInvoice && e.data.purchaseInvoiceId ? [e.data.purchaseInvoiceId] : [],
  );
  const orders = await activeOrdersOf(invoiceIds);
  for (const e of pendingDtos) {
    const o = e.kind === "purchase_paid" && e.data.purchaseInvoiceId ? orders.get(e.data.purchaseInvoiceId) : undefined;
    if (o) e.paymentOrder = o;
  }
  // «Клиент заплатил» on an invoice an unlinked bank transfer seems to pay: the card warns before «Верно».
  const clientPaid = pendingDtos.filter((e) => e.kind === "client_paid" && e.data.fiscalInvoiceId);
  if (clientPaid.length > 0) {
    const fiscal = await prisma.fiscalInvoice.findMany({
      where: { id: { in: clientPaid.map((e) => e.data.fiscalInvoiceId!) } },
      select: { id: true, buyerIdno: true, totalAmount: true, issueDate: true },
    });
    const hints = await loadBankPaidHints(
      fiscal.map((f) => ({ id: f.id, buyerIdno: f.buyerIdno, amount: num(f.totalAmount), issueDate: f.issueDate ? dayKeyOf(f.issueDate) : null })),
    );
    for (const e of clientPaid) {
      const h = hints.get(e.data.fiscalInvoiceId!);
      if (h) e.bankPaid = { amount: h.amount, day: h.day };
    }
  }
  return {
    pending: pendingDtos,
    checked: checked.map((r) => toEntryDto(r)),
    waiting: waiting.map((r) => toEntryDto(r)),
    asks: asks.map((r) => toEntryDto(r)),
    mutes: mutes.map(toMuteDto),
    asksWaiting,
  };
}

export function countPendingBookEntries(): Promise<number> {
  return prisma.telegramBookEntry.count({ where: { status: { in: ["pending", "processing"] } } });
}
