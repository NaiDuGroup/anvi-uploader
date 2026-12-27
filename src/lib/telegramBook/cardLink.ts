/**
 * «Верно» on a «💳 Карта фирмы» purchase of an existing invoice: instead of a receipt mark
 * (which counts the money a second time next to the card row of the bank statement whenever the
 * amounts differ — one card payment for two invoices, delivery, rounding), the invoice is linked
 * to the real card debit through the usual supplier payment links (`manualSupplierAllocate`:
 * confirmed `supplier_payment_allocations`, capped by the payment and the invoice; one card row
 * may cover several invoices, an invoice may take several rows). The card row is the payment in
 * every balance; the link only says which invoice it paid — so the money counts once.
 *
 * Candidates: card purchases of the statement (`loadCardPurchases`: debits to the bank parsed as
 * «Cumparaturi la Comercianti…»), card date within ±7 days of the purchase day / invoice day,
 * not fully linked yet, attributed to this supplier — or not attributed to anybody (then the
 * merchant is remembered as this supplier, exactly like «Оплаты картой → поставщик», but only
 * when no other card row of that merchant belongs to another supplier).
 *
 * Paper invoices paid by the firm card («📄 Накладная» «Картой фирмы», «🛒 Купил» when the
 * invoice is not in the program) use the same picker: before «Верно» the invoice does not exist
 * yet, so the candidates are read for its supplier, amount and day ({@link loadEntryCardCandidates});
 * «Верно» enters the paper invoice unpaid and links it to the chosen rows (`confirm.ts`).
 */
import { prisma } from "@/lib/prisma";
import { writeAudit, type AuditActor } from "@/lib/settlements/audit";
import { loadCardPurchases, loadLivePurchases, loadManualCategories, toSettlementPurchase } from "@/lib/settlements/load";
import { manualSupplierAllocate, syncStaleSupplierAllocations, SupplierMatchError } from "@/lib/settlements/supplierMatchLoad";
import type { CardPurchase } from "@/lib/settlements/cardPurchases";
import { purchaseDocument } from "@/lib/purchasing/purchaseDocument";
import { dayKeyOf } from "@/lib/shop/report/period";
import { shiftDay } from "./parse";
import { isInvoiceCardEntry, isPaperCardEntry, paperCardData } from "./cardEntry";
import type { TgCardLink, TgCardCandidate, TgCardCandidates, TgData } from "./types";

export { isInvoiceCardEntry, isPaperCardEntry, paperCardData, paperCardDay } from "./cardEntry";

/** Card date window around the purchase day and the invoice day. */
export const CARD_WINDOW_DAYS = 7;

const cents = (n: number) => Math.round(n * 100);
const lei = (c: number) => Math.round(c) / 100;

export class CardLinkError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** [from, to] YYYY-MM-DD: ±7 days around the earliest / latest of the purchase day and the invoice day. */
export function cardWindow(days: ReadonlyArray<string | null | undefined>): { from: string; to: string } | null {
  const list = days.filter((d): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (list.length === 0) return null;
  // shiftDay(day, n) moves n days back (parse.ts).
  return { from: shiftDay(list[0]!, CARD_WINDOW_DAYS), to: shiftDay(list[list.length - 1]!, -CARD_WINDOW_DAYS) };
}

export interface CardChoiceRow {
  card: Pick<CardPurchase, "debitId" | "amount" | "purchaseDate" | "bookingDate" | "merchantRaw" | "merchantKey" | "idno" | "ignored">;
  /** Confirmed (non-stale) links on this debit, cents. */
  linkedCents: number;
}

/**
 * Pure filter: card rows in the window, not fully linked, attributed to `idno` or to nobody
 * (a merchant whose other rows belong to another supplier is left out: remembering it would move them).
 */
export function pickCardCandidates(
  rows: readonly CardChoiceRow[],
  idno: string,
  window: { from: string; to: string },
  allCards: ReadonlyArray<Pick<CardPurchase, "merchantKey" | "idno">>,
): TgCardCandidate[] {
  const otherOwner = new Set(allCards.filter((c) => c.idno && c.idno !== idno).map((c) => c.merchantKey));
  const out: TgCardCandidate[] = [];
  for (const { card, linkedCents } of rows) {
    if (card.ignored) continue;
    if (card.idno && card.idno !== idno) continue;
    if (!card.idno && otherOwner.has(card.merchantKey)) continue;
    const day = dayKeyOf(card.purchaseDate);
    if (day < window.from || day > window.to) continue;
    const left = cents(card.amount) - linkedCents;
    if (left <= 0) continue;
    out.push({
      id: card.debitId,
      day,
      bookingDay: dayKeyOf(card.bookingDate),
      amount: card.amount,
      left: lei(left),
      merchant: card.merchantRaw,
      remember: !card.idno,
    });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || b.amount - a.amount);
}

interface EntryLike {
  data: TgData;
}

async function loadInvoice(id: string) {
  const inv = await prisma.purchaseInvoice.findUnique({
    where: { id },
    select: { id: true, seria: true, number: true, supplierIdno: true, supplierName: true, totalAmount: true, issueDate: true },
  });
  if (!inv || !inv.supplierIdno) throw new CardLinkError("not_found", 404, "Накладная не найдена");
  const links = await prisma.supplierPaymentAllocation.findMany({
    where: { purchaseInvoiceId: id, status: "confirmed", staleReason: null },
    select: { amount: true, bankTransactionId: true },
  });
  const total = cents(Number(inv.totalAmount ?? 0));
  const linked = links.reduce((s, l) => s + cents(Number(l.amount)), 0);
  return { inv, total, linked, links };
}

/** Card rows of the statement and their confirmed links (one full card load, as on «Оплаты картой»). */
async function loadCardRows(): Promise<{ cards: CardPurchase[]; linked: Map<string, number> }> {
  const [purchases, categories] = await Promise.all([loadLivePurchases(), loadManualCategories()]);
  const { cards } = await loadCardPurchases(purchases.map(toSettlementPurchase), categories);
  const ids = cards.map((c) => c.debitId);
  const sums = ids.length
    ? await prisma.supplierPaymentAllocation.groupBy({
        by: ["bankTransactionId"],
        where: { bankTransactionId: { in: ids }, status: "confirmed", staleReason: null },
        _sum: { amount: true },
      })
    : [];
  return { cards, linked: new Map(sums.map((s) => [s.bankTransactionId, cents(Number(s._sum.amount ?? 0))])) };
}

/** The paper invoice an earlier «Верно» of this entry already entered (`resultRef`), if it still exists. */
export async function enteredPaperInvoice(resultRef: string | null | undefined): Promise<string | null> {
  if (!resultRef || !/^[0-9a-f-]{36}$/i.test(resultRef)) return null;
  const inv = await prisma.purchaseInvoice.findUnique({ where: { id: resultRef }, select: { id: true } });
  return inv?.id ?? null;
}

/**
 * The picker for any pending card entry: an existing invoice → {@link loadCardCandidates}; a paper
 * invoice not entered yet → candidates for its supplier / amount / day (`paper: true`, the invoice
 * id is empty); entered by an earlier «Верно» that did not finish (`resultRef`) → that invoice.
 */
export async function loadEntryCardCandidates(row: { kind: string | null; data: TgData; resultRef?: string | null }): Promise<TgCardCandidates> {
  const d = row.data;
  if (isInvoiceCardEntry(row.kind, d)) return loadCardCandidates({ data: d });
  if (!isPaperCardEntry(row.kind, d)) throw new CardLinkError("not_card", 400, "Это не покупка картой фирмы");
  const entered = await enteredPaperInvoice(row.resultRef);
  if (entered) return { ...(await loadCardCandidates({ data: paperCardData(d, entered) })), paper: true };
  const idno = d.supplierIdno;
  const total = cents(Number((row.kind === "paper_invoice" ? d.totalAmount : d.amount) ?? 0));
  if (!idno || total <= 0) throw new CardLinkError("invalid_entry", 400, "В записи не хватает поставщика или суммы");
  const window = cardWindow([d.paidDay, d.issueDate]) ?? cardWindow([dayKeyOf(new Date())])!;
  const { cards, linked: byDebit } = await loadCardRows();
  const candidates = pickCardCandidates(
    cards.map((card) => ({ card, linkedCents: byDebit.get(card.debitId) ?? 0 })),
    idno,
    window,
    cards,
  );
  return {
    invoice: { id: "", document: d.number ?? "—", supplierIdno: idno, supplierName: d.supplierName ?? null, total: lei(total), left: lei(total) },
    window,
    alreadyPaid: false,
    candidates,
    paper: true,
  };
}

/** What the picker shows for a pending «Карта фирмы» entry of an existing invoice. */
export async function loadCardCandidates(entry: EntryLike): Promise<TgCardCandidates> {
  const d = entry.data;
  if (!d.purchaseInvoiceId || d.paySource !== "firm_card") throw new CardLinkError("not_card", 400, "Это не покупка картой фирмы");
  const { inv, total, linked } = await loadInvoice(d.purchaseInvoiceId);
  const issueDay = inv.issueDate ? dayKeyOf(inv.issueDate) : null;
  const window = cardWindow([d.paidDay, issueDay]) ?? cardWindow([dayKeyOf(new Date())])!;
  const base = {
    invoice: {
      id: inv.id,
      document: purchaseDocument(inv.seria, inv.number),
      supplierIdno: inv.supplierIdno!,
      supplierName: inv.supplierName?.trim() || null,
      total: lei(total),
      left: lei(Math.max(total - linked, 0)),
    },
    window,
  };
  if (total - linked <= 0) return { ...base, alreadyPaid: true, candidates: [] };
  const { cards, linked: byDebit } = await loadCardRows();
  const candidates = pickCardCandidates(
    cards.map((card) => ({ card, linkedCents: byDebit.get(card.debitId) ?? 0 })),
    inv.supplierIdno!,
    window,
    cards,
  );
  return { ...base, alreadyPaid: false, candidates };
}

/**
 * Links the invoice to the chosen card debits (in the given order, each capped by what is left
 * of the invoice and of the debit); unattributed merchants are remembered as this supplier first.
 * Returns the links made; throws when none could be made.
 */
export async function linkCardDebits(
  entry: EntryLike & { senderName: string },
  debitIds: readonly string[],
  owner: AuditActor,
): Promise<TgCardLink[]> {
  const ids = [...new Set(debitIds)].slice(0, 10);
  if (ids.length === 0) throw new CardLinkError("no_debit", 400, "Выберите списание по карте");
  const view = await loadCardCandidates(entry);
  if (view.alreadyPaid) return [];
  const byId = new Map(view.candidates.map((c) => [c.id, c]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    throw new CardLinkError("debit_gone", 409, "Это списание уже не подходит (связано с другой фактурой или другим поставщиком) — обновите страницу");
  }
  const idno = view.invoice.supplierIdno;
  const name = view.invoice.supplierName;

  // Merchants nobody owns yet: remembered as this supplier (the same alias «Оплаты картой» sets).
  const remember = ids.map((id) => byId.get(id)!).filter((c) => c.remember);
  if (remember.length > 0) {
    const { cards } = await loadCardRows();
    const keyOf = new Map(cards.map((c) => [c.debitId, c.merchantKey]));
    const keys = [...new Set(remember.map((c) => keyOf.get(c.id)).filter((k): k is string => !!k))];
    for (const merchantKey of keys) {
      await prisma.cardMerchantAlias.upsert({
        where: { merchantKey },
        create: { merchantKey, idno, name, updatedById: owner.id },
        update: { idno, updatedById: owner.id, ...(name ? { name } : {}) },
      });
      await writeAudit(owner, {
        action: "card_alias_set",
        entityType: "card_merchant",
        entityId: merchantKey,
        counterpartyIdno: idno,
        details: { merchantKey, idno, name, channel: "telegram" },
      });
    }
    await syncStaleSupplierAllocations().catch((e) => console.error("[telegram-book] stale links not synced:", e));
  }

  const links: TgCardLink[] = [];
  let left = cents(view.invoice.left);
  for (const id of ids) {
    if (left <= 0) break;
    const c = byId.get(id)!;
    const want = Math.min(left, cents(c.left));
    let r;
    try {
      r = await manualSupplierAllocate(
        { bankTransactionId: id, allocations: [{ purchaseInvoiceId: view.invoice.id, amount: lei(want) }] },
        owner,
        { reason: `Карта фирмы · Telegram: ${entry.senderName}` },
      );
    } catch (error) {
      if (error instanceof SupplierMatchError) {
        throw new CardLinkError(error.code, 409, `Не удалось связать со списанием ${c.merchant} (${error.code}) — обновите страницу`);
      }
      throw error;
    }
    if (r.done === 0) continue;
    const row = await prisma.supplierPaymentAllocation.findUnique({
      where: { bankTransactionId_purchaseInvoiceId: { bankTransactionId: id, purchaseInvoiceId: view.invoice.id } },
      select: { amount: true },
    });
    const amount = row ? Number(row.amount) : lei(want);
    left -= cents(amount);
    links.push({ bankTransactionId: id, amount, day: c.day, merchant: c.merchant, cardAmount: c.amount });
  }
  if (links.length === 0) throw new CardLinkError("not_linked", 409, "Не удалось связать: списание или фактура уже полностью связаны — обновите страницу");
  return links;
}
