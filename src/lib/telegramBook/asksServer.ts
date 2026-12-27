/**
 * Bot questions about new purchase invoices — Prisma side (`AskRepo`) and the hook the nightly
 * purchases job calls after its sync (`askAboutNewPurchaseInvoices`: never throws, logs instead).
 * The logic itself is `asks.ts`.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { purchaseDocument } from "@/lib/purchasing/purchaseDocument";
import { PAPER_SOURCE } from "@/lib/purchasing/paperInvoiceCore";
import { PURCHASE_BALANCE_STATUSES } from "@/lib/settlements/load";
import { dayKeyOf } from "@/lib/shop/report/period";
import { bookAdminOrigin, bookBotToken } from "./config";
import { createBookClient } from "./client";
import { ACTIVE_ORDER_STATUSES } from "@/lib/bookkeeping/supplierPayments";
import { runInvoiceAsks, type AskInvoice, type AskNote, type AskRepo, type AskRow, type AskRunResult, type ClosedDraft } from "./asks";
import { isTgPaySource, type TgData } from "./types";

const SETTINGS_ID = "default";

interface CandidateRow {
  id: string;
  seria: string;
  number: string;
  supplier_idno: string;
  supplier_name: string | null;
  total_amount: Prisma.Decimal | string | number | null;
  issue_date: Date | null;
  /** All rows that pass the filters (window function). */
  total: bigint | number;
}

/**
 * Invoices to ask about, oldest first: live e-Factura purchase invoices first seen since the
 * feature start, unpaid (no cash / receipt mark, no confirmed payment link, no transfer mark), not
 * in an active maib payment order, never asked, supplier not muted, not reported in the bot
 * (a purchase entry pending / processing / confirmed for it). `total` = all that match.
 */
export function candidateSql(since: Date, limit: number): Prisma.Sql {
  const statuses = [...PURCHASE_BALANCE_STATUSES];
  const orderStatuses = [...ACTIVE_ORDER_STATUSES];
  return Prisma.sql`
    SELECT pi.id, pi.seria, pi.number, pi.supplier_idno, pi.supplier_name, pi.total_amount, pi.issue_date,
           COUNT(*) OVER () AS total
    FROM purchase_invoices pi
    WHERE pi.created_at >= ${since}
      AND pi.source <> ${PAPER_SOURCE}
      AND pi.historical = false
      AND pi.details_fetched_at IS NOT NULL
      AND pi.supplier_idno IS NOT NULL
      AND pi.total_amount > 0
      AND pi.efactura_status IN (${Prisma.join(statuses)})
      AND pi.cash_paid_at IS NULL
      AND pi.receipt_settled_at IS NULL
      AND pi.transfer_requested_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM supplier_payment_allocations a
        WHERE a.purchase_invoice_id = pi.id AND a.status = 'confirmed' AND a.stale_reason IS NULL)
      AND NOT EXISTS (
        SELECT 1 FROM supplier_payment_order_invoices oi JOIN supplier_payment_orders o ON o.id = oi.order_id
        WHERE oi.purchase_invoice_id = pi.id AND o.status IN (${Prisma.join(orderStatuses)}))
      AND NOT EXISTS (SELECT 1 FROM telegram_book_entries q WHERE q.ask_invoice_id = pi.id)
      AND NOT EXISTS (SELECT 1 FROM telegram_book_supplier_mutes m WHERE m.supplier_idno = pi.supplier_idno)
      AND NOT EXISTS (
        SELECT 1 FROM telegram_book_entries r
        WHERE r.kind = 'purchase_paid' AND r.status IN ('pending', 'processing', 'confirmed')
          AND r.data ->> 'purchaseInvoiceId' = pi.id)
    ORDER BY pi.created_at ASC, pi.id ASC
    LIMIT ${Math.max(1, Math.floor(limit))}`;
}

function toAskRow(r: { id: string; status: string; step: string; chatId: string; messageId: number | null; data: Prisma.JsonValue; updatedAt: Date }): AskRow {
  return { id: r.id, status: r.status, step: r.step, chatId: r.chatId, messageId: r.messageId, data: asData(r.data), updatedAt: r.updatedAt };
}

const asData = (v: Prisma.JsonValue): TgData => (v && typeof v === "object" && !Array.isArray(v) ? (v as TgData) : {});
/** JSON without `undefined` keys (a patch with `undefined` removes the key). */
const jsonData = (d: TgData): Prisma.InputJsonValue => JSON.parse(JSON.stringify(d)) as Prisma.InputJsonValue;

const BOT_USER_ID = "0";
const BOT_NAME = "бот";

function noteOf(r: { id: string; senderName: string; telegramUserId: string; data: Prisma.JsonValue; submittedAt: Date | null; createdAt: Date }): AskNote | null {
  const d = asData(r.data);
  if (!d.supplierIdno) return null;
  return {
    id: r.id,
    supplierIdno: d.supplierIdno,
    senderName: r.senderName,
    telegramUserId: r.telegramUserId,
    paySource: isTgPaySource(d.paySource) ? d.paySource : undefined,
    day: d.paidDay ?? dayKeyOf(r.submittedAt ?? r.createdAt),
  };
}

export const prismaAskRepo: AskRepo = {
  async asksSince(now) {
    const row = await prisma.accountingSettings.findUnique({ where: { id: SETTINGS_ID }, select: { telegramAsksSince: true } });
    if (row?.telegramAsksSince) return { since: row.telegramAsksSince, started: false };
    await prisma.accountingSettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, telegramAsksSince: now },
      update: { telegramAsksSince: now },
    });
    return { since: now, started: true };
  },
  async candidateInvoices(since, limit) {
    // Every exclusion is in the query (no window of «oldest N» that excluded rows could fill).
    const rows = await prisma.$queryRaw<CandidateRow[]>(candidateSql(since, limit));
    return {
      invoices: rows.map((r) => ({
        id: r.id,
        supplierIdno: r.supplier_idno,
        supplierName: r.supplier_name?.trim() || null,
        document: purchaseDocument(r.seria, r.number),
        amount: r.total_amount == null ? null : Number(r.total_amount),
        issueDate: r.issue_date ? dayKeyOf(r.issue_date) : null,
      })),
      total: rows.length ? Number(rows[0]!.total) : 0,
    };
  },
  async staleBuyerAsks(before) {
    const rows = await prisma.telegramBookEntry.findMany({
      where: { kind: "invoice_ask", status: "asking", step: "ask_buyer", updatedAt: { lt: before } },
      orderBy: { updatedAt: "asc" },
      take: 50,
    });
    return rows.map(toAskRow);
  },
  async waitingNotes(idnos) {
    if (idnos.length === 0) return [];
    const rows = await prisma.telegramBookEntry.findMany({
      where: { kind: "purchase_note", status: "waiting_invoice", OR: idnos.map((i) => ({ data: { path: ["supplierIdno"], equals: i } })) },
      orderBy: { submittedAt: "asc" },
      select: { id: true, senderName: true, telegramUserId: true, data: true, submittedAt: true, createdAt: true },
    });
    return rows.map(noteOf).filter((n): n is AskNote => n !== null);
  },
  async notesInOpenAsks() {
    const rows = await prisma.telegramBookEntry.findMany({ where: { kind: "invoice_ask", status: "asking" }, select: { data: true } });
    return new Set(rows.map((r) => asData(r.data).noteId).filter((v): v is string => !!v));
  },
  async createAsk({ chatId, invoice, noteId, text }) {
    try {
      const row = await prisma.telegramBookEntry.create({
        data: {
          kind: "invoice_ask",
          status: "asking",
          step: noteId ? "ask" : "ask_generic",
          telegramUserId: BOT_USER_ID,
          senderName: BOT_NAME,
          chatId,
          askInvoiceId: invoice.id,
          submittedAt: new Date(),
          data: jsonData({
            purchaseInvoiceId: invoice.id,
            supplierIdno: invoice.supplierIdno,
            supplierName: invoice.supplierName ?? undefined,
            invoiceNumber: invoice.document,
            amount: invoice.amount ?? undefined,
            issueDate: invoice.issueDate ?? undefined,
            noteId: noteId ?? undefined,
            askText: text,
          }),
        },
        select: { id: true },
      });
      return row.id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
      throw error;
    }
  },
  async setAskMessage(id, messageId) {
    await prisma.telegramBookEntry.update({ where: { id }, data: { messageId } });
  },
  async dropAsk(id) {
    await prisma.telegramBookEntry.deleteMany({ where: { id, kind: "invoice_ask" } });
  },
  async findAsk(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const r = await prisma.telegramBookEntry.findFirst({ where: { id, kind: "invoice_ask" } });
    return r ? toAskRow(r) : null;
  },
  async claimAsk(id, fromSteps, patch) {
    const r = await prisma.telegramBookEntry.findFirst({ where: { id, kind: "invoice_ask" }, select: { data: true, status: true } });
    if (!r) return false;
    // From «done» only to reopen (a lost race with the admin page); otherwise only open questions move.
    const fromStatus = fromSteps.includes("done") ? r.status : "asking";
    const res = await prisma.telegramBookEntry.updateMany({
      where: { id, status: fromStatus, step: { in: fromSteps } },
      data: {
        step: patch.step,
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.data ? { data: jsonData({ ...asData(r.data), ...patch.data }) } : {}),
      },
    });
    return res.count > 0;
  },
  async findNote(noteId) {
    const r = await prisma.telegramBookEntry.findFirst({
      where: { id: noteId, kind: { in: ["purchase_note", "purchase_paid"] } },
      select: { id: true, senderName: true, telegramUserId: true, data: true, submittedAt: true, createdAt: true, status: true },
    });
    const n = r ? noteOf(r) : null;
    return n && r ? { ...n, status: r.status } : null;
  },
  async noteToPurchase(noteId, patch, at) {
    const r = await prisma.telegramBookEntry.findFirst({ where: { id: noteId, kind: "purchase_note", status: "waiting_invoice" } });
    if (!r) return false;
    const res = await prisma.telegramBookEntry.updateMany({
      where: { id: noteId, kind: "purchase_note", status: "waiting_invoice" },
      data: {
        kind: "purchase_paid",
        status: "pending",
        data: jsonData({ ...asData(r.data), ...patch }),
        submittedAt: r.submittedAt ?? at,
      },
    });
    return res.count > 0;
  },
  async createPendingPurchase(input, at) {
    const row = await prisma.telegramBookEntry.create({
      data: {
        kind: "purchase_paid",
        status: "pending",
        step: "summary",
        telegramUserId: input.telegramUserId,
        senderName: input.senderName,
        chatId: input.chatId,
        data: jsonData(input.data),
        submittedAt: at,
      },
      select: { id: true },
    });
    return row.id;
  },
  async createPurchaseDraft(input) {
    const open = await prisma.telegramBookEntry.findMany({
      where: { telegramUserId: input.telegramUserId, chatId: input.chatId, status: "draft" },
      select: { id: true, data: true },
    });
    const closed: ClosedDraft[] = [];
    if (open.length > 0) {
      const res = await prisma.telegramBookEntry.updateMany({
        where: { id: { in: open.map((o) => o.id) }, status: "draft" },
        data: { status: "cancelled" },
      });
      if (res.count > 0) for (const o of open) closed.push({ id: o.id, askId: asData(o.data).askId ?? null });
    }
    const row = await prisma.telegramBookEntry.create({
      data: {
        kind: "purchase_paid",
        status: "draft",
        step: "b_photo",
        telegramUserId: input.telegramUserId,
        senderName: input.senderName,
        chatId: input.chatId,
        data: jsonData(input.data),
      },
      select: { id: true },
    });
    return { id: row.id, closed };
  },
  async mute({ idno, name, mode, byName }) {
    await prisma.telegramBookSupplierMute.upsert({
      where: { supplierIdno: idno },
      create: { supplierIdno: idno, supplierName: name, mode, createdByName: byName },
      update: { mode, createdByName: byName, ...(name ? { supplierName: name } : {}) },
    });
  },
};

/**
 * «Ждут вопроса» on the admin page: invoices the bot will ask about on its next runs (the same
 * selection as the run, read-only; nothing before the feature start). Up to `limit` + the count.
 */
export async function loadWaitingAskInvoices(limit = 20): Promise<{ total: number; invoices: AskInvoice[] }> {
  const row = await prisma.accountingSettings.findUnique({ where: { id: SETTINGS_ID }, select: { telegramAsksSince: true } });
  if (!row?.telegramAsksSince) return { total: 0, invoices: [] };
  return prismaAskRepo.candidateInvoices(row.telegramAsksSince, limit);
}

/**
 * Hook of the nightly purchases job: asks in the staff group about the invoices it just saved.
 * Never throws (a failure is logged; the job result stays as it was).
 */
export async function askAboutNewPurchaseInvoices(shouldStop: () => boolean): Promise<AskRunResult | { error: string }> {
  try {
    const token = bookBotToken();
    return await runInvoiceAsks({
      env: process.env,
      repo: prismaAskRepo,
      client: token ? createBookClient({ token }) : null,
      shouldStop,
      adminUrl: `${bookAdminOrigin()}/admin/bookkeeping/documents/telegram`,
    });
  } catch (error) {
    console.error("[telegram-book] questions about new invoices failed:", error);
    return { error: error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200) };
  }
}
