/**
 * «Верно» / «Отклонить» on a bot entry (super admin only; the routes check the role).
 * Only «Верно» writes anything that counts in a balance, through the existing code paths:
 * - paper invoice / purchase without an invoice in the program → `createPaperInvoice` by the
 *   sender (reviewed: false, channel telegram) + `confirmPaperInvoice` by the owner;
 * - purchase of an existing invoice → «Оплачено наличными» (`markCashPaid`: till / owner /
 *   staff) or «Оплачено картой фирмы» (`markCardPaid`, a receipt mark);
 * - client paid on the spot → `settleFiscalInvoicesPos` (same update as the debtors list);
 * - «Нужно перечисление» (stage 2) → only `purchase_invoices.transfer_requested_*` (no balance
 *   change: the invoice stays unpaid and shows on «К оплате» with «Попросили перечислить»);
 *   an invoice already in a maib payment order gets no mark: the entry is confirmed with
 *   «уже в платёжке maib № …» (`data.inPaymentOrder`), the sender is told so;
 * - «Карта фирмы» on an existing invoice → linked to the card debit(s) of the bank statement
 *   (`cardLink.ts`, the money counts once); without a chosen debit «Верно» refuses (409
 *   `card_link_required`), «Отметить без выписки» (`card.withoutStatement`) is the old receipt mark;
 * - card / cash / own on an invoice in a maib payment order → 409 `in_payment_order` with the
 *   order number (nothing written; the owner cancels the order or rejects the entry);
 * - a paper invoice paid by the firm card («📄 Накладная» «Картой фирмы», «🛒 Купил» without the
 *   invoice in the program) → entered UNPAID and linked to the chosen card debit(s), like «Карта
 *   фирмы» above (no card row yet → 409 `card_link_required`, the entry waits); «Отметить без
 *   выписки» = the old paper card mark.
 * The entry is claimed (`pending → processing`) so a double click never writes twice; a failure
 * puts it back to pending with the error text. A «processing» left by a crash (older than
 * {@link PROCESSING_STALE_MS}) counts as pending again. A paper invoice entered by «Верно» is
 * written into the entry (`resultRef`) at once, so a retry reuses it instead of entering it twice.
 * Every decision goes to «Журнал».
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
import { CardLinkError, enteredPaperInvoice, linkCardDebits, loadEntryCardCandidates } from "./cardLink";
import { isPaperCardEntry, paperCardData, paperCardDay } from "./cardEntry";
import { activeOrdersOf, inOrderText } from "./paymentOrders";
import {
  addressRu,
  isGroupChatId,
  isStaleProcessing,
  isTgKind,
  PROCESSING_STALE_MS,
  shortSummaryRu,
  type TgData,
  type TgEntryDto,
  type TgKind,
} from "./types";

export { isStaleProcessing, PROCESSING_STALE_MS } from "./types";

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

/**
 * Enters the paper invoice of the entry (by the sender, checked by the owner) and returns its id.
 * Idempotent: the id goes into the entry (`resultRef`) right after it is created, and a retry
 * (a cut-off «Верно», a failed card link) reuses that invoice instead of entering a duplicate.
 * `payment` overrides the entry's own (a card-paid one is entered unpaid, then linked to the card row).
 */
async function enterPaper(
  row: Row,
  kind: TgKind,
  d: TgData,
  owner: AuditActor,
  force: boolean,
  payment: PaperPaymentInput = paperPayment(kind, d),
): Promise<string> {
  const sender = senderActor(row);
  let invoiceId = await enteredPaperInvoice(row.resultRef);
  if (!invoiceId) {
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
        payment,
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
      invoiceId = invoice.id;
    } catch (error) {
      if (error instanceof PaperInvoiceError) throw new BookConfirmError(error.code, error.status, error.message, error.warnings);
      throw error;
    }
    // Remembered at once: whatever fails after this, a retry reuses the invoice (no duplicate).
    await prisma.telegramBookEntry.update({ where: { id: row.id }, data: { resultRef: invoiceId } });
    row.resultRef = invoiceId;
  }
  try {
    await confirmPaperInvoice(invoiceId, owner);
  } catch (error) {
    // The invoice exists: it stays «на проверке» on the supplier card, «Верно» there finishes it.
    console.error("[telegram-book] paper invoice confirm failed:", error);
  }
  if (payment.mode === "cash" && payment.source === "staff") {
    await prisma.purchaseInvoice.update({
      where: { id: invoiceId },
      data: { cashNote: `Бумажная накладная · Свои деньги: ${row.senderName}` },
    });
  }
  return invoiceId;
}

/**
 * A paper invoice paid by the firm card: entered UNPAID and linked to the chosen card debit(s) of
 * the statement (the card row is the payment, counted once). No row chosen → 409
 * `card_link_required` (the picker; no card row yet → the entry waits). «Отметить без выписки» →
 * the old paper card mark (counted twice when the card amount differs).
 */
async function applyPaperCard(row: Row, kind: TgKind, d: TgData, owner: AuditActor, force: boolean, card: CardChoice | undefined): Promise<Applied> {
  if (card?.withoutStatement) {
    const entered = await enteredPaperInvoice(row.resultRef);
    if (entered) {
      // Entered unpaid by an earlier «Верно» whose card link did not finish: the mark goes on it.
      const day = paperCardDay(d);
      const paidAt = (day ? parseCashDay(day) : null) ?? new Date();
      const r = await markCardPaid(
        { id: entered, paidAt, ref: `Оплачено картой фирмы (Telegram, ${row.senderName})`, note: { sender: row.senderName, channel: "telegram", entryId: row.id } },
        owner,
      );
      if (!r.done && r.block !== "receipt") throw new BookConfirmError("blocked", 409, blockedText(r.block));
      return { ref: entered, patch: { cardMarkedWithoutStatement: true } };
    }
    return { ref: await enterPaper(row, kind, d, owner, force), patch: { cardMarkedWithoutStatement: true } };
  }
  if (!card?.debitIds?.length) {
    throw new BookConfirmError(
      "card_link_required",
      409,
      "Выберите списание по карте из выписки (или «Отметить без выписки») — так оплата не посчитается дважды",
    );
  }
  // The rows are checked before the invoice is entered (a stale pick enters nothing).
  let view;
  try {
    view = await loadEntryCardCandidates({ kind, data: d, resultRef: row.resultRef });
  } catch (error) {
    if (error instanceof CardLinkError) throw new BookConfirmError(error.code, error.status, error.message);
    throw error;
  }
  const offered = new Set(view.candidates.map((c) => c.id));
  if (!view.alreadyPaid && card.debitIds.some((id) => !offered.has(id))) {
    throw new BookConfirmError("debit_gone", 409, "Это списание уже не подходит (связано с другой фактурой или другим поставщиком) — обновите страницу");
  }
  const invoiceId = await enterPaper(row, kind, d, owner, force, { mode: "unpaid" });
  try {
    const links = await linkCardDebits({ data: paperCardData(d, invoiceId), senderName: row.senderName }, card.debitIds, owner);
    return { ref: invoiceId, patch: links.length ? { cardLinks: links } : {} };
  } catch (error) {
    if (error instanceof CardLinkError) throw new BookConfirmError(error.code, error.status, error.message);
    throw error;
  }
}

/** How «Верно» settles a «Карта фирмы» purchase of an existing invoice. */
export interface CardChoice {
  /** Card debits of the bank statement to link the invoice to. */
  debitIds?: string[];
  /** «Отметить без выписки»: the old receipt mark (counted twice if the card row's amount differs). */
  withoutStatement?: boolean;
}

interface Applied {
  ref: string;
  /** Merged into the entry data (what «Верно» did, shown on the card). */
  patch?: Partial<TgData>;
  /** Appended to «✅ Проверено: …» for the sender. */
  notice?: string;
}

const PAY_WORD: Record<string, string> = { firm_card: "картой фирмы", till: "из кассы", own: "своими деньгами" };

async function applyEntry(row: Row, owner: AuditActor, force: boolean, now: Date, card: CardChoice | undefined): Promise<Applied> {
  const kind = isTgKind(row.kind) ? row.kind : null;
  const d = asData(row.data);
  if (kind && isPaperCardEntry(kind, d)) return applyPaperCard(row, kind, d, owner, force, card);
  if (kind === "paper_invoice") return { ref: await enterPaper(row, kind, d, owner, force) };

  if (kind === "purchase_paid") {
    if (d.noInvoice) return { ref: await enterPaper(row, kind, d, owner, force) };
    if (!d.purchaseInvoiceId) throw new BookConfirmError("invalid_entry", 400, "В записи не выбрана накладная");
    const order = (await activeOrdersOf([d.purchaseInvoiceId])).get(d.purchaseInvoiceId) ?? null;
    if (d.paySource === "transfer") {
      if (order) {
        // The bank is paying it already: the request is right, but no «Попросили перечислить» mark.
        const inv = await prisma.purchaseInvoice.findUnique({ where: { id: d.purchaseInvoiceId }, select: { id: true } });
        if (!inv) throw new BookConfirmError("not_found", 404, "Накладная не найдена");
        return { ref: d.purchaseInvoiceId, patch: { inPaymentOrder: order.documentNumber }, notice: inOrderText(order) };
      }
      const r = await prisma.purchaseInvoice.updateMany({
        where: { id: d.purchaseInvoiceId },
        data: { transferRequestedAt: row.submittedAt ?? now, transferRequestedByName: row.senderName },
      });
      if (r.count === 0) throw new BookConfirmError("not_found", 404, "Накладная не найдена");
      return { ref: d.purchaseInvoiceId };
    }
    if (order) {
      throw new BookConfirmError(
        "in_payment_order",
        409,
        `Отметить оплату ${PAY_WORD[d.paySource ?? ""] ?? ""} нельзя: фактура ${inOrderText(order)}. ` +
          "Если её правда так оплатили — отмените платёжку на «К оплате»; иначе нажмите «Отклонить».",
      );
    }
    const paidAt = (d.paidDay ? parseCashDay(d.paidDay) : null) ?? now;
    const note = { sender: row.senderName, channel: "telegram", entryId: row.id };
    if (d.paySource === "firm_card") {
      if (card?.debitIds?.length) {
        try {
          const links = await linkCardDebits({ data: d, senderName: row.senderName }, card.debitIds, owner);
          return { ref: d.purchaseInvoiceId, patch: links.length ? { cardLinks: links } : {} };
        } catch (error) {
          if (error instanceof CardLinkError) throw new BookConfirmError(error.code, error.status, error.message);
          throw error;
        }
      }
      if (!card?.withoutStatement) {
        // Already linked to a payment meanwhile (auto-match): nothing to write, the entry just closes.
        const linked = await prisma.supplierPaymentAllocation.aggregate({
          where: { purchaseInvoiceId: d.purchaseInvoiceId, status: "confirmed", staleReason: null },
          _sum: { amount: true },
        });
        const inv = await prisma.purchaseInvoice.findUnique({ where: { id: d.purchaseInvoiceId }, select: { totalAmount: true } });
        if (inv && Number(inv.totalAmount ?? 0) > 0 && Number(linked._sum.amount ?? 0) >= Number(inv.totalAmount ?? 0) - 0.005) {
          return { ref: d.purchaseInvoiceId };
        }
        throw new BookConfirmError(
          "card_link_required",
          409,
          "Выберите списание по карте из выписки (или «Отметить без выписки») — так оплата не посчитается дважды",
        );
      }
      const r = await markCardPaid(
        { id: d.purchaseInvoiceId, paidAt, ref: `Оплачено картой фирмы (Telegram, ${row.senderName})`, note },
        owner,
      );
      if (!r.done) throw new BookConfirmError("blocked", 409, blockedText(r.block));
      return { ref: d.purchaseInvoiceId, patch: { cardMarkedWithoutStatement: true } };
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
    return { ref: d.purchaseInvoiceId };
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
    return { ref: d.fiscalInvoiceId };
  }
  throw new BookConfirmError("invalid_entry", 400, "Запись не заполнена до конца");
}

async function loadPending(id: string, now: Date): Promise<Row> {
  const row = await prisma.telegramBookEntry.findUnique({ where: { id } });
  if (!row || row.status === "draft" || row.status === "cancelled") throw new BookConfirmError("not_found", 404, "Запись не найдена");
  if (row.status === "processing" && !isStaleProcessing(row, now)) {
    throw new BookConfirmError("busy", 409, "Запись уже проверяется — обновите страницу");
  }
  if (row.status !== "pending" && row.status !== "processing") throw new BookConfirmError("already_reviewed", 409, "Запись уже проверена");
  return row;
}

/** pending, or a «processing» cut off over 5 min ago (the confirm crashed midway). */
const claimableWhere = (id: string, now: Date) => ({
  id,
  OR: [{ status: "pending" }, { status: "processing", updatedAt: { lt: new Date(now.getTime() - PROCESSING_STALE_MS) } }],
});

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
  opts: { force?: boolean; card?: CardChoice } = {},
  deps: BookReviewDeps = {},
): Promise<TgEntryDto> {
  const now = (deps.now ?? (() => new Date()))();
  const row = await loadPending(id, now);
  const claimed = await prisma.telegramBookEntry.updateMany({ where: claimableWhere(id, now), data: { status: "processing" } });
  if (claimed.count === 0) throw new BookConfirmError("busy", 409, "Запись уже проверяется — обновите страницу");

  let applied: Applied;
  let after: Row;
  try {
    applied = await applyEntry(row, owner, opts.force === true, now, opts.card);
    after = await prisma.telegramBookEntry.update({
      where: { id },
      data: {
        ...(applied.patch && Object.keys(applied.patch).length
          ? { data: JSON.parse(JSON.stringify({ ...asData(row.data), ...applied.patch })) }
          : {}),
        status: "confirmed",
        resultRef: applied.ref,
        error: null,
        reviewedAt: now,
        reviewedById: owner.id,
        reviewedByName: owner.name,
      },
    });
  } catch (error) {
    if (error instanceof BookConfirmError && error.code === "card_link_required") {
      // Not a failure: the owner still has to pick the card row (no error line on the card).
      await prisma.telegramBookEntry.update({ where: { id }, data: { status: "pending" } });
      throw error;
    }
    const message = error instanceof Error ? error.message.slice(0, 300) : "Не удалось сохранить";
    await prisma.telegramBookEntry.update({ where: { id }, data: { status: "pending", error: message } });
    throw error;
  }

  const resultRef = applied.ref;
  const d = asData(row.data);
  const cp = counterparty(row.kind, d);
  await writeAudit(owner, {
    action: "telegram_confirm",
    entityType: "telegram_book_entry",
    entityId: id,
    counterpartyIdno: cp.idno,
    amount: cp.amount,
    details: {
      channel: "telegram",
      kind: row.kind,
      sender: row.senderName,
      resultRef,
      force: opts.force === true,
      ...(applied.patch?.inPaymentOrder ? { inPaymentOrder: applied.patch.inPaymentOrder } : {}),
      ...(applied.patch?.cardLinks ? { cardLinks: applied.patch.cardLinks.map((l) => ({ bankTransactionId: l.bankTransactionId, amount: l.amount })) } : {}),
      ...(applied.patch?.cardMarkedWithoutStatement ? { cardMarkedWithoutStatement: true } : {}),
    },
  });
  await notifySafe(
    deps,
    row,
    `✅ Проверено: ${shortSummaryRu(isTgKind(row.kind) ? row.kind : null, d)}${applied.notice ? ` — ${applied.notice}` : ""}`,
  );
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
  const row = await loadPending(id, now);
  const res = await prisma.telegramBookEntry.updateMany({
    where: claimableWhere(id, now),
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
