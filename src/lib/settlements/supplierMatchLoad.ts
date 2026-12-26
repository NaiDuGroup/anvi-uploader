/**
 * DB side of the supplier matching: loads payments / invoices / links per
 * supplier IDNO, runs the pure engine and stores suggestions, plus the
 * confirm / reject / manual / undo actions behind the API.
 *
 * Stale links: a link holds while its invoice is live and its payment is
 * still attributed to the invoice's IDNO (bank transfer counterparty or card
 * alias / name / amount attribution). Otherwise a suggested link is deleted
 * and a confirmed one gets `stale_reason` (shown as «Связь устарела», counts
 * nowhere). The pure context build recomputes staleness on every load; the DB
 * column is synced by `syncStaleSupplierAllocations` at the start of every
 * auto run, on the supplier card GET and before confirm / manual links.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { loadRefunds } from "@/lib/reconciliation/credits";
import { loadOperationalIdnos } from "@/lib/reconciliation/operational";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { supplierPaymentCents } from "./balance";
import { resolveCategory } from "./categories";
import {
  attributeCardPurchases,
  parseCardPurchase,
  receiptsNotCoveredByCard,
  type CardPurchase,
} from "./cardPurchases";
import {
  cardBankIdnos,
  loadCardNameBasis,
  loadCardPurchases,
  loadLivePurchases,
  loadManualCategories,
  refundedByTx,
  toSettlementPurchase,
  type PurchaseRow,
  type SettlementsInternals,
} from "./load";
import {
  capAllocation,
  creditNoteOffsets,
  invoicePaymentStatus,
  mayAutoConfirm,
  suggestSupplierMatches,
  type InvoicePaymentStatus,
  type SupplierAutoConfirmMode,
  type SmInvoice,
  type SmPayment,
  type SupplierAllocationStatus,
} from "./supplierMatch";
import { writeAudit, type AuditActor, type AuditEntry } from "./audit";
import type { CounterpartyCategoryCode } from "./types";
import { isBeforeStart, type Cutover } from "./cutover";
import { loadCutover } from "./cutoverLoad";
import { isPaperSource } from "@/lib/purchasing/paperInvoiceCore";
import { loadPaperInvoices, type PaperInvoiceDto } from "@/lib/purchasing/paperInvoices";
import { purchaseDocument } from "@/lib/purchasing/purchaseDocument";

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const cents = (n: number): number => Math.round(n * 100);

export interface SupplierSources {
  purchases: PurchaseRow[];
  debits: SettlementsInternals["debits"];
  cards: CardPurchase[];
  refundedByTx: ReadonlyMap<string, number>;
  categories: SettlementsInternals["categories"];
  ownIdno: string | null;
  /** «Сверка → Не клиенты»: service parties unless a manual category says otherwise (same rule as the balances). */
  operationalIdnos?: ReadonlySet<string>;
}

export interface SupplierInvoiceRow extends SmInvoice {
  document: string;
  supplierName: string | null;
  receiptRef: string | null;
  receiptMethod: string | null;
  receiptDate: Date | null;
  cashPaidAt?: Date | null;
  cashSource?: string | null;
  cashNote?: string | null;
  /** efactura | paper («Бумажная накладная»). */
  source?: string | null;
  /** Paper: checked by a person (null = «на проверке»). */
  reviewedAt?: Date | null;
}

export interface SupplierAllocationRow {
  id: string;
  paymentId: string;
  invoiceId: string;
  amount: number;
  status: SupplierAllocationStatus;
  confidence: number;
  reason: string | null;
  createdById: string | null;
  confirmedById: string | null;
  confirmedAt: Date | null;
  createdAt: Date;
  /** Why a link no longer holds (null = fine). Recomputed by `buildSupplierContexts`. */
  staleReason?: StaleReason | null;
  /** Invoice document / IDNO from the DB row (also for invoices that left the live set). */
  invoiceDocument?: string | null;
  invoiceIdno?: string | null;
}

export type StaleReason = "payment_moved" | "invoice_gone";

export interface SupplierContext {
  idno: string;
  name: string | null;
  /** Manual or built-in category (null = guessed / none). */
  category: CounterpartyCategoryCode | null;
  payments: SmPayment[];
  invoices: SupplierInvoiceRow[];
  allocations: SupplierAllocationRow[];
}

function asStatus(s: string): SupplierAllocationStatus {
  return s === "confirmed" || s === "rejected" ? s : "suggested";
}

function asStale(s: string | null | undefined): StaleReason | null {
  return s === "payment_moved" || s === "invoice_gone" ? s : null;
}

const DEBIT_SELECT = {
  id: true,
  amount: true,
  bookingDate: true,
  counterpartyIdno: true,
  counterpartyName: true,
  txTypeCode: true,
  documentNumber: true,
  purpose: true,
} satisfies Prisma.BankTransactionSelect;

/**
 * Everything the matching needs, for every supplier. `refundsFor` limits the
 * refund lookup to one IDNO's transfers (enough for a context built with
 * `only = {that IDNO}`: refunds only change the counted amount of bank
 * transfers to it, and the per-transfer sum is the same either way).
 */
export async function loadSupplierSources(options: { refundsFor?: string } = {}): Promise<SupplierSources> {
  const [purchases, debits, categories, refunds, company, operational] = await Promise.all([
    loadLivePurchases(),
    prisma.bankTransaction.findMany({
      where: { direction: "DEBIT", currency: "MDL", counterpartyIdno: { not: null } },
      select: DEBIT_SELECT,
    }),
    loadManualCategories(),
    options.refundsFor ? loadRefunds(prisma, options.refundsFor) : loadRefunds(prisma),
    getOrCreateCompanyProfile(),
    loadOperationalIdnos(),
  ]);
  const { cards } = await loadCardPurchases(purchases.map(toSettlementPurchase), categories);
  return {
    purchases,
    debits: debits.map((d) => ({ ...d, amount: num(d.amount) })),
    cards,
    refundedByTx: refundedByTx(refunds),
    categories,
    ownIdno: company.fiscalCode || null,
    operationalIdnos: operational,
  };
}

export interface SupplierScope {
  paymentIds: readonly string[];
  invoiceIds: readonly string[];
  /** Load refunds of the in-scope bank transfers (needed for counted payment amounts). */
  refunds?: boolean;
}

/**
 * `SupplierSources` cut down to the given payments and invoices: correct for
 * `buildLinkIndex` / `staleReasonOf` on those ids and for their own payment
 * amounts — a few indexed queries instead of every invoice, debit, card
 * purchase and refund. Card attribution: alias and name match only need the
 * card itself; an amount match depends on every other card purchase and
 * invoice, so when an in-scope card purchase has neither, null is returned
 * and the caller must use `loadSupplierSources()`. B/f «paid on the spot»
 * needs every card of the supplier too — callers check receipts themselves.
 */
export async function loadScopedSupplierSources(scope: SupplierScope): Promise<SupplierSources | null> {
  const paymentIds = [...new Set(scope.paymentIds)];
  const invoiceIds = [...new Set(scope.invoiceIds)];
  const [purchases, txs, categories, company, operational] = await Promise.all([
    invoiceIds.length > 0 ? loadLivePurchases({ id: { in: invoiceIds } }) : Promise.resolve([]),
    paymentIds.length > 0
      ? prisma.bankTransaction.findMany({
          where: { id: { in: paymentIds }, direction: "DEBIT", currency: "MDL" },
          select: DEBIT_SELECT,
        })
      : Promise.resolve([]),
    loadManualCategories(),
    getOrCreateCompanyProfile(),
    loadOperationalIdnos(),
  ]);

  // Same split as the full load: debits with a fiscal code are bank rows,
  // those without one / to a bank are card purchases when the purpose parses.
  const bankIdnos = cardBankIdnos(categories);
  const cardTxs = txs.flatMap((t) => {
    if (t.purpose == null || (t.counterpartyIdno != null && !bankIdnos.has(t.counterpartyIdno))) return [];
    const parsed = parseCardPurchase(t.purpose);
    return parsed ? [{ tx: t, merchantKey: parsed.merchantKey }] : [];
  });
  let cards: CardPurchase[] = [];
  if (cardTxs.length > 0) {
    const aliases = await prisma.cardMerchantAlias.findMany({
      where: { merchantKey: { in: [...new Set(cardTxs.map((c) => c.merchantKey))] } },
      select: { merchantKey: true, idno: true },
    });
    const aliased = new Set(aliases.map((a) => a.merchantKey));
    const basis = cardTxs.some((c) => !aliased.has(c.merchantKey))
      ? await loadCardNameBasis(categories)
      : { excluded: new Set<string>(), candidates: [] };
    cards = attributeCardPurchases({
      debits: cardTxs.map(({ tx }) => ({ id: tx.id, amount: num(tx.amount), bookingDate: tx.bookingDate, purpose: tx.purpose })),
      aliases,
      names: basis.candidates,
      invoices: [],
      excludedIdnos: basis.excluded,
    });
    // Not aliased, no unique name: the amount match decides → needs the full load.
    if (cards.some((c) => !c.ignored && c.source === null)) return null;
  }

  const debits = txs.filter((t) => t.counterpartyIdno != null);
  const refunded = new Map<string, number>();
  if (scope.refunds) {
    const owners = [...new Set(debits.map((d) => d.counterpartyIdno!))];
    const lists = await Promise.all(owners.map((o) => loadRefunds(prisma, o)));
    // Each list holds the whole per-transfer refund sum: overwrite, never add.
    for (const l of lists) for (const [id, v] of refundedByTx(l)) refunded.set(id, v);
  }
  return {
    purchases,
    debits: debits.map((d) => ({ ...d, amount: num(d.amount) })),
    cards,
    refundedByTx: refunded,
    categories,
    ownIdno: company.fiscalCode || null,
    operationalIdnos: operational,
  };
}

export async function loadSupplierAllocations(
  where: Prisma.SupplierPaymentAllocationWhereInput = {},
): Promise<SupplierAllocationRow[]> {
  const rows = await prisma.supplierPaymentAllocation.findMany({
    where,
    include: { purchaseInvoice: { select: { seria: true, number: true, supplierIdno: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    paymentId: r.bankTransactionId,
    invoiceId: r.purchaseInvoiceId,
    amount: num(r.amount),
    status: asStatus(r.status),
    confidence: r.confidence,
    reason: r.reason,
    createdById: r.createdById,
    confirmedById: r.confirmedById,
    confirmedAt: r.confirmedAt,
    createdAt: r.createdAt,
    staleReason: asStale(r.staleReason),
    invoiceDocument: r.purchaseInvoice ? purchaseDocument(r.purchaseInvoice.seria, r.purchaseInvoice.number) : null,
    invoiceIdno: r.purchaseInvoice?.supplierIdno ?? null,
  }));
}

function resolved(idno: string, src: SupplierSources) {
  return resolveCategory({
    idno,
    manual: src.categories.get(idno)?.category ?? null,
    hasPurchaseInvoices: true,
    hasSalesInvoices: false,
    operational: src.operationalIdnos?.has(idno) ?? false,
  });
}

function categoryOf(idno: string, src: SupplierSources): CounterpartyCategoryCode | null {
  const r = resolved(idno, src);
  return r.source === "manual" || r.source === "default" ? r.category : null;
}

/** Service party (tax, bank, own, staff, no_efactura, operational IDNO) or our own IDNO: never matched (a courier is: its invoices vs our transfers). */
export function isSupplierMatchSkipped(idno: string, src: SupplierSources): boolean {
  if (src.ownIdno && idno === src.ownIdno) return true;
  return resolved(idno, src).service;
}

export interface SupplierLinkIndex {
  /** Live invoice → supplier IDNO. */
  invoiceIdno: Map<string, string>;
  /** Payment (bank debit / card purchase) → IDNO it is attributed to now (null = nobody). */
  paymentIdno: Map<string, string | null>;
}

/** Where every invoice and payment belongs right now (before any skip). */
export function buildLinkIndex(src: SupplierSources): SupplierLinkIndex {
  const invoiceIdno = new Map<string, string>();
  for (const p of src.purchases) if (p.supplierIdno) invoiceIdno.set(p.id, p.supplierIdno);
  const paymentIdno = new Map<string, string | null>();
  for (const d of src.debits) paymentIdno.set(d.id, d.counterpartyIdno?.trim() || null);
  for (const c of src.cards) paymentIdno.set(c.debitId, c.ignored ? null : c.idno || null);
  return { invoiceIdno, paymentIdno };
}

/** Why a suggested / confirmed link no longer holds; null when it does (rejected links never go stale). */
export function staleReasonOf(
  a: Pick<SupplierAllocationRow, "paymentId" | "invoiceId" | "status">,
  index: SupplierLinkIndex,
): StaleReason | null {
  if (a.status === "rejected") return null;
  const invIdno = index.invoiceIdno.get(a.invoiceId);
  if (!invIdno) return "invoice_gone";
  if ((index.paymentIdno.get(a.paymentId) ?? null) !== invIdno) return "payment_moved";
  return null;
}

/** Groups payments, invoices and links by supplier IDNO (service parties and our own IDNO skipped). */
export function buildSupplierContexts(
  src: SupplierSources,
  allocations: readonly SupplierAllocationRow[],
  only?: ReadonlySet<string>,
): Map<string, SupplierContext> {
  const ctxs = new Map<string, SupplierContext>();
  const skip = (idno: string): boolean => {
    if (only && !only.has(idno)) return true;
    return isSupplierMatchSkipped(idno, src);
  };
  const get = (idno: string, name: string | null): SupplierContext => {
    let c = ctxs.get(idno);
    if (!c) {
      c = {
        idno,
        name: src.categories.get(idno)?.name?.trim() || null,
        category: categoryOf(idno, src),
        payments: [],
        invoices: [],
        allocations: [],
      };
      ctxs.set(idno, c);
    }
    if (!c.name && name?.trim()) c.name = name.trim();
    return c;
  };

  const attributed = src.cards.filter((c) => c.idno);
  const cardIds = new Set(attributed.map((c) => c.debitId));

  // B/f receipts absorbed by a card payment are paid by that card (a link is expected).
  const keptReceipts = new Set(
    receiptsNotCoveredByCard(
      src.purchases.flatMap((p) =>
        p.receiptSettledAt && p.supplierIdno
          ? [
              {
                document: p.id,
                supplierIdno: p.supplierIdno,
                amount: num(p.totalAmount),
                date: p.receiptSettledAt ?? p.issueDate ?? new Date(0),
              },
            ]
          : [],
      ),
      attributed.map((c) => ({ debitId: c.debitId, idno: c.idno!, amount: c.amount, date: c.purchaseDate })),
    ).map((r) => r.document),
  );

  for (const p of src.purchases) {
    if (!p.supplierIdno || skip(p.supplierIdno)) continue;
    const ctx = get(p.supplierIdno, p.supplierName);
    // A B/f receipt wins over a cash mark (the mark is refused on such invoices anyway).
    const paidInCash = Boolean(p.cashPaidAt) && !p.receiptSettledAt;
    ctx.invoices.push({
      id: p.id,
      seria: p.seria,
      number: p.number,
      document: purchaseDocument(p.seria, p.number),
      total: num(p.totalAmount),
      issueDate: p.issueDate,
      paidOnSpot: keptReceipts.has(p.id) || paidInCash,
      paidInCash,
      supplierName: p.supplierName,
      receiptRef: p.receiptRef,
      receiptMethod: p.receiptMethod,
      receiptDate: p.receiptSettledAt,
      cashPaidAt: paidInCash ? p.cashPaidAt : null,
      cashSource: paidInCash ? p.cashSource : null,
      cashNote: paidInCash ? p.cashNote : null,
      source: p.source ?? null,
      reviewedAt: p.reviewedAt ?? null,
    });
  }

  for (const d of src.debits) {
    if (!d.counterpartyIdno || cardIds.has(d.id) || skip(d.counterpartyIdno)) continue;
    const counted = supplierPaymentCents(d, src.refundedByTx);
    if (counted <= 0) continue;
    get(d.counterpartyIdno, d.counterpartyName).payments.push({
      id: d.id,
      amount: counted / 100,
      date: d.bookingDate,
      purpose: d.purpose,
      kind: "bank",
      document: d.documentNumber?.trim() || "—",
    });
  }
  for (const c of attributed) {
    if (skip(c.idno!) || c.amount <= 0) continue;
    get(c.idno!, null).payments.push({
      id: c.debitId,
      amount: Math.round(c.amount * 100) / 100,
      date: c.purchaseDate,
      purpose: c.purpose,
      kind: "card",
      document: c.merchantRaw,
    });
  }

  // A link belongs to its invoice's supplier and to its payment's current
  // supplier: a payment linked to a cancelled invoice or re-attributed to
  // another IDNO must still be seen as used (or as stale) on both sides.
  const index = buildLinkIndex(src);
  for (const a of allocations) {
    const row: SupplierAllocationRow = { ...a, staleReason: staleReasonOf(a, index) };
    const invIdno = index.invoiceIdno.get(a.invoiceId) ?? a.invoiceIdno ?? null;
    const payIdno = index.paymentIdno.get(a.paymentId) ?? null;
    const a1 = invIdno ? ctxs.get(invIdno) : undefined;
    const a2 = payIdno && payIdno !== invIdno ? ctxs.get(payIdno) : undefined;
    if (a1) a1.allocations.push(row);
    if (a2) a2.allocations.push(row);
  }
  return ctxs;
}

/** Links of a context as the engine sees them (stale confirmed links count nowhere). */
export function engineAllocations(ctx: SupplierContext) {
  return ctx.allocations
    .filter((a) => a.status !== "suggested")
    .map((a) => ({ paymentId: a.paymentId, invoiceId: a.invoiceId, amount: a.amount, status: a.status, stale: Boolean(a.staleReason) }));
}

/** Confirmed, non-stale amount per invoice (MDL). */
function confirmedByInvoice(ctx: SupplierContext): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of ctx.allocations) {
    if (a.status !== "confirmed" || a.staleReason) continue;
    out.set(a.invoiceId, (cents(out.get(a.invoiceId) ?? 0) + cents(a.amount)) / 100);
  }
  return out;
}

/**
 * Brings `stale_reason` in the DB in line with the current attribution:
 * deletes stale suggestions, marks / clears confirmed links. Returns the
 * allocation list as it is after the sync. Safe to call often (no-op when
 * nothing changed). Call after a card alias / category change too.
 */
export async function syncStaleSupplierAllocations(
  src?: SupplierSources,
  rows?: SupplierAllocationRow[],
): Promise<{ allocations: SupplierAllocationRow[]; deleted: number; marked: number; cleared: number }> {
  const sources = src ?? (await loadSupplierSources());
  const allocations = rows ?? (await loadSupplierAllocations());
  const index = buildLinkIndex(sources);
  const drop: string[] = [];
  const mark = new Map<StaleReason, string[]>();
  const clear: string[] = [];
  const out: SupplierAllocationRow[] = [];
  for (const a of allocations) {
    const reason = staleReasonOf(a, index);
    if (a.status === "suggested" && reason) {
      drop.push(a.id);
      continue;
    }
    if (a.status === "confirmed") {
      if (reason && reason !== (a.staleReason ?? null)) mark.set(reason, [...(mark.get(reason) ?? []), a.id]);
      else if (!reason && a.staleReason) clear.push(a.id);
    }
    out.push({ ...a, staleReason: a.status === "confirmed" ? reason : null });
  }
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  if (drop.length > 0) {
    ops.push(prisma.supplierPaymentAllocation.deleteMany({ where: { id: { in: drop }, status: "suggested" } }));
  }
  for (const [reason, ids] of mark) {
    ops.push(prisma.supplierPaymentAllocation.updateMany({ where: { id: { in: ids } }, data: { staleReason: reason } }));
  }
  if (clear.length > 0) {
    ops.push(prisma.supplierPaymentAllocation.updateMany({ where: { id: { in: clear } }, data: { staleReason: null } }));
  }
  if (ops.length > 0) await prisma.$transaction(ops);
  return {
    allocations: out,
    deleted: drop.length,
    marked: [...mark.values()].reduce((n, l) => n + l.length, 0),
    cleared: clear.length,
  };
}

/* ------------------------------------------------------------------ */
/* Auto-match                                                          */
/* ------------------------------------------------------------------ */

export interface SupplierAutoMatchResult {
  processed: number;
  total: number;
  remaining: number;
  /** Pass back as `cursor` to continue; null when done. */
  nextCursor: string | null;
  suggested: number;
  confirmed: number;
}

/**
 * Replaces one supplier's suggestions with fresh ones; returns counts.
 * Auto-confirmed links are capped again with the DB totals inside the
 * transaction (as confirm / manual allocate do): if another link appeared
 * meanwhile, the rest stays a suggestion.
 */
async function matchOne(
  ctx: SupplierContext,
  mode: SupplierAutoConfirmMode = "all",
): Promise<{ suggested: number; confirmed: Array<{ invoiceId: string; paymentId: string; amount: number; reason: string; confidence: number }> }> {
  const suggestions = suggestSupplierMatches({
    payments: ctx.payments,
    invoices: ctx.invoices,
    allocations: engineAllocations(ctx),
  });
  const now = new Date();
  const invIds = ctx.invoices.map((i) => i.id);
  const payIds = ctx.payments.map((p) => p.id);
  const payById = new Map(ctx.payments.map((p) => [p.id, p]));
  const invById = new Map(ctx.invoices.map((i) => [i.id, i]));
  const confirmed: Array<{ invoiceId: string; paymentId: string; amount: number; reason: string; confidence: number }> = [];
  let suggested = 0;
  await prisma.$transaction(async (db) => {
    await db.supplierPaymentAllocation.deleteMany({
      where: {
        status: "suggested",
        OR: [{ purchaseInvoiceId: { in: invIds } }, { bankTransactionId: { in: payIds } }],
      },
    });
    const rows: Prisma.SupplierPaymentAllocationCreateManyInput[] = [];
    for (const s of suggestions) {
      let amount = s.amount;
      let auto = mayAutoConfirm(s, mode);
      if (auto) {
        const capped = capAllocation({
          requested: s.amount,
          paymentAmount: payById.get(s.paymentId)?.amount ?? 0,
          paymentAllocatedElsewhere: await confirmedElsewhere(db, { bankTransactionId: s.paymentId }, null),
          invoiceTotal: invById.get(s.invoiceId)?.total ?? 0,
          invoiceAllocatedElsewhere: await confirmedElsewhere(db, { purchaseInvoiceId: s.invoiceId }, null),
        });
        if (capped <= 0) continue;
        if (cents(capped) < cents(s.amount)) {
          auto = false;
          amount = capped;
        } else {
          // Visible to the next cap in this loop.
          await db.supplierPaymentAllocation.createMany({
            data: [
              {
                bankTransactionId: s.paymentId,
                purchaseInvoiceId: s.invoiceId,
                amount: new Prisma.Decimal(amount.toFixed(2)),
                status: "confirmed",
                confidence: s.confidence,
                reason: s.reason,
                confirmedAt: now,
              },
            ],
            skipDuplicates: true,
          });
          confirmed.push({ invoiceId: s.invoiceId, paymentId: s.paymentId, amount, reason: s.reason, confidence: s.confidence });
          continue;
        }
      }
      suggested += 1;
      rows.push({
        bankTransactionId: s.paymentId,
        purchaseInvoiceId: s.invoiceId,
        amount: new Prisma.Decimal(amount.toFixed(2)),
        status: "suggested",
        confidence: s.confidence,
        reason: s.reason,
        confirmedAt: null,
      });
    }
    if (rows.length > 0) await db.supplierPaymentAllocation.createMany({ data: rows, skipDuplicates: true });
  }, TX_OPTIONS);
  return { suggested, confirmed };
}

/**
 * Runs the engine over one IDNO or all suppliers in IDNO order, from `cursor`
 * (exclusive) until `budgetMs` is spent. Suggestions are replaced; confirmed
 * and rejected links stay.
 */
export async function runSupplierAutoMatch(options: {
  idno?: string | null;
  cursor?: string | null;
  budgetMs?: number;
  actor?: AuditActor | null;
}): Promise<SupplierAutoMatchResult> {
  const started = Date.now();
  const budget = options.budgetMs ?? 40_000;
  const only = options.idno ? new Set([options.idno]) : undefined;
  const [sources, loaded] = await Promise.all([loadSupplierSources(), loadSupplierAllocations()]);
  // Stale links first (all suppliers): re-attributed payments / cancelled invoices.
  const { allocations } = await syncStaleSupplierAllocations(sources, loaded);
  const ctxs = buildSupplierContexts(sources, allocations, only);
  // Suppliers with leftover suggestions are processed too, so they get cleared
  // even when no payment (or no invoice) is left.
  const idnos = [...ctxs.values()]
    .filter(
      (c) =>
        (c.invoices.length > 0 && c.payments.length > 0) || c.allocations.some((a) => a.status === "suggested"),
    )
    .map((c) => c.idno)
    .sort();
  let index = options.cursor ? idnos.findIndex((x) => x > options.cursor!) : 0;
  if (index < 0) index = idnos.length;

  let processed = 0;
  let suggested = 0;
  let confirmedCount = 0;
  const log: AuditEntry[] = [];
  let last: string | null = null;
  // Auto actions are logged as «Автоматически» (userId null) with who started the run.
  const startedBy = options.actor ? { startedBy: options.actor.name, startedById: options.actor.id } : {};
  while (index < idnos.length) {
    if (processed > 0 && Date.now() - started > budget) break;
    const ctx = ctxs.get(idnos[index]!)!;
    const r = await matchOne(ctx);
    suggested += r.suggested;
    confirmedCount += r.confirmed.length;
    const docOf = new Map(ctx.invoices.map((i) => [i.id, i.document]));
    for (const c of r.confirmed) {
      log.push({
        action: "auto_confirm",
        entityType: "purchase_invoice",
        entityId: c.invoiceId,
        counterpartyIdno: ctx.idno,
        amount: c.amount,
        details: {
          document: docOf.get(c.invoiceId),
          bankTransactionId: c.paymentId,
          reason: c.reason,
          confidence: c.confidence,
          ...startedBy,
        },
      });
    }
    last = ctx.idno;
    processed += 1;
    index += 1;
  }
  const remaining = idnos.length - index;
  log.push({
    action: "supplier_auto_match",
    entityType: "run",
    counterpartyIdno: options.idno ?? null,
    details: { processed, suggested, confirmed: confirmedCount, remaining, total: idnos.length, ...startedBy },
  });
  await writeAudit(null, log);
  return {
    processed,
    total: idnos.length,
    remaining,
    nextCursor: remaining > 0 ? last : null,
    suggested,
    confirmed: confirmedCount,
  };
}

/** What started an automatic «Подобрать» (journal text). */
export type SupplierAutoTrigger = "bank_import" | "category" | "purchase_sync" | "payables";

export interface SupplierTouch {
  /** Suppliers named directly (e.g. a category change). */
  idnos?: Iterable<string | null | undefined>;
  /** New / changed bank debits: their supplier now (transfer counterparty or card attribution). */
  paymentIds?: Iterable<string>;
  /** New / changed purchase invoices: their supplier. */
  invoiceIds?: Iterable<string>;
}

/** Pure: the supplier IDNOs a change touches (unknown ids and nobody-attributed payments are dropped). */
export function touchedSupplierIdnos(touch: SupplierTouch, index: SupplierLinkIndex): Set<string> {
  const out = new Set<string>();
  for (const i of touch.idnos ?? []) if (i?.trim()) out.add(i.trim());
  for (const id of touch.paymentIds ?? []) {
    const idno = index.paymentIdno.get(id);
    if (idno) out.add(idno);
  }
  for (const id of touch.invoiceIds ?? []) {
    const idno = index.invoiceIdno.get(id);
    if (idno) out.add(idno);
  }
  return out;
}

export interface SupplierAutoRunResult {
  processed: number;
  suggested: number;
  confirmed: number;
  idnos: string[];
}

/**
 * «Подобрать» that nobody pressed: after a bank import, a category change to
 * supplier / courier, or a purchase sync that added invoices. Only the touched
 * suppliers are matched; suggestions are replaced as in the manual run,
 * confirmed and rejected links stay. Auto-confirms ONLY the invoice number
 * cited in the purpose with the exact amount (`cited_exact`); everything else
 * stays a suggestion. Idempotent. Never throws: a failure is logged and
 * null is returned, so the import / sync that called it goes on.
 */
export async function runSupplierAutoMatchFor(
  touch: SupplierTouch,
  trigger: SupplierAutoTrigger,
): Promise<SupplierAutoRunResult | null> {
  const hasAny = (it: Iterable<unknown> | undefined) => {
    if (!it) return false;
    for (const _ of it) return true;
    return false;
  };
  if (!hasAny(touch.idnos) && !hasAny(touch.paymentIds) && !hasAny(touch.invoiceIds)) {
    return { processed: 0, suggested: 0, confirmed: 0, idnos: [] };
  }
  try {
    const [sources, loaded] = await Promise.all([loadSupplierSources(), loadSupplierAllocations()]);
    const wanted = touchedSupplierIdnos(touch, buildLinkIndex(sources));
    if (wanted.size === 0) return { processed: 0, suggested: 0, confirmed: 0, idnos: [] };
    const { allocations } = await syncStaleSupplierAllocations(sources, loaded);
    const ctxs = buildSupplierContexts(sources, allocations, wanted);
    const list = [...ctxs.values()]
      .filter((c) => (c.invoices.length > 0 && c.payments.length > 0) || c.allocations.some((a) => a.status === "suggested"))
      .sort((a, b) => a.idno.localeCompare(b.idno));
    let suggested = 0;
    let confirmed = 0;
    const log: AuditEntry[] = [];
    for (const ctx of list) {
      const r = await matchOne(ctx, "cited_exact");
      suggested += r.suggested;
      confirmed += r.confirmed.length;
      const docOf = new Map(ctx.invoices.map((i) => [i.id, i.document]));
      for (const c of r.confirmed) {
        log.push({
          action: "auto_confirm",
          entityType: "purchase_invoice",
          entityId: c.invoiceId,
          counterpartyIdno: ctx.idno,
          amount: c.amount,
          details: {
            document: docOf.get(c.invoiceId),
            bankTransactionId: c.paymentId,
            reason: c.reason,
            confidence: c.confidence,
            trigger,
          },
        });
      }
    }
    const idnos = list.map((c) => c.idno);
    if (list.length > 0) {
      log.push({
        action: "supplier_auto_match",
        entityType: "run",
        counterpartyIdno: idnos.length === 1 ? idnos[0]! : null,
        details: { processed: list.length, suggested, confirmed, remaining: 0, total: list.length, trigger, auto: true },
      });
      await writeAudit(null, log);
    }
    return { processed: list.length, suggested, confirmed, idnos };
  } catch (error) {
    console.error(`[supplier-match] automatic run after ${trigger} failed:`, error);
    return null;
  }
}

export type SeemsPaidDecision = "confirm" | "reject";

export interface SeemsPaidDecisionResult {
  /** confirmed / rejected now; already_confirmed: the automatic run confirmed it (cited number + exact amount). */
  outcome: "confirmed" | "rejected" | "already_confirmed";
  allocationId: string;
}

export class SeemsPaidDecisionError extends Error {
  constructor(public code: "invoice_not_found" | "link_not_found" | "already_confirmed" | "match_failed") {
    super(code);
  }
}

/**
 * «Подтвердить оплату» / «Не эта оплата» on «Кому мы должны» for an invoice whose
 * evidence is an unlinked payment citing its number (no suggestion row yet): the
 * supplier's automatic matching runs first (`cited_exact`: only a cited number with the
 * exact amount is confirmed by itself), then the suggestion for that payment + invoice
 * is confirmed or rejected through the usual actions (journal as there).
 */
export async function decideSeemsPaid(
  input: { invoiceId: string; paymentId: string; action: SeemsPaidDecision },
  actor: AuditActor | null,
): Promise<SeemsPaidDecisionResult> {
  const inv = await prisma.purchaseInvoice.findUnique({ where: { id: input.invoiceId }, select: { supplierIdno: true } });
  if (!inv?.supplierIdno) throw new SeemsPaidDecisionError("invoice_not_found");
  const find = () =>
    prisma.supplierPaymentAllocation.findUnique({
      where: { bankTransactionId_purchaseInvoiceId: { bankTransactionId: input.paymentId, purchaseInvoiceId: input.invoiceId } },
      select: { id: true, status: true, staleReason: true },
    });
  let row = await find();
  if (!row || row.status !== "suggested") {
    if (row?.status === "rejected") throw new SeemsPaidDecisionError("link_not_found");
    if (!row) {
      const run = await runSupplierAutoMatchFor({ idnos: [inv.supplierIdno] }, "payables");
      if (!run) throw new SeemsPaidDecisionError("match_failed");
      row = await find();
    }
  }
  if (!row || row.staleReason) throw new SeemsPaidDecisionError("link_not_found");
  if (row.status === "confirmed") {
    if (input.action === "confirm") return { outcome: "already_confirmed", allocationId: row.id };
    throw new SeemsPaidDecisionError("already_confirmed");
  }
  if (row.status !== "suggested") throw new SeemsPaidDecisionError("link_not_found");
  const r =
    input.action === "confirm" ? await confirmSupplierAllocations([row.id], actor) : await rejectSupplierAllocations([row.id], actor);
  if (r.done !== 1) throw new SeemsPaidDecisionError("link_not_found");
  return { outcome: input.action === "confirm" ? "confirmed" : "rejected", allocationId: row.id };
}

/* ------------------------------------------------------------------ */
/* Card DTO                                                            */
/* ------------------------------------------------------------------ */

export interface SupplierLinkDto {
  allocationId: string;
  paymentId: string;
  invoiceId: string;
  amount: number;
  status: SupplierAllocationStatus;
  confidence: number;
  reason: string | null;
  auto: boolean;
  paymentDate: string | null;
  paymentAmount: number | null;
  paymentKind: "bank" | "card" | null;
  paymentDocument: string | null;
  invoiceDocument: string | null;
  invoiceDate: string | null;
  invoiceTotal: number | null;
  /** Set when the link no longer holds («Связь устарела»). */
  staleReason: StaleReason | null;
}

/** A rejected suggestion: kept so the rejection can be seen and undone («Вернуть»). */
export interface SupplierRejectedLinkDto extends SupplierLinkDto {
  rejectedAt: string | null;
  rejectedById: string | null;
}

export interface SupplierInvoiceDto {
  id: string;
  document: string;
  issueDate: string | null;
  total: number;
  /** Confirmed links, capped at the total. */
  paid: number;
  /** Netted by credit notes of this supplier. */
  creditOffset: number;
  /** Confirmed links above the total (excluded from `paid`). */
  overAllocated: number;
  status: InvoicePaymentStatus;
  receiptRef: string | null;
  receiptMethod: string | null;
  /** «Оплачено наличными»: ISO date / till | owner | unknown / note; null when not marked. */
  cashPaidAt: string | null;
  cashSource: string | null;
  cashNote: string | null;
  links: SupplierLinkDto[];
  /** efactura | paper. */
  source: "efactura" | "paper";
  /** «Бумажная накладная»: photos, note, who entered / checked it (paper rows only). */
  paper?: PaperInvoiceDto | null;
}

export interface SupplierPaymentDto {
  id: string;
  date: string;
  amount: number;
  kind: "bank" | "card";
  document: string;
  purpose: string | null;
  /** Confirmed links. */
  allocated: number;
  links: SupplierLinkDto[];
}

export interface SupplierMatchCardResponse {
  idno: string;
  invoices: SupplierInvoiceDto[];
  payments: SupplierPaymentDto[];
  suggestions: SupplierLinkDto[];
  /** Confirmed links that no longer hold: shown with «Отвязать». */
  stale: SupplierLinkDto[];
  /** Rejected suggestions, newest first: shown collapsed with «Вернуть». */
  rejected: SupplierRejectedLinkDto[];
  counts: Record<InvoicePaymentStatus, number>;
}

/**
 * `cutover`: invoices dated before the party's start that are not fully paid
 * show «До начала учёта» instead of «Не оплачена» / «Частично».
 */
export function toSupplierCard(
  ctx: SupplierContext | undefined,
  idno: string,
  cutover?: Cutover | null,
): SupplierMatchCardResponse {
  const counts: Record<InvoicePaymentStatus, number> = {
    paid: 0,
    partial: 0,
    unpaid: 0,
    receipt: 0,
    cash: 0,
    credit: 0,
    before_start: 0,
  };
  if (!ctx) return { idno, invoices: [], payments: [], suggestions: [], stale: [], rejected: [], counts };
  const payById = new Map(ctx.payments.map((p) => [p.id, p]));
  const invById = new Map(ctx.invoices.map((i) => [i.id, i]));
  const link = (a: SupplierAllocationRow): SupplierLinkDto => {
    const p = payById.get(a.paymentId);
    const i = invById.get(a.invoiceId);
    return {
      allocationId: a.id,
      paymentId: a.paymentId,
      invoiceId: a.invoiceId,
      amount: a.amount,
      status: a.status,
      confidence: a.confidence,
      reason: a.reason,
      auto: a.createdById == null,
      paymentDate: p ? p.date.toISOString() : null,
      paymentAmount: p ? p.amount : null,
      paymentKind: p?.kind ?? null,
      paymentDocument: p?.document ?? null,
      invoiceDocument: i?.document ?? a.invoiceDocument ?? null,
      invoiceDate: i?.issueDate?.toISOString() ?? null,
      invoiceTotal: i?.total ?? null,
      staleReason: a.staleReason ?? null,
    };
  };
  const live = ctx.allocations.filter((a) => a.status !== "rejected" && !a.staleReason);
  const offsets = creditNoteOffsets(ctx.invoices, confirmedByInvoice(ctx));
  const invoices: SupplierInvoiceDto[] = [...ctx.invoices]
    .sort((a, b) => (b.issueDate?.getTime() ?? 0) - (a.issueDate?.getTime() ?? 0))
    .map((i) => {
      const links = live.filter((a) => a.invoiceId === i.id).map(link);
      const linked = links.filter((l) => l.status === "confirmed").reduce((s, l) => s + cents(l.amount), 0);
      const cap = Math.max(cents(i.total), 0);
      const paid = Math.min(linked, cap) / 100;
      const creditOffset = offsets.get(i.id) ?? 0;
      let status: InvoicePaymentStatus = invoicePaymentStatus(i.total, paid, i.paidOnSpot, creditOffset, i.paidInCash ?? false);
      if ((status === "unpaid" || status === "partial") && isBeforeStart(cutover, idno, i.issueDate)) {
        status = "before_start";
      }
      counts[status] += 1;
      return {
        id: i.id,
        document: i.document,
        issueDate: i.issueDate?.toISOString() ?? null,
        total: i.total,
        paid,
        creditOffset,
        overAllocated: Math.max(linked - cap, 0) / 100,
        status,
        receiptRef: i.receiptRef,
        receiptMethod: i.receiptMethod,
        cashPaidAt: i.cashPaidAt?.toISOString() ?? null,
        cashSource: i.cashSource ?? null,
        cashNote: i.cashNote ?? null,
        links,
        source: isPaperSource(i.source) ? "paper" : "efactura",
      };
    });
  const payments: SupplierPaymentDto[] = [...ctx.payments]
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .map((p) => {
      const links = live.filter((a) => a.paymentId === p.id).map(link);
      return {
        id: p.id,
        date: p.date.toISOString(),
        amount: p.amount,
        kind: p.kind,
        document: p.document,
        purpose: p.purpose,
        allocated: links.filter((l) => l.status === "confirmed").reduce((s, l) => s + cents(l.amount), 0) / 100,
        links,
      };
    });
  const suggestions = live
    .filter((a) => a.status === "suggested")
    .map(link)
    .sort((a, b) => b.confidence - a.confidence || (a.paymentDate ?? "").localeCompare(b.paymentDate ?? ""));
  const seenStale = new Set<string>();
  const stale = ctx.allocations
    .filter((a) => a.status === "confirmed" && a.staleReason && !seenStale.has(a.id) && seenStale.add(a.id))
    .map(link);
  const seenRejected = new Set<string>();
  const rejected = ctx.allocations
    .filter((a) => a.status === "rejected" && !seenRejected.has(a.id) && seenRejected.add(a.id))
    .sort((a, b) => (b.confirmedAt?.getTime() ?? 0) - (a.confirmedAt?.getTime() ?? 0))
    .map((a): SupplierRejectedLinkDto => ({
      ...link(a),
      rejectedAt: a.confirmedAt?.toISOString() ?? null,
      rejectedById: a.confirmedById,
    }));
  return { idno, invoices, payments, suggestions, stale, rejected, counts };
}

export async function loadSupplierCard(idno: string): Promise<SupplierMatchCardResponse> {
  const [sources, loaded, cutover] = await Promise.all([
    loadSupplierSources({ refundsFor: idno }),
    loadSupplierAllocations(),
    loadCutover(),
  ]);
  const { allocations } = await syncStaleSupplierAllocations(sources, loaded);
  const ctxs = buildSupplierContexts(sources, allocations, new Set([idno]));
  const card = toSupplierCard(ctxs.get(idno), idno, cutover);
  const paper = await loadPaperInvoices(card.invoices.filter((i) => i.source === "paper").map((i) => i.id));
  for (const inv of card.invoices) if (inv.source === "paper") inv.paper = paper.get(inv.id) ?? null;
  return card;
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

type Tx = Prisma.TransactionClient;

async function confirmedElsewhere(
  db: Tx,
  where: Prisma.SupplierPaymentAllocationWhereInput,
  excludeId: string | null,
): Promise<number> {
  const agg = await db.supplierPaymentAllocation.aggregate({
    where: { ...where, status: "confirmed", staleReason: null, ...(excludeId ? { id: { not: excludeId } } : {}) },
    _sum: { amount: true },
  });
  return num(agg._sum.amount);
}

type RefundCache = Map<string, Map<string, number>>;

/** Counted payment amount (refunds deducted for bank transfers); refunds cached per IDNO. */
async function paymentAmount(
  tx: { id: string; amount: Prisma.Decimal; counterpartyIdno: string | null },
  cache: RefundCache,
): Promise<number> {
  if (!tx.counterpartyIdno) return num(tx.amount);
  let byTx = cache.get(tx.counterpartyIdno);
  if (!byTx) {
    byTx = refundedByTx(await loadRefunds(prisma, tx.counterpartyIdno).catch(() => []));
    cache.set(tx.counterpartyIdno, byTx);
  }
  return Math.max(0, Math.round((num(tx.amount) - (byTx.get(tx.id) ?? 0)) * 100) / 100);
}

const TX_OPTIONS = { timeout: 30_000, maxWait: 10_000 };

export interface ActionResult {
  done: number;
  skipped: number;
  /** Why ids were skipped (id → reason), when known. */
  skippedReasons?: Record<string, string>;
}

/** Current attribution for everything, with all stale links synced first (so DB caps see them). */
async function freshIndex(): Promise<{ sources: SupplierSources; index: SupplierLinkIndex }> {
  const sources = await loadSupplierSources();
  await syncStaleSupplierAllocations(sources);
  return { sources, index: buildLinkIndex(sources) };
}

/**
 * `freshIndex` limited to the given payments / invoices: every link on them
 * is loaded, their other side (other invoices of the payment, other payments
 * of the invoice) joins the scope, and only those links are synced — that is
 * exactly the set the DB caps (`confirmedSums`) sum over. Falls back to
 * the full load when a card purchase in scope is attributed by amount, or
 * when `needsFull` says so for the scoped sources.
 */
export async function freshScopedIndex(
  seed: SupplierScope,
  needsFull?: (sources: SupplierSources) => boolean,
): Promise<{ sources: SupplierSources; index: SupplierLinkIndex; scoped: boolean }> {
  const or: Prisma.SupplierPaymentAllocationWhereInput[] = [];
  if (seed.paymentIds.length > 0) or.push({ bankTransactionId: { in: [...seed.paymentIds] } });
  if (seed.invoiceIds.length > 0) or.push({ purchaseInvoiceId: { in: [...seed.invoiceIds] } });
  const related = or.length > 0 ? await loadSupplierAllocations({ OR: or }) : [];
  const sources = await loadScopedSupplierSources({
    paymentIds: [...seed.paymentIds, ...related.map((a) => a.paymentId)],
    invoiceIds: [...seed.invoiceIds, ...related.map((a) => a.invoiceId)],
    refunds: seed.refunds,
  });
  if (!sources || needsFull?.(sources)) return { ...(await freshIndex()), scoped: false };
  await syncStaleSupplierAllocations(sources, related);
  return { sources, index: buildLinkIndex(sources), scoped: true };
}

/** Confirmed, non-stale sums (cents) per payment and per invoice: two queries instead of two per row. */
async function confirmedSums(
  db: Tx,
  paymentIds: readonly string[],
  invoiceIds: readonly string[],
): Promise<{ byPayment: Map<string, number>; byInvoice: Map<string, number> }> {
  const where = { status: "confirmed", staleReason: null } as const;
  const byPayment = new Map<string, number>();
  const byInvoice = new Map<string, number>();
  if (paymentIds.length > 0) {
    const rows = await db.supplierPaymentAllocation.groupBy({
      by: ["bankTransactionId"],
      where: { ...where, bankTransactionId: { in: [...new Set(paymentIds)] } },
      _sum: { amount: true },
    });
    for (const r of rows) byPayment.set(r.bankTransactionId, cents(num(r._sum.amount)));
  }
  if (invoiceIds.length > 0) {
    const rows = await db.supplierPaymentAllocation.groupBy({
      by: ["purchaseInvoiceId"],
      where: { ...where, purchaseInvoiceId: { in: [...new Set(invoiceIds)] } },
      _sum: { amount: true },
    });
    for (const r of rows) byInvoice.set(r.purchaseInvoiceId, cents(num(r._sum.amount)));
  }
  return { byPayment, byInvoice };
}

const addCents = (m: Map<string, number>, key: string, c: number) => m.set(key, (m.get(key) ?? 0) + c);

/** Fills the refund cache for these counterparties up front (in parallel, outside the transaction). */
async function warmRefunds(cache: RefundCache, idnos: ReadonlyArray<string | null>): Promise<void> {
  const todo = [...new Set(idnos.filter((i): i is string => Boolean(i) && !cache.has(i!)))];
  const lists = await Promise.all(todo.map((i) => loadRefunds(prisma, i).catch(() => [])));
  todo.forEach((i, k) => cache.set(i, refundedByTx(lists[k]!)));
}

export async function confirmSupplierAllocations(ids: string[], actor: AuditActor | null): Promise<ActionResult> {
  const log: AuditEntry[] = [];
  let done = 0;
  let skipped = 0;
  const skippedReasons: Record<string, string> = {};
  const refunds: RefundCache = new Map();
  const seed = await prisma.supplierPaymentAllocation.findMany({
    where: { id: { in: ids } },
    select: { bankTransactionId: true, purchaseInvoiceId: true, bankTransaction: { select: { counterpartyIdno: true } } },
  });
  const [{ index }] = await Promise.all([
    freshScopedIndex({ paymentIds: seed.map((r) => r.bankTransactionId), invoiceIds: seed.map((r) => r.purchaseInvoiceId) }),
    warmRefunds(
      refunds,
      seed.map((r) => r.bankTransaction.counterpartyIdno),
    ),
  ]);
  await prisma.$transaction(async (db) => {
    const rows = await db.supplierPaymentAllocation.findMany({
      where: { id: { in: ids }, status: "suggested" },
      include: {
        purchaseInvoice: {
          select: { totalAmount: true, supplierIdno: true, seria: true, number: true, cashPaidAt: true },
        },
        bankTransaction: { select: { id: true, amount: true, counterpartyIdno: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    skipped += ids.length - rows.length;
    // Rows are suggestions, so they are not in these sums; each confirm below adds to them.
    const sums = await confirmedSums(
      db,
      rows.map((r) => r.bankTransactionId),
      rows.map((r) => r.purchaseInvoiceId),
    );
    for (const r of rows) {
      // The payment must still belong to the invoice's supplier and the invoice be live.
      const stale = staleReasonOf({ paymentId: r.bankTransactionId, invoiceId: r.purchaseInvoiceId, status: "suggested" }, index);
      if (stale) {
        skipped += 1;
        skippedReasons[r.id] = stale;
        continue;
      }
      // Marked «Оплачено наличными» meanwhile: a bank / card link would count it twice.
      if (r.purchaseInvoice.cashPaidAt) {
        skipped += 1;
        skippedReasons[r.id] = "paid_in_cash";
        continue;
      }
      const amount = capAllocation({
        requested: num(r.amount),
        paymentAmount: await paymentAmount(r.bankTransaction, refunds),
        paymentAllocatedElsewhere: (sums.byPayment.get(r.bankTransactionId) ?? 0) / 100,
        invoiceTotal: num(r.purchaseInvoice.totalAmount),
        invoiceAllocatedElsewhere: (sums.byInvoice.get(r.purchaseInvoiceId) ?? 0) / 100,
      });
      if (amount <= 0) {
        skipped += 1;
        skippedReasons[r.id] = "fully_allocated";
        continue;
      }
      await db.supplierPaymentAllocation.update({
        where: { id: r.id },
        data: {
          status: "confirmed",
          amount: new Prisma.Decimal(amount.toFixed(2)),
          confirmedById: actor?.id ?? null,
          confirmedAt: new Date(),
        },
      });
      addCents(sums.byPayment, r.bankTransactionId, cents(amount));
      addCents(sums.byInvoice, r.purchaseInvoiceId, cents(amount));
      done += 1;
      log.push({
        action: "confirm",
        entityType: "purchase_invoice",
        entityId: r.purchaseInvoiceId,
        counterpartyIdno: r.purchaseInvoice.supplierIdno,
        amount,
        details: {
          document: purchaseDocument(r.purchaseInvoice.seria, r.purchaseInvoice.number),
          bankTransactionId: r.bankTransactionId,
          confidence: r.confidence,
          reason: r.reason,
        },
      });
    }
  }, TX_OPTIONS);
  await writeAudit(actor, log);
  return { done, skipped, skippedReasons };
}

export async function rejectSupplierAllocations(ids: string[], actor: AuditActor | null): Promise<ActionResult> {
  const seed = await prisma.supplierPaymentAllocation.findMany({
    where: { id: { in: ids } },
    select: { bankTransactionId: true, purchaseInvoiceId: true },
  });
  const { index } = await freshScopedIndex({
    paymentIds: seed.map((r) => r.bankTransactionId),
    invoiceIds: seed.map((r) => r.purchaseInvoiceId),
  });
  const found = await prisma.supplierPaymentAllocation.findMany({
    where: { id: { in: ids }, status: "suggested" },
    include: { purchaseInvoice: { select: { supplierIdno: true, seria: true, number: true } } },
  });
  // Stale suggestions were just deleted by the sync; never remember a rejection for them.
  const skippedReasons: Record<string, string> = {};
  const rows = found.filter((r) => {
    const stale = staleReasonOf({ paymentId: r.bankTransactionId, invoiceId: r.purchaseInvoiceId, status: "suggested" }, index);
    if (stale) skippedReasons[r.id] = stale;
    return !stale;
  });
  if (rows.length > 0) {
    await prisma.supplierPaymentAllocation.updateMany({
      where: { id: { in: rows.map((r) => r.id) }, status: "suggested" },
      data: { status: "rejected", confirmedById: actor?.id ?? null, confirmedAt: new Date() },
    });
  }
  await writeAudit(
    actor,
    rows.map((r) => ({
      action: "reject" as const,
      entityType: "purchase_invoice",
      entityId: r.purchaseInvoiceId,
      counterpartyIdno: r.purchaseInvoice.supplierIdno,
      amount: num(r.amount),
      details: {
        document: purchaseDocument(r.purchaseInvoice.seria, r.purchaseInvoice.number),
        bankTransactionId: r.bankTransactionId,
        confidence: r.confidence,
        reason: r.reason,
      },
    })),
  );
  return { done: rows.length, skipped: ids.length - rows.length, skippedReasons };
}

export class SupplierMatchError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

/**
 * Manual link of one payment to invoices. The payment must be a supplier
 * payment (bank transfer or attributed card purchase, not a fee) of a
 * matched supplier; each invoice must be a live invoice of that same IDNO,
 * not paid on the spot (B/f), with a positive total. Others are skipped.
 */
export async function manualSupplierAllocate(
  input: { bankTransactionId: string; allocations: Array<{ purchaseInvoiceId: string; amount: number }> },
  actor: AuditActor | null,
  /** Stage 4 (maib payment order matched to its statement row): own reason, the caller writes one journal entry. */
  opts: { reason?: string; audit?: boolean } = {},
): Promise<ActionResult> {
  const log: AuditEntry[] = [];
  let done = 0;
  let skipped = 0;
  const skippedReasons: Record<string, string> = {};
  const invoiceIds = input.allocations.map((a) => a.purchaseInvoiceId);
  // «Paid on the spot» (B/f) depends on every card of the supplier: such an invoice needs the full load.
  const { sources, index } = await freshScopedIndex(
    { paymentIds: [input.bankTransactionId], invoiceIds, refunds: true },
    (src) => src.purchases.some((p) => p.receiptSettledAt && invoiceIds.includes(p.id)),
  );
  const idno = index.paymentIdno.get(input.bankTransactionId) ?? null;
  const ctx = idno ? buildSupplierContexts(sources, [], new Set([idno])).get(idno) : undefined;
  const payment = ctx?.payments.find((p) => p.id === input.bankTransactionId);
  await prisma.$transaction(async (db) => {
    const tx = await db.bankTransaction.findUnique({
      where: { id: input.bankTransactionId },
      select: { id: true, amount: true, direction: true, counterpartyIdno: true, documentNumber: true },
    });
    if (!tx) throw new SupplierMatchError("payment_not_found");
    if (tx.direction !== "DEBIT") throw new SupplierMatchError("not_a_payment");
    if (!ctx || !payment) throw new SupplierMatchError("not_a_supplier_payment");
    const total = payment.amount;
    const invById = new Map(ctx.invoices.map((i) => [i.id, i]));
    const invoices = await db.purchaseInvoice.findMany({
      where: { id: { in: input.allocations.map((a) => a.purchaseInvoiceId) } },
      select: { id: true, totalAmount: true, supplierIdno: true, seria: true, number: true },
    });
    const byId = new Map(invoices.map((i) => [i.id, i]));
    // Existing links of this payment to these invoices + confirmed sums: 3 queries for all rows.
    const existingRows = await db.supplierPaymentAllocation.findMany({
      where: { bankTransactionId: tx.id, purchaseInvoiceId: { in: invoiceIds } },
      select: { purchaseInvoiceId: true, amount: true, status: true, staleReason: true },
    });
    /** What the existing link on an invoice adds to the confirmed sums (cents; 0 = none / not counted). */
    const counted = new Map(
      existingRows.map((r) => [r.purchaseInvoiceId, r.status === "confirmed" && !r.staleReason ? cents(num(r.amount)) : 0]),
    );
    const sums = await confirmedSums(db, [tx.id], invoiceIds);
    for (const a of input.allocations) {
      const inv = byId.get(a.purchaseInvoiceId);
      const live = invById.get(a.purchaseInvoiceId);
      const why = !inv
        ? "invoice_not_found"
        : !live || inv.supplierIdno !== ctx.idno
          ? "other_supplier_or_not_live"
          : live.paidInCash
            ? "paid_in_cash"
            : live.paidOnSpot
              ? "paid_on_spot"
              : num(inv.totalAmount) <= 0
                ? "not_positive"
                : null;
      if (why || !inv) {
        skipped += 1;
        skippedReasons[a.purchaseInvoiceId] = why ?? "invoice_not_found";
        continue;
      }
      // The existing link (if any) is replaced, so it is left out of «elsewhere».
      const own = counted.get(inv.id) ?? 0;
      const amount = capAllocation({
        requested: a.amount,
        paymentAmount: total,
        paymentAllocatedElsewhere: ((sums.byPayment.get(tx.id) ?? 0) - own) / 100,
        invoiceTotal: num(inv.totalAmount),
        invoiceAllocatedElsewhere: ((sums.byInvoice.get(inv.id) ?? 0) - own) / 100,
      });
      if (amount <= 0) {
        skipped += 1;
        skippedReasons[a.purchaseInvoiceId] = "fully_allocated";
        continue;
      }
      const data = {
        amount: new Prisma.Decimal(amount.toFixed(2)),
        status: "confirmed",
        confidence: 100,
        reason: opts.reason ?? "Связано вручную",
        staleReason: null,
        createdById: actor?.id ?? null,
        confirmedById: actor?.id ?? null,
        confirmedAt: new Date(),
      };
      await db.supplierPaymentAllocation.upsert({
        where: {
          bankTransactionId_purchaseInvoiceId: { bankTransactionId: tx.id, purchaseInvoiceId: inv.id },
        },
        create: { bankTransactionId: tx.id, purchaseInvoiceId: inv.id, ...data },
        update: data,
      });
      const delta = cents(amount) - own;
      addCents(sums.byPayment, tx.id, delta);
      addCents(sums.byInvoice, inv.id, delta);
      counted.set(inv.id, cents(amount));
      done += 1;
      log.push({
        action: "manual_allocate",
        entityType: "purchase_invoice",
        entityId: inv.id,
        counterpartyIdno: inv.supplierIdno ?? tx.counterpartyIdno,
        amount,
        details: { document: purchaseDocument(inv.seria, inv.number), bankTransactionId: tx.id, paymentDocument: tx.documentNumber },
      });
    }
    if (done > 0) {
      // Suggestions on this payment / these invoices are stale now.
      await db.supplierPaymentAllocation.deleteMany({
        where: {
          status: "suggested",
          OR: [
            { bankTransactionId: tx.id },
            { purchaseInvoiceId: { in: invoiceIds } },
          ],
        },
      });
    }
  }, TX_OPTIONS);
  if (opts.audit !== false) await writeAudit(actor, log);
  return { done, skipped, skippedReasons };
}

/** Removes a confirmed link (or forgets a rejection) so the auto-match may suggest again. */
export async function undoSupplierAllocation(id: string, actor: AuditActor | null): Promise<boolean> {
  const row = await prisma.supplierPaymentAllocation.findUnique({
    where: { id },
    include: { purchaseInvoice: { select: { supplierIdno: true, seria: true, number: true } } },
  });
  if (!row || row.status === "suggested") return false;
  await prisma.supplierPaymentAllocation.delete({ where: { id } });
  await writeAudit(actor, {
    action: "unconfirm",
    entityType: "purchase_invoice",
    entityId: row.purchaseInvoiceId,
    counterpartyIdno: row.purchaseInvoice.supplierIdno,
    amount: num(row.amount),
    details: {
      document: purchaseDocument(row.purchaseInvoice.seria, row.purchaseInvoice.number),
      bankTransactionId: row.bankTransactionId,
      previousStatus: row.status,
    },
  });
  return true;
}
