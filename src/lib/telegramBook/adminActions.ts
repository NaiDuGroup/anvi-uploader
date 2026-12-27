/**
 * «Из Telegram» stage-2 admin actions (super admin; the routes check the role):
 * - «Отменить» a «🛒 Купил» note waiting for its invoice / «Закрыть» a bot question;
 * - after «Внести бумажную накладную» for a note: the note becomes a pending purchase of that
 *   invoice (owner «Верно» applies how it was paid), or — when the paper invoice was entered as
 *   already paid — the note is closed with the invoice as its result;
 * - «Снова спрашивать» about a muted supplier.
 * Every action goes to «Журнал».
 */
import { prisma } from "@/lib/prisma";
import { writeAudit, type AuditActor } from "@/lib/settlements/audit";
import { PURCHASE_BALANCE_STATUSES } from "@/lib/settlements/load";
import { purchaseDocument } from "@/lib/purchasing/purchaseDocument";
import { photosForPaperInvoice } from "@/lib/purchasing/paperInvoices";
import { dayKeyOf } from "@/lib/shop/report/period";
import type { BookTelegramClient } from "./client";
import { ASK_TEXT } from "./asks";
import { BookConfirmError } from "./confirm";
import { toEntryDto } from "./server";
import type { TgData, TgEntryDto } from "./types";

const asData = (v: unknown): TgData => (v && typeof v === "object" && !Array.isArray(v) ? (v as TgData) : {});
const json = (d: TgData) => JSON.parse(JSON.stringify(d)) as object;

/** «Отменить» a note (waiting_invoice) / «Закрыть» a question (asking) → cancelled. */
export async function cancelBookEntry(
  id: string,
  owner: AuditActor,
  deps: { client?: Pick<BookTelegramClient, "editMessage"> | null } = {},
): Promise<TgEntryDto> {
  const row = await prisma.telegramBookEntry.findUnique({ where: { id } });
  const closable =
    row && ((row.kind === "purchase_note" && row.status === "waiting_invoice") || (row.kind === "invoice_ask" && row.status === "asking"));
  if (!row || !closable) throw new BookConfirmError("not_found", 404, "Запись уже закрыта или не найдена — обновите страницу");
  const res = await prisma.telegramBookEntry.updateMany({
    where: { id, status: row.status },
    data: { status: "cancelled", reviewedAt: new Date(), reviewedById: owner.id, reviewedByName: owner.name },
  });
  if (res.count === 0) throw new BookConfirmError("busy", 409, "Запись уже изменилась — обновите страницу");
  const d = asData(row.data);
  if (row.kind === "invoice_ask" && row.messageId && deps.client) {
    // Buttons off in the group, so nobody answers a closed question.
    try {
      await deps.client.editMessage(row.chatId, row.messageId, `${d.askText ?? ""}\n${ASK_TEXT.closed}`);
    } catch (error) {
      console.error("[telegram-book] question message not edited:", error);
    }
  }
  await writeAudit(owner, {
    action: "telegram_cancel",
    entityType: "telegram_book_entry",
    entityId: id,
    counterpartyIdno: d.supplierIdno ?? null,
    amount: d.amount ?? null,
    details: { channel: "telegram", kind: row.kind, sender: row.senderName },
  });
  const after = await prisma.telegramBookEntry.findUnique({ where: { id } });
  return toEntryDto(after!);
}

/** The note's paper invoice was entered on the admin page: link them. */
export async function linkNoteToInvoice(id: string, purchaseInvoiceId: string, owner: AuditActor): Promise<TgEntryDto> {
  const row = await prisma.telegramBookEntry.findUnique({ where: { id } });
  if (!row || row.kind !== "purchase_note" || row.status !== "waiting_invoice") {
    throw new BookConfirmError("not_found", 404, "Запись уже не ждёт фактуру — обновите страницу");
  }
  const d = asData(row.data);
  const inv = await prisma.purchaseInvoice.findUnique({
    where: { id: purchaseInvoiceId },
    select: {
      id: true,
      seria: true,
      number: true,
      supplierIdno: true,
      issueDate: true,
      totalAmount: true,
      eFacturaStatus: true,
      cashPaidAt: true,
      receiptSettledAt: true,
    },
  });
  if (!inv || inv.supplierIdno !== d.supplierIdno || !PURCHASE_BALANCE_STATUSES.includes(inv.eFacturaStatus)) {
    throw new BookConfirmError("not_found", 404, "Накладная не найдена");
  }
  const paidAlready = inv.cashPaidAt !== null || inv.receiptSettledAt !== null;
  const patch: TgData = {
    ...d,
    purchaseInvoiceId: inv.id,
    invoiceNumber: purchaseDocument(inv.seria, inv.number),
    issueDate: inv.issueDate ? dayKeyOf(inv.issueDate) : undefined,
    amount: inv.totalAmount == null ? undefined : Number(inv.totalAmount),
    noInvoiceYet: undefined,
  };
  const res = await prisma.telegramBookEntry.updateMany({
    where: { id, status: "waiting_invoice" },
    data: paidAlready
      ? // Entered as paid in the form: nothing left for «Верно».
        { status: "cancelled", resultRef: inv.id, data: json(patch), reviewedAt: new Date(), reviewedById: owner.id, reviewedByName: owner.name }
      : { kind: "purchase_paid", status: "pending", data: json(patch) },
  });
  if (res.count === 0) throw new BookConfirmError("busy", 409, "Запись уже изменилась — обновите страницу");
  if (paidAlready) {
    await writeAudit(owner, {
      action: "telegram_cancel",
      entityType: "telegram_book_entry",
      entityId: id,
      counterpartyIdno: d.supplierIdno ?? null,
      amount: patch.amount ?? null,
      details: { channel: "telegram", kind: row.kind, sender: row.senderName, resultRef: inv.id },
    });
  }
  const after = await prisma.telegramBookEntry.findUnique({ where: { id } });
  return toEntryDto(after!);
}

/**
 * «Добавить бумажную накладную» on a «🛒 Купил» note: its photos for the form, as keys under
 * `paper-invoices/<idno>/` (kept when already there, copied on the server otherwise).
 */
export async function paperPhotosForNote(id: string): Promise<string[]> {
  const row = await prisma.telegramBookEntry.findUnique({ where: { id }, select: { kind: true, status: true, data: true, photoKeys: true } });
  if (!row || row.kind !== "purchase_note" || row.status !== "waiting_invoice") {
    throw new BookConfirmError("not_found", 404, "Запись уже не ждёт фактуру — обновите страницу");
  }
  const idno = asData(row.data).supplierIdno;
  if (!idno || row.photoKeys.length === 0) return [];
  return photosForPaperInvoice(idno, row.photoKeys);
}

/** «Снова спрашивать». */
export async function unmuteSupplier(idno: string, owner: AuditActor): Promise<void> {
  const row = await prisma.telegramBookSupplierMute.findUnique({ where: { supplierIdno: idno } });
  if (!row) throw new BookConfirmError("not_found", 404, "Поставщик уже не в списке — обновите страницу");
  await prisma.telegramBookSupplierMute.delete({ where: { supplierIdno: idno } });
  await writeAudit(owner, {
    action: "telegram_unmute",
    entityType: "telegram_book_mute",
    entityId: idno,
    counterpartyIdno: idno,
    details: { channel: "telegram", mode: row.mode, supplierName: row.supplierName, mutedBy: row.createdByName },
  });
}
