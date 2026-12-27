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
import { runInvoiceAsks, type AskNote, type AskRepo, type AskRow, type AskRunResult } from "./asks";
import { isTgPaySource, type TgData } from "./types";

const SETTINGS_ID = "default";
/** Candidates read per run (oldest first); the cap of questions is far below. */
const CANDIDATE_LIMIT = 200;

const num = (d: Prisma.Decimal | null | undefined): number | null => (d == null ? null : Number(d));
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
  async candidateInvoices(since) {
    const rows = await prisma.purchaseInvoice.findMany({
      where: {
        createdAt: { gte: since },
        source: { not: PAPER_SOURCE },
        historical: false,
        detailsFetchedAt: { not: null },
        supplierIdno: { not: null },
        totalAmount: { gt: 0 },
        eFacturaStatus: { in: [...PURCHASE_BALANCE_STATUSES] },
        cashPaidAt: null,
        receiptSettledAt: null,
        transferRequestedAt: null,
        paymentAllocations: { none: { status: "confirmed", staleReason: null } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, seria: true, number: true, supplierIdno: true, supplierName: true, totalAmount: true, issueDate: true },
      take: CANDIDATE_LIMIT,
    });
    return rows.map((r) => ({
      id: r.id,
      supplierIdno: r.supplierIdno!,
      supplierName: r.supplierName?.trim() || null,
      document: purchaseDocument(r.seria, r.number),
      amount: num(r.totalAmount),
      issueDate: r.issueDate ? dayKeyOf(r.issueDate) : null,
    }));
  },
  async mutedIdnos() {
    const rows = await prisma.telegramBookSupplierMute.findMany({ select: { supplierIdno: true } });
    return new Set(rows.map((r) => r.supplierIdno));
  },
  async askedInvoiceIds(ids) {
    if (ids.length === 0) return new Set();
    const rows = await prisma.telegramBookEntry.findMany({ where: { askInvoiceId: { in: ids } }, select: { askInvoiceId: true } });
    return new Set(rows.map((r) => r.askInvoiceId!).filter(Boolean));
  },
  async reportedInvoiceIds(ids) {
    if (ids.length === 0) return new Set();
    // A purchase already reported in the bot for one of these invoices (waiting for «Верно» or done).
    const rows = await prisma.telegramBookEntry.findMany({
      where: {
        kind: "purchase_paid",
        status: { in: ["pending", "processing", "confirmed"] },
        OR: ids.map((id) => ({ data: { path: ["purchaseInvoiceId"], equals: id } })),
      },
      select: { data: true },
    });
    return new Set(rows.map((r) => asData(r.data).purchaseInvoiceId).filter((v): v is string => !!v));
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
    if (!r) return null;
    const row: AskRow = { id: r.id, status: r.status, step: r.step, chatId: r.chatId, messageId: r.messageId, data: asData(r.data) };
    return row;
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
    await prisma.telegramBookEntry.updateMany({
      where: { telegramUserId: input.telegramUserId, chatId: input.chatId, status: "draft" },
      data: { status: "cancelled" },
    });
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
    return row.id;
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
