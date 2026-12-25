/**
 * «Взаиморасчёты → Проверить»: automatic signals. Pure — every input is
 * plain data. Each signal has a stable key so a «Проверено» mark survives
 * reloads.
 *
 * Key rule: `type:idno:anchor`, where the anchor is what makes the problem
 * «the same one» for a person, not the whole document list:
 *  - one document / pair (duplicate_sale, duplicate_payment, receipt_and_bank,
 *    over_allocated, vat_anomaly → IDNO + invoice id): that document;
 *  - growing groups (supplier_unpaid, payment_unmatched → the oldest
 *    document id; low_confidence_sales → the oldest allocation id), so a new
 *    monthly payment does not bring a dismissed group back — it comes back
 *    only when its oldest document is resolved and another one becomes oldest;
 *  - card_unattributed: the set of merchant keys (a new purchase at a known
 *    merchant keeps the mark, a new merchant brings it back);
 *  - stale_link: the set of stale link ids.
 */
import { creditNoteOffsets } from "./supplierMatch";
import { isBeforeStart, type Cutover } from "./cutover";
import { chisinauDaysSince } from "./debtAge";
import { isSupplierInvoiceDue } from "@/lib/bookkeeping/payables";
import type { CheckSignal, SettlementRow, VatAnomalyReason } from "./types";

const DAY_MS = 86_400_000;
const cents = (n: number): number => Math.round(n * 100);
const mdl = (c: number): number => c / 100;
const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/** Days after which an unpaid invoice / unmatched payment is flagged. */
export const STALE_DAYS = 30;
/** A paper invoice and an e-Factura of the same supplier and total closer than this look like one delivery. */
export const PAPER_LIKE_EFACTURA_DAYS = 10;
/** Same-amount supplier payments closer than this look like a duplicate. */
export const DUPLICATE_PAYMENT_DAYS = 7;
/** Sales auto-matches below this confidence are worth a look. */
export const LOW_CONFIDENCE = 60;
/** …and only those from the last N months (older FIFO history is not worth a look). */
export const LOW_CONFIDENCE_MONTHS = 18;
const MAX_DOCS = 6;

/** Short stable hash (FNV-1a 32-bit, base36) for long id lists in keys. */
export function stableHash(parts: readonly string[]): string {
  let h = 0x811c9dc5;
  const text = [...parts].sort().join("|");
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export interface CheckPayment {
  id: string;
  amount: number;
  date: Date;
  kind: "bank" | "card";
  document: string;
}

export interface CheckInvoice {
  id: string;
  document: string;
  total: number;
  issueDate: Date | null;
  /** B/f receipt (not absorbed by a card) or «Оплачено наличными». */
  paidOnSpot: boolean;
  /** «Оплачено наличными» (no B/f): not a receipt for signal 10. */
  paidInCash?: boolean;
  receiptDate?: Date | null;
  /** efactura | paper («Бумажная накладная»). */
  source?: string | null;
}

export interface CheckAllocation {
  id?: string;
  /** Confirmed link that no longer holds (payment re-attributed / invoice not live). */
  staleReason?: string | null;
  invoiceDocument?: string | null;
  paymentId: string;
  invoiceId: string;
  amount: number;
  status: "suggested" | "confirmed" | "rejected";
}

export interface CheckSupplier {
  idno: string;
  payments: readonly CheckPayment[];
  invoices: readonly CheckInvoice[];
  allocations: readonly CheckAllocation[];
}

export interface LowConfidenceSale {
  allocationId: string;
  idno: string;
  name: string | null;
  amount: number;
  date: Date;
  confidence: number;
  document: string;
}

export interface VatSalesInvoice {
  /** Invoice id (key); falls back to the document. */
  id?: string;
  document: string;
  idno: string | null;
  total: number;
  vat: number | null;
  date: Date | null;
}

export interface VatPurchaseInvoice extends VatSalesInvoice {
  totalExVat: number | null;
  /** Sum of line VAT when every line has it; null otherwise. */
  linesVat: number | null;
}

/**
 * Our sales invoice paid on the spot: the receipt reference is what the accountant
 * wrote in the e-Factura XML («b/f 25.12.2025 (card)») — we do not match it, so
 * the money stays as the invoice says; odd cases only become checks.
 */
export interface SalesReceiptInvoice {
  id: string;
  document: string;
  idno: string | null;
  total: number;
  issueDate: Date | null;
  receiptRef: string | null;
  receiptDate: Date | null;
}

/** A receipt this many days (or more) before the invoice date is «Чек раньше фактуры». */
export const RECEIPT_EARLY_DAYS = 14;

/** Receipt text as a grouping key: case, spaces and punctuation do not matter. */
export function receiptRefKey(ref: string): string {
  return ref.toLowerCase().replace(/[\s.,;:()]+/g, " ").trim();
}

/** The reference names a real receipt (a date in it), not just «numerar» / «card». */
const DATED_REF = /\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/;

export interface ChecksInput {
  now: Date;
  rows: readonly SettlementRow[];
  suppliers: ReadonlyMap<string, CheckSupplier>;
  /** Supplier matching has run at least once (else 5–6 would flag everything). */
  matchingRan: boolean;
  /**
   * «Срок оплаты поставщикам» (accounting settings, default 30): signal 5 flags
   * invoices older than this many Chișinău days — the same rule as «К оплате».
   */
  supplierTermDays?: number;
  cards: { unattributedCount: number; unattributedSum: number; merchantKeys?: readonly string[] };
  lowConfidenceSales: readonly LowConfidenceSale[];
  vatSales: readonly VatSalesInvoice[];
  vatPurchases: readonly VatPurchaseInvoice[];
  /** Our invoices with a B/f receipt (signals «Чек раньше фактуры» / «Один чек на две фактуры»). */
  salesReceipts?: readonly SalesReceiptInvoice[];
  names?: ReadonlyMap<string, string>;
  /**
   * «Дата начала учёта»: documents before a party's start raise no signal
   * (card purchases: pass `cards` already cut). Rows' flags are cut with the balances.
   */
  cutover?: Cutover | null;
}

/**
 * Drops what is before each party's start: invoices and payments. Payments
 * dated on/after the start always stay, whatever they are linked to; links
 * from dropped payments go with them.
 */
export function cutSupplierForChecks(s: CheckSupplier, cut: Cutover | null | undefined): CheckSupplier {
  if (!cut) return s;
  const goneInvoices = new Set(s.invoices.filter((i) => isBeforeStart(cut, s.idno, i.issueDate)).map((i) => i.id));
  const gonePayments = new Set(s.payments.filter((p) => isBeforeStart(cut, s.idno, p.date)).map((p) => p.id));
  return {
    idno: s.idno,
    invoices: s.invoices.filter((i) => !goneInvoices.has(i.id)),
    payments: s.payments.filter((p) => !gonePayments.has(p.id)),
    allocations: s.allocations.filter((a) => !gonePayments.has(a.paymentId)),
  };
}

const docsOf = (list: readonly string[]): string[] => list.slice(0, MAX_DOCS);

/** Sales VAT: negative, above the total, or above the 20 % rate (total / 6). */
export function salesVatAnomaly(inv: VatSalesInvoice): VatAnomalyReason | null {
  if (inv.vat == null) return null;
  const vat = cents(inv.vat);
  const total = cents(inv.total);
  // Credit note (storno): negative total and VAT of the same sign is normal.
  if (total < 0 && vat <= 0) return salesVatAnomaly({ ...inv, total: -inv.total, vat: -inv.vat });
  if (vat < 0) return "vat_negative";
  if (vat > total) return "vat_over_total";
  if (total > 0 && vat > Math.round(total / 6) + 5) return "vat_over_rate";
  return null;
}

/** Purchase VAT: as sales, plus ex-VAT + VAT ≠ total and line VAT ≠ invoice VAT (±1 MDL). */
export function purchaseVatAnomaly(inv: VatPurchaseInvoice): VatAnomalyReason | null {
  // Credit note: negative total with negative VAT is normal — check the mirrored invoice.
  if (inv.vat != null && cents(inv.total) < 0 && cents(inv.vat) <= 0) {
    return purchaseVatAnomaly({
      ...inv,
      total: -inv.total,
      vat: -inv.vat,
      totalExVat: inv.totalExVat == null ? null : -inv.totalExVat,
      linesVat: inv.linesVat == null ? null : -inv.linesVat,
    });
  }
  const base = salesVatAnomaly(inv);
  if (base) return base;
  if (inv.vat == null) return null;
  const vat = cents(inv.vat);
  if (inv.totalExVat != null && Math.abs(cents(inv.totalExVat) + vat - cents(inv.total)) > 100) {
    return "sum_mismatch";
  }
  if (inv.linesVat != null && Math.abs(cents(inv.linesVat) - vat) > 100) return "lines_mismatch";
  return null;
}

function nameOf(input: ChecksInput, rows: Map<string, SettlementRow>, idno: string): string | null {
  return rows.get(idno)?.name ?? input.names?.get(idno) ?? null;
}

/** Not a trading party or marked «Прочее»: payment-pattern checks are noise there. */
function quietParty(row: SettlementRow | undefined): boolean {
  if (!row) return false;
  return row.state === "service" || row.state === "unclassified" || row.category === "other";
}

export function computeChecks(raw: ChecksInput): CheckSignal[] {
  const cut = raw.cutover ?? null;
  const input: ChecksInput = cut
    ? {
        ...raw,
        suppliers: new Map([...raw.suppliers].map(([k, s]) => [k, cutSupplierForChecks(s, cut)])),
        lowConfidenceSales: raw.lowConfidenceSales.filter((l) => !isBeforeStart(cut, l.idno, l.date)),
        vatSales: raw.vatSales.filter((i) => !isBeforeStart(cut, i.idno, i.date)),
        vatPurchases: raw.vatPurchases.filter((i) => !isBeforeStart(cut, i.idno, i.date)),
      }
    : raw;
  const out: CheckSignal[] = [];
  const rows = new Map(input.rows.map((r) => [r.idno, r]));
  const nowMs = input.now.getTime();
  /** Stale links already reported (a link sits in both its invoice's and its payment's supplier). */
  const staleSeen = new Set<string>();
  const staleKey = (a: CheckAllocation) => a.id ?? `${a.paymentId}|${a.invoiceId}`;
  const pushStale = (idno: string, name: string | null, list: readonly CheckAllocation[]) => {
    if (list.length === 0) return;
    for (const a of list) staleSeen.add(staleKey(a));
    out.push({
      key: `stale_link:${idno}:${stableHash(list.map(staleKey))}`,
      type: "stale_link",
      idno,
      name,
      amount: mdl(list.reduce((t, a) => t + cents(a.amount), 0)),
      date: null,
      documents: docsOf([...new Set(list.map((a) => a.invoiceDocument ?? "—"))]),
      count: list.length,
      side: "purchase",
    });
  };

  // 1–3: flags already computed with the balances.
  for (const r of input.rows) {
    for (const f of r.flags) {
      if (f.kind === "duplicate_sale") {
        out.push({
          key: `duplicate_sale:${r.idno}:${[...f.documents].sort().join(",")}`,
          type: "duplicate_sale",
          idno: r.idno,
          name: r.name,
          amount: f.amount,
          date: f.dates[f.dates.length - 1] ?? null,
          documents: f.documents,
          side: "sales",
        });
      } else if (f.kind === "payment_without_invoice") {
        out.push({
          key: `payment_without_invoice:${r.idno}:${stableHash(f.dates.map((d, i) => `${d}#${f.documents[i] ?? ""}`))}`,
          type: "payment_without_invoice",
          idno: r.idno,
          name: r.name,
          amount: f.amount,
          date: [...f.dates].sort().pop() ?? null,
          documents: docsOf(f.documents),
          count: f.dates.length,
          side: "sales",
        });
      } else if (f.kind === "supplier_overpaid") {
        out.push({
          key: `supplier_overpaid:${r.idno}:${f.amount.toFixed(2)}`,
          type: "supplier_overpaid",
          idno: r.idno,
          name: r.name,
          amount: f.amount,
          date: r.lastActivity,
          documents: [],
          side: "purchase",
        });
      }
    }
  }

  for (const s of input.suppliers.values()) {
    const row = rows.get(s.idno);
    const name = nameOf(input, rows, s.idno);
    const linked = new Map<string, number>();
    const paidByInvoice = new Map<string, number>();
    const bankLinkedToSpot: CheckAllocation[] = [];
    const spot = new Set(s.invoices.filter((i) => i.paidOnSpot && !i.paidInCash).map((i) => i.id));
    const kindOf = new Map(s.payments.map((p) => [p.id, p.kind]));
    /** Invoices each payment is confirmed against. */
    const linkedElsewhere = new Map<string, string[]>();
    for (const a of s.allocations) {
      if (a.status === "rejected" || a.staleReason) continue;
      linked.set(a.paymentId, (linked.get(a.paymentId) ?? 0) + cents(a.amount));
      if (a.status === "confirmed") {
        linkedElsewhere.set(a.paymentId, [...(linkedElsewhere.get(a.paymentId) ?? []), a.invoiceId]);
        paidByInvoice.set(a.invoiceId, (paidByInvoice.get(a.invoiceId) ?? 0) + cents(a.amount));
        if (spot.has(a.invoiceId) && kindOf.get(a.paymentId) === "bank") bankLinkedToSpot.push(a);
      }
    }

    // 4. Same amount paid twice within 7 days, fewer than two invoices of it.
    if (!quietParty(row)) {
      const sorted = [...s.payments].sort((a, b) => a.date.getTime() - b.date.getTime());
      const used = new Set<string>();
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
          const a = sorted[i]!;
          const b = sorted[j]!;
          if (b.date.getTime() - a.date.getTime() > DUPLICATE_PAYMENT_DAYS * DAY_MS) break;
          if (cents(a.amount) !== cents(b.amount) || used.has(a.id) || used.has(b.id)) continue;
          const lo = a.date.getTime() - 90 * DAY_MS;
          const hi = b.date.getTime() + 30 * DAY_MS;
          const invoices = s.invoices.filter(
            (inv) =>
              cents(inv.total) === cents(a.amount) &&
              inv.issueDate &&
              inv.issueDate.getTime() >= lo &&
              inv.issueDate.getTime() <= hi,
          ).length;
          if (invoices >= 2) continue;
          used.add(a.id);
          used.add(b.id);
          out.push({
            key: `duplicate_payment:${s.idno}:${[a.id, b.id].sort().join(",")}`,
            type: "duplicate_payment",
            idno: s.idno,
            name,
            amount: a.amount,
            date: iso(b.date),
            documents: [a.document, b.document],
            side: "purchase",
          });
        }
      }
    }

    // 5. Invoices unpaid > 30 days after matching, while we owe them overall.
    if (input.matchingRan && row && row.state === "we_owe") {
      const owed = cents(row.purchaseNet) + Math.max(-cents(row.openingBalance), 0);
      const offsets = creditNoteOffsets(
        s.invoices,
        new Map([...paidByInvoice].map(([id, c]) => [id, mdl(c)])),
      );
      const open = s.invoices
        .filter(
          (inv) =>
            !inv.paidOnSpot &&
            inv.issueDate &&
            isSupplierInvoiceDue(chisinauDaysSince(inv.issueDate, input.now), input.supplierTermDays ?? STALE_DAYS),
        )
        .map((inv) => ({
          inv,
          left: cents(inv.total) - (paidByInvoice.get(inv.id) ?? 0) - cents(offsets.get(inv.id) ?? 0),
        }))
        .filter((x) => x.left > 0)
        .sort((a, b) => a.inv.issueDate!.getTime() - b.inv.issueDate!.getTime());
      const sum = open.reduce((t, x) => t + x.left, 0);
      const amount = Math.min(sum, owed);
      if (open.length > 0 && amount > 0) {
        const oldest = open[0]!.inv.issueDate!;
        out.push({
          key: `supplier_unpaid:${s.idno}:${open[0]!.inv.id}`,
          type: "supplier_unpaid",
          idno: s.idno,
          name,
          amount: mdl(amount),
          date: iso(oldest),
          documents: docsOf(open.map((x) => x.inv.document)),
          count: open.length,
          ageDays: Math.floor((nowMs - oldest.getTime()) / DAY_MS),
          side: "purchase",
        });
      }
    }

    // 6. Payments with no invoice linked after 30 days.
    if (input.matchingRan && !quietParty(row)) {
      const lonely = s.payments
        .filter((p) => !linked.has(p.id) && nowMs - p.date.getTime() > STALE_DAYS * DAY_MS)
        .sort((a, b) => a.date.getTime() - b.date.getTime());
      if (lonely.length > 0) {
        out.push({
          key: `payment_unmatched:${s.idno}:${lonely[0]!.id}`,
          type: "payment_unmatched",
          idno: s.idno,
          name,
          amount: mdl(lonely.reduce((t, p) => t + cents(p.amount), 0)),
          date: iso(lonely[0]!.date),
          documents: docsOf(lonely.map((p) => p.document)),
          count: lonely.length,
          ageDays: Math.floor((nowMs - lonely[0]!.date.getTime()) / DAY_MS),
          side: "purchase",
        });
      }
    }

    // 11. Confirmed links above the invoice total (e.g. total lowered on refetch).
    for (const inv of s.invoices) {
      const total = cents(inv.total);
      const linkedSum = paidByInvoice.get(inv.id) ?? 0;
      if (total <= 0 || linkedSum <= total || inv.paidOnSpot) continue;
      out.push({
        key: `over_allocated:${s.idno}:${inv.id}`,
        type: "over_allocated",
        idno: s.idno,
        name,
        amount: mdl(linkedSum - total),
        date: iso(inv.issueDate),
        documents: [inv.document],
        side: "purchase",
      });
    }

    // 13. «Бумажная накладная похожа на e-Factura»: the same delivery entered by hand and
    // later received as an e-Factura counts twice.
    const efacturas = s.invoices.filter((i) => i.source !== "paper" && i.issueDate);
    for (const paper of s.invoices) {
      if (paper.source !== "paper" || !paper.issueDate) continue;
      const twin = efacturas.find(
        (e) =>
          Math.abs(cents(e.total) - cents(paper.total)) <= 1 &&
          Math.abs(e.issueDate!.getTime() - paper.issueDate!.getTime()) <= PAPER_LIKE_EFACTURA_DAYS * DAY_MS + DAY_MS / 2,
      );
      if (!twin) continue;
      out.push({
        key: `paper_like_efactura:${s.idno}:${paper.id}`,
        type: "paper_like_efactura",
        idno: s.idno,
        name,
        amount: paper.total,
        date: iso(paper.issueDate),
        documents: [paper.document, twin.document],
        side: "purchase",
      });
    }

    // 12. Stale confirmed links on this supplier's invoices.
    const invIds = new Set(s.invoices.map((i) => i.id));
    const stale = s.allocations.filter(
      (a) => a.status === "confirmed" && a.staleReason && invIds.has(a.invoiceId) && !staleSeen.has(staleKey(a)),
    );
    pushStale(s.idno, name, stale);

    // 10. Invoice paid on the spot (B/f) and by a bank transfer of the same amount.
    const seen = new Set<string>();
    for (const inv of s.invoices) {
      if (!inv.paidOnSpot || inv.paidInCash) continue;
      const at = (inv.receiptDate ?? inv.issueDate)?.getTime();
      const direct = bankLinkedToSpot.filter((a) => a.invoiceId === inv.id).map((a) => a.paymentId);
      const sameAmount =
        at == null
          ? []
          : s.payments
              .filter(
                (p) =>
                  p.kind === "bank" &&
                  !linkedElsewhere.get(p.id)?.some((invId) => invId !== inv.id && !spot.has(invId)) &&
                  cents(p.amount) === cents(inv.total) &&
                  Math.abs(p.date.getTime() - at) <= 30 * DAY_MS,
              )
              .map((p) => p.id);
      for (const paymentId of [...new Set([...direct, ...sameAmount])]) {
        if (seen.has(paymentId)) continue;
        seen.add(paymentId);
        const p = s.payments.find((x) => x.id === paymentId);
        out.push({
          key: `receipt_and_bank:${inv.id}:${paymentId}`,
          type: "receipt_and_bank",
          idno: s.idno,
          name,
          amount: inv.total,
          date: iso(p?.date ?? inv.issueDate),
          documents: [inv.document, p?.document ?? "—"],
          side: "purchase",
        });
        break;
      }
    }
  }

  // 12b. Stale links whose invoice is gone: reported on the payment's supplier.
  for (const s of input.suppliers.values()) {
    const stale = s.allocations.filter((a) => a.status === "confirmed" && a.staleReason && !staleSeen.has(staleKey(a)));
    pushStale(s.idno, nameOf(input, rows, s.idno), stale);
  }

  // 7. Card purchases not attributed to anyone.
  if (input.cards.unattributedCount > 0) {
    out.push({
      key: `card_unattributed:${stableHash([...new Set(input.cards.merchantKeys ?? [])])}`,
      type: "card_unattributed",
      idno: null,
      name: null,
      amount: input.cards.unattributedSum,
      date: null,
      documents: [],
      count: input.cards.unattributedCount,
      side: "purchase",
    });
  }

  // 8. Low-confidence sales auto-matches, grouped per buyer.
  const lowByIdno = new Map<string, LowConfidenceSale[]>();
  const lowSince = new Date(input.now);
  lowSince.setUTCMonth(lowSince.getUTCMonth() - LOW_CONFIDENCE_MONTHS);
  for (const l of input.lowConfidenceSales) {
    if (l.confidence >= LOW_CONFIDENCE || l.date.getTime() < lowSince.getTime()) continue;
    const list = lowByIdno.get(l.idno) ?? [];
    list.push(l);
    lowByIdno.set(l.idno, list);
  }
  for (const [idno, list] of lowByIdno) {
    const sorted = [...list].sort((a, b) => b.date.getTime() - a.date.getTime());
    const oldest = [...list].sort(
      (a, b) => a.date.getTime() - b.date.getTime() || a.allocationId.localeCompare(b.allocationId),
    )[0]!;
    out.push({
      key: `low_confidence_sales:${idno}:${oldest.allocationId}`,
      type: "low_confidence_sales",
      idno,
      name: rows.get(idno)?.name ?? list[0]!.name ?? input.names?.get(idno) ?? null,
      amount: mdl(list.reduce((t, l) => t + cents(l.amount), 0)),
      date: iso(sorted[0]!.date),
      documents: docsOf([...new Set(sorted.map((l) => l.document))]),
      count: list.length,
      confidence: Math.min(...list.map((l) => l.confidence)),
      side: "sales",
    });
  }

  // 9. VAT anomalies.
  for (const inv of input.vatSales) {
    const reason = salesVatAnomaly(inv);
    if (!reason) continue;
    out.push({
      key: `vat_anomaly:sales:${inv.idno ?? "-"}:${inv.id ?? inv.document}`,
      type: "vat_anomaly",
      idno: inv.idno,
      name: inv.idno ? nameOf(input, rows, inv.idno) : null,
      amount: inv.vat ?? 0,
      date: iso(inv.date),
      documents: [inv.document],
      side: "sales",
      vatReason: reason,
    });
  }
  for (const inv of input.vatPurchases) {
    const reason = purchaseVatAnomaly(inv);
    if (!reason) continue;
    out.push({
      key: `vat_anomaly:purchase:${inv.idno ?? "-"}:${inv.id ?? inv.document}`,
      type: "vat_anomaly",
      idno: inv.idno,
      name: inv.idno ? nameOf(input, rows, inv.idno) : null,
      amount: inv.vat ?? 0,
      date: iso(inv.date),
      documents: [inv.document],
      side: "purchase",
      vatReason: reason,
    });
  }

  // «Чек раньше фактуры» / «Один чек на две фактуры»: our invoices closed by a B/f
  // receipt from the invoice XML. The money is not touched (it is what the invoice
  // says); the owner / accountant decides.
  const receipts = (input.salesReceipts ?? []).filter((r) => r.idno && r.receiptRef && r.receiptDate && r.issueDate);
  const live = (r: SalesReceiptInvoice) => !isBeforeStart(cut, r.idno, r.issueDate);
  for (const r of receipts) {
    if (!live(r)) continue;
    const early = chisinauDaysSince(r.receiptDate!, r.issueDate!);
    if (early < RECEIPT_EARLY_DAYS || !DATED_REF.test(r.receiptRef!)) continue;
    out.push({
      key: `receipt_early:${r.idno}:${r.id}`,
      type: "receipt_early",
      idno: r.idno,
      name: nameOf(input, rows, r.idno!),
      amount: r.total,
      date: iso(r.issueDate),
      documents: [r.document, r.receiptRef!.trim().slice(0, 80)],
      ageDays: early,
      side: "sales",
    });
  }
  const byReceipt = new Map<string, SalesReceiptInvoice[]>();
  for (const r of receipts) {
    if (!DATED_REF.test(r.receiptRef!)) continue;
    const k = `${r.idno}|${receiptRefKey(r.receiptRef!)}`;
    byReceipt.set(k, [...(byReceipt.get(k) ?? []), r]);
  }
  for (const group of byReceipt.values()) {
    if (group.length < 2 || !group.some(live)) continue;
    const sorted = [...group].sort((a, b) => a.issueDate!.getTime() - b.issueDate!.getTime());
    const first = sorted[0]!;
    out.push({
      key: `receipt_shared:${first.idno}:${stableHash(sorted.map((g) => g.id))}`,
      type: "receipt_shared",
      idno: first.idno,
      name: nameOf(input, rows, first.idno!),
      amount: mdl(sorted.reduce((t, g) => t + cents(g.total), 0)),
      date: iso(sorted[sorted.length - 1]!.issueDate),
      // Receipt text first, then the invoices.
      documents: [first.receiptRef!.trim().slice(0, 80), ...docsOf(sorted.map((g) => g.document))],
      count: sorted.length,
      side: "sales",
    });
  }

  const order = new Map<string, number>(
    [
      "duplicate_payment",
      "paper_like_efactura",
      "receipt_and_bank",
      "over_allocated",
      "stale_link",
      "duplicate_sale",
      "receipt_shared",
      "receipt_early",
      "supplier_overpaid",
      "vat_anomaly",
      "supplier_unpaid",
      "payment_unmatched",
      "payment_without_invoice",
      "low_confidence_sales",
      "card_unattributed",
    ].map((t, i) => [t, i]),
  );
  return out.sort(
    (a, b) => (order.get(a.type) ?? 99) - (order.get(b.type) ?? 99) || Math.abs(b.amount) - Math.abs(a.amount),
  );
}
