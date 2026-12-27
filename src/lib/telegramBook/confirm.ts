/**
 * «Верно» / «Отклонить» on a bot entry (super admin only; the routes check the role).
 * Only «Верно» writes anything that counts in a balance, through the existing code paths:
 * - paper invoice / purchase without an invoice in the program → `createPaperInvoice` by the
 *   sender (reviewed: false, channel telegram) + `confirmPaperInvoice` by the owner;
 * - purchase of an existing invoice → «Оплачено наличными» (`markCashPaid`: till / owner /
 *   staff) or «Оплачено картой фирмы» (`markCardPaid`, a receipt mark);
 * - client paid on the spot → `settleFiscalInvoicesPos` (same update as the debtors list);
 * - «Нужно перечисление» (stage 2) → only `purchase_invoices.transfer_requested_*` (no balance
 *   change: the invoice stays unpaid and shows on «К оплате» with «Попросили перечислить»).
 * The entry is claimed (`pending → processing`) so a double click never writes twice; a failure
 * puts it back to pending with the error text. Every decision goes to «Журнал».
 */
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import {
  confirmPaperInvoice,
  createPaperInvoice,
  PaperInvoiceError,
} from "@/lib/purchasing/paperInvoices";
import { paperInvoiceInputSchema, type DuplicateWarning, type PaperPaymentInput } from "@/lib/purchasing/paperInvoiceCore";
import { writeAudit, type AuditActor } from "@/lib/settlements/audit";
import { markCardPaid, markCashPaid } from "@/lib/settlements/cashPaidLoad";
import { parseCashDay, type CashMarkBlock } from "@/lib/settlements/cashPaid";
import { getCashPaidLabels } from "@/lib/settlements/cashPaidLabels";
import { buildManualReceiptRef } from "@/lib/reconciliation/posSettle";
import { settleFiscalInvoicesPos } from "@/lib/reconciliation/posSettleDb";
import { toEntryDto } from "./server";
import { addressRu, isGroupChatId, isTgKind, shortSummaryRu, type TgData, type TgEntryDto, type TgKind } from "./types";

export class BookConfirmError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
    public warnings: DuplicateWarning[] = [],
  ) {
    super(message);
  }
}

export interface BookReviewDeps {
  /** Short Telegram message to the sender (best-effort, never throws). */
  notify?: (chatId: string, text: string) => Promise<unknown>;
  now?: () => Date;
}

const asData = (v: unknown): TgData => (v && typeof v === "object" && !Array.isArray(v) ? (v as TgData) : {});

/** The bot sender as the author of what «Верно» writes (journal: entered by him, checked by the owner). */
export function senderActor(row: { telegramUserId: string; senderName: string }): AuditActor {
  return { id: `telegram:${row.telegramUserId}`, name: row.senderName };
}

const blockedText = (b: CashMarkBlock | null) =>
  `Отметить оплату нельзя: ${getCashPaidLabels("ru").blocked[b ?? "not_found"]}`;

function paperPayment(kind: TgKind, d: TgData): PaperPaymentInput {
  const own = d.senderIsOwner ? "owner" : "staff";
  if (kind === "purchase_paid") {
    const paidAt = d.paidDay ?? null;
    if (d.paySource === "firm_card") return { mode: "card", paidAt };
    if (d.paySource === "own") return { mode: "cash", source: own, paidAt };
    return { mode: "cash", source: "till", paidAt };
  }
  if (d.payment === "card") return { mode: "card" };
  if (d.payment === "cash") return { mode: "cash", source: d.cashSource ?? "unknown" };
  return { mode: "unpaid" };
}

type Row = NonNullable<Awaited<ReturnType<typeof prisma.telegramBookEntry.findUnique>>>;

async function enterPaper(row: Row, kind: TgKind, d: TgData, owner: AuditActor, force: boolean): Promise<string> {
  const sender = senderActor(row);
  let input;
  try {
    input = paperInvoiceInputSchema.parse({
      supplierIdno: d.supplierIdno,
      supplierName: d.supplierName,
      number: d.number,
      issueDate: d.issueDate,
      totalAmount: kind === "purchase_paid" ? d.amount : d.totalAmount,
      vatMode: d.vatMode ?? "20",
      note: `Из Telegram: ${row.senderName}`,
      photoKeys: row.photoKeys,
      payment: paperPayment(kind, d),
      force,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      throw new BookConfirmError("invalid_entry", 400, "В записи не хватает данных (поставщик, номер, дата, сумма или фото)");
    }
    throw error;
  }
  try {
    const { invoice } = await createPaperInvoice(input, sender, { reviewed: false, channel: "telegram" });
    try {
      await confirmPaperInvoice(invoice.id, owner);
    } catch (error) {
      // The invoice exists: it stays «на проверке» on the supplier card, «Верно» there finishes it.
      console.error("[telegram-book] paper invoice confirm failed:", error);
    }
    if (input.payment.mode === "cash" && input.payment.source === "staff") {
      await prisma.purchaseInvoice.update({
        where: { id: invoice.id },
        data: { cashNote: `Бумажная накладная · Свои деньги: ${row.senderName}` },
      });
    }
    return invoice.id;
  } catch (error) {
    if (error instanceof PaperInvoiceError) throw new BookConfirmError(error.code, error.status, error.message, error.warnings);
    throw error;
  }
}

async function applyEntry(row: Row, owner: AuditActor, force: boolean, now: Date): Promise<string> {
  const kind = isTgKind(row.kind) ? row.kind : null;
  const d = asData(row.data);
  if (kind === "paper_invoice") return enterPaper(row, kind, d, owner, force);

  if (kind === "purchase_paid") {
    if (d.noInvoice) return enterPaper(row, kind, d, owner, force);
    if (!d.purchaseInvoiceId) throw new BookConfirmError("invalid_entry", 400, "В записи не выбрана накладная");
    if (d.paySource === "transfer") {
      const r = await prisma.purchaseInvoice.updateMany({
        where: { id: d.purchaseInvoiceId },
        data: { transferRequestedAt: row.submittedAt ?? now, transferRequestedByName: row.senderName },
      });
      if (r.count === 0) throw new BookConfirmError("not_found", 404, "Накладная не найдена");
      return d.purchaseInvoiceId;
    }
    const paidAt = (d.paidDay ? parseCashDay(d.paidDay) : null) ?? now;
    const note = { sender: row.senderName, channel: "telegram", entryId: row.id };
    if (d.paySource === "firm_card") {
      const r = await markCardPaid(
        { id: d.purchaseInvoiceId, paidAt, ref: `Оплачено картой фирмы (Telegram, ${row.senderName})`, note },
        owner,
      );
      if (!r.done) throw new BookConfirmError("blocked", 409, blockedText(r.block));
      return d.purchaseInvoiceId;
    }
    const source = d.paySource === "own" ? (d.senderIsOwner ? "owner" : "staff") : "till";
    const cashNote =
      source === "till"
        ? `Telegram: ${row.senderName}`
        : source === "owner"
          ? `Свои деньги владельца (Telegram, ${row.senderName})`
          : `Свои деньги: ${row.senderName} (Telegram)`;
    const r = await markCashPaid({ ids: [d.purchaseInvoiceId], source, paidAt, note: cashNote }, owner);
    if (r.done === 0) throw new BookConfirmError("blocked", 409, blockedText(r.skippedReasons[d.purchaseInvoiceId] ?? null));
    return d.purchaseInvoiceId;
  }

  if (kind === "client_paid") {
    if (!d.fiscalInvoiceId || (d.method !== "cash" && d.method !== "card")) {
      throw new BookConfirmError("invalid_entry", 400, "В записи не выбрана фактура или способ оплаты");
    }
    const at = row.submittedAt ?? now;
    const receiptRef = `${buildManualReceiptRef(d.method, at)} · Telegram: ${row.senderName}${d.noBon ? " · без бона" : ""}`;
    const r = await settleFiscalInvoicesPos({
      ids: [d.fiscalInvoiceId],
      method: d.method,
      receiptRef,
      photoKey: d.noBon ? null : row.photoKeys[0] ?? null,
      at,
    });
    if (!r.ok) throw new BookConfirmError("already_paid", 409, "Фактура уже оплачена или закрыта — проверьте её в «Продажах»");
    return d.fiscalInvoiceId;
  }
  throw new BookConfirmError("invalid_entry", 400, "Запись не заполнена до конца");
}

async function loadPending(id: string): Promise<Row> {
  const row = await prisma.telegramBookEntry.findUnique({ where: { id } });
  if (!row || row.status === "draft" || row.status === "cancelled") throw new BookConfirmError("not_found", 404, "Запись не найдена");
  if (row.status === "processing") throw new BookConfirmError("busy", 409, "Запись уже проверяется — обновите страницу");
  if (row.status !== "pending") throw new BookConfirmError("already_reviewed", 409, "Запись уже проверена");
  return row;
}

function counterparty(kind: string | null, d: TgData): { idno: string | null; amount: number | null } {
  if (kind === "client_paid") return { idno: d.buyerIdno ?? null, amount: d.amount ?? null };
  if (kind === "paper_invoice") return { idno: d.supplierIdno ?? null, amount: d.totalAmount ?? null };
  return { idno: d.supplierIdno ?? null, amount: d.amount ?? null };
}

/** To the chat the entry came from; in the group the notice starts with the sender's name. */
async function notifySafe(deps: BookReviewDeps, row: { chatId: string; senderName: string }, text: string): Promise<void> {
  if (!deps.notify) return;
  try {
    await deps.notify(row.chatId, isGroupChatId(row.chatId) ? addressRu(row.senderName, text) : text);
  } catch (error) {
    console.error("[telegram-book] notify failed:", error);
  }
}

/** «Верно»: writes the entry through the existing code, marks it confirmed, tells the sender. */
export async function confirmBookEntry(
  id: string,
  owner: AuditActor,
  opts: { force?: boolean } = {},
  deps: BookReviewDeps = {},
): Promise<TgEntryDto> {
  const now = (deps.now ?? (() => new Date()))();
  const row = await loadPending(id);
  const claimed = await prisma.telegramBookEntry.updateMany({ where: { id, status: "pending" }, data: { status: "processing" } });
  if (claimed.count === 0) throw new BookConfirmError("busy", 409, "Запись уже проверяется — обновите страницу");

  let resultRef: string;
  try {
    resultRef = await applyEntry(row, owner, opts.force === true, now);
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : "Не удалось сохранить";
    await prisma.telegramBookEntry.update({ where: { id }, data: { status: "pending", error: message } });
    throw error;
  }

  const after = await prisma.telegramBookEntry.update({
    where: { id },
    data: {
      status: "confirmed",
      resultRef,
      error: null,
      reviewedAt: now,
      reviewedById: owner.id,
      reviewedByName: owner.name,
    },
  });
  const d = asData(row.data);
  const cp = counterparty(row.kind, d);
  await writeAudit(owner, {
    action: "telegram_confirm",
    entityType: "telegram_book_entry",
    entityId: id,
    counterpartyIdno: cp.idno,
    amount: cp.amount,
    details: { channel: "telegram", kind: row.kind, sender: row.senderName, resultRef, force: opts.force === true },
  });
  await notifySafe(deps, row, `✅ Проверено: ${shortSummaryRu(isTgKind(row.kind) ? row.kind : null, d)}`);
  return toEntryDto(after);
}

/** «Отклонить» with a reason: nothing is written but the entry; the sender is told why. */
export async function rejectBookEntry(
  id: string,
  owner: AuditActor,
  reason: string,
  deps: BookReviewDeps = {},
): Promise<TgEntryDto> {
  const now = (deps.now ?? (() => new Date()))();
  const why = reason.trim().slice(0, 500);
  if (!why) throw new BookConfirmError("reason_required", 400, "Напишите причину");
  const row = await loadPending(id);
  const res = await prisma.telegramBookEntry.updateMany({
    where: { id, status: "pending" },
    data: { status: "rejected", rejectReason: why, reviewedAt: now, reviewedById: owner.id, reviewedByName: owner.name },
  });
  if (res.count === 0) throw new BookConfirmError("busy", 409, "Запись уже проверяется — обновите страницу");
  const d = asData(row.data);
  const cp = counterparty(row.kind, d);
  await writeAudit(owner, {
    action: "telegram_reject",
    entityType: "telegram_book_entry",
    entityId: id,
    counterpartyIdno: cp.idno,
    amount: cp.amount,
    details: { channel: "telegram", kind: row.kind, sender: row.senderName, rejectReason: why },
  });
  await notifySafe(deps, row, `❌ Отклонено: ${shortSummaryRu(isTgKind(row.kind) ? row.kind : null, d)}\nПричина: ${why}`);
  const after = await prisma.telegramBookEntry.findUnique({ where: { id } });
  return toEntryDto(after!);
}
