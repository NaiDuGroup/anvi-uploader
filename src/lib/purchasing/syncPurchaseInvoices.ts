import { Prisma } from "@prisma/client";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";
import { EFACTURA_STATUS, getEFacturaBuyerClient, type EFacturaClient } from "@/lib/efactura";
import { parseInvoiceXml, type ParsedInvoiceXml } from "@/lib/efactura/parseInvoiceXml";
import { PurchaseSyncFailure, type PurchaseSyncResult } from "./dto";
import { classifySyncFailure } from "./syncFailure";
import { normalizeLineName } from "./normalizeLineName";
import { purchaseCostsIncludeVat } from "./purchaseCostBasis";
import { PostLineFailure, postPurchaseLine, refreshInvoiceStatus, supplierKey } from "./postPurchaseLine";
import { findUnlinkedReceipts } from "./receiptLinking";
import {
  AUTO_POST_CONFIRMATIONS,
  isPostableKind,
  isStockTargetKind,
  PurchaseLineStatus,
  stockQuantityFromInvoice,
  StockTargetKind,
  type PurchaseStockUnit,
} from "./types";
import { unifiedVariantUnit } from "./unifiedStockTarget";
import { isConfidentMapping } from "./supplierRules";
import { applyPoliciesToInvoices } from "./supplierRulesApply";
import { rememberSupplierBankAccount } from "./supplierBankAccounts";
import { PAPER_SOURCE } from "./paperInvoiceCore";
import { runSupplierAutoMatchFor } from "@/lib/settlements/supplierMatchLoad";

/** Incoming statuses worth importing: sent to us, and signed by us. */
export const INCOMING_STATUSES: readonly number[] = [
  EFACTURA_STATUS.SENT_TO_BUYER,
  EFACTURA_STATUS.SIGNED_BUYER,
];

/** Normal sync window; older invoices only arrive through the history backfill. */
export const DEFAULT_LOOKBACK_DAYS = 45;
/** XML fetches per run — keeps a cron invocation well under its time limit. */
const MAX_DETAIL_FETCHES = 60;

function toNumber(raw: string | null): number | null {
  if (raw == null || raw.trim() === "") return null;
  const n: number = Number(raw.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function toDate(raw: string | null): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function decimalOrNull(n: number | null): Prisma.Decimal | null {
  return n == null ? null : new Prisma.Decimal(n);
}

/** Invoice header fields (supplier, dates, totals) parsed from its XML. */
export function purchaseHeaderFromXml(
  parsed: ParsedInvoiceXml,
  xml: string,
): Prisma.PurchaseInvoiceUpdateInput {
  const total: number | null = toNumber(parsed.totalAmount);
  const vat: number | null = toNumber(parsed.vatAmount);
  return {
    supplierIdno: parsed.supplierIdno,
    supplierName: parsed.supplierName,
    issueDate: toDate(parsed.issueDate),
    deliveryDate: toDate(parsed.deliveryDate),
    totalAmount: decimalOrNull(total),
    vatAmount: decimalOrNull(vat),
    totalExVat: decimalOrNull(total != null ? total - (vat ?? 0) : null),
    rawXml: xml,
    detailsFetchedAt: new Date(),
    ...purchaseReceiptFromXml(parsed, toDate(parsed.issueDate)),
  };
}

/**
 * Fiscal receipt (B/f) on a supplier invoice: we paid at the counter, so no
 * bank transfer will ever match it. Cleared when the XML carries none.
 */
export function purchaseReceiptFromXml(
  parsed: Pick<ParsedInvoiceXml, "settledByReceipt" | "receiptRef" | "receiptMethod" | "receiptDate">,
  issueDate: Date | null,
): {
  receiptRef: string | null;
  receiptMethod: string | null;
  receiptSettledAt: Date | null;
  receiptCheckedAt: Date;
} {
  if (!parsed.settledByReceipt) {
    return { receiptRef: null, receiptMethod: null, receiptSettledAt: null, receiptCheckedAt: new Date() };
  }
  const settledAt = parsed.receiptDate ? new Date(parsed.receiptDate) : issueDate ?? new Date();
  return {
    receiptRef: parsed.receiptRef?.slice(0, 500) ?? null,
    receiptMethod: parsed.receiptMethod,
    receiptSettledAt: settledAt,
    receiptCheckedAt: new Date(),
  };
}

/** `seria|number` of every «Бумажная накладная»: the e-Factura sync / backfill skip these keys. */
export async function loadPaperKeys(): Promise<Set<string>> {
  const rows = await prisma.purchaseInvoice.findMany({
    where: { source: PAPER_SOURCE },
    select: { seria: true, number: true },
  });
  return new Set(rows.map((r) => `${r.seria}|${r.number}`));
}

async function storeInvoiceDetails(
  invoiceId: string,
  parsed: ParsedInvoiceXml,
  xml: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.purchaseInvoice.update({
      where: { id: invoiceId },
      data: purchaseHeaderFromXml(parsed, xml),
    });

    const lines: Prisma.PurchaseInvoiceLineCreateManyInput[] = parsed.lines
      .map((l, position) => ({ l, position }))
      .filter(({ l }) => (l.name ?? "").trim() !== "")
      .map(({ l, position }) => {
        const name: string = (l.name ?? "").trim();
        const totalExVat: number = toNumber(l.totalWithoutVat) ?? 0;
        const lineVat: number = toNumber(l.vatAmount) ?? 0;
        return {
          invoiceId,
          position,
          name,
          normalizedName: normalizeLineName(name),
          unit: l.unit,
          quantity: new Prisma.Decimal(toNumber(l.quantity) ?? 0),
          unitPriceExVat: decimalOrNull(toNumber(l.unitPrice)),
          totalExVat: new Prisma.Decimal(totalExVat),
          vatRate: decimalOrNull(toNumber(l.vatRate)),
          vatAmount: new Prisma.Decimal(lineVat),
          total: new Prisma.Decimal(toNumber(l.total) ?? totalExVat + lineVat),
        };
      });
    // Existing lines keep their posting state; only missing positions are added.
    await tx.purchaseInvoiceLine.createMany({ data: lines, skipDuplicates: true });
    await refreshInvoiceStatus(tx, invoiceId);
  }, HEAVY_TX_OPTIONS);
}

export type AutoOutcome = "posted" | "ignored" | "review";

type AutoLinkDecision = { safe: boolean; receiptId: string | null };

/**
 * Guards against double stock when the workshop already entered this delivery
 * by hand: one hand receipt with the same quantity is linked automatically,
 * anything ambiguous is left for a person to decide.
 */
async function decideAutoLink(
  kind: StockTargetKind,
  targetId: string | null,
  expectedQuantity: number,
  invoiceDate: Date,
): Promise<AutoLinkDecision> {
  if (!isPostableKind(kind) || !targetId) return { safe: true, receiptId: null };
  const receipts = await findUnlinkedReceipts(prisma, kind, targetId, invoiceDate);
  if (receipts.length === 0) return { safe: true, receiptId: null };
  const [only] = receipts;
  if (receipts.length === 1 && only && Math.abs(only.quantity - expectedQuantity) < 0.001) {
    return { safe: true, receiptId: only.id };
  }
  return { safe: false, receiptId: null };
}

/**
 * Applies remembered supplier mappings to open lines. Rules confirmed by hand
 * at least {@link AUTO_POST_CONFIRMATIONS} times post automatically; anything
 * else (new rule, price jump) is left as a suggestion for the workshop admin.
 */
export async function applyMappings(invoiceId: string, costsIncludeVat: boolean): Promise<AutoOutcome[]> {
  const invoice = await prisma.purchaseInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    include: {
      lines: {
        where: { status: { in: [PurchaseLineStatus.Unmatched, PurchaseLineStatus.Suggested] } },
        orderBy: { position: "asc" },
      },
    },
  });
  const supplierIdno: string = supplierKey(invoice);
  const invoiceDate: Date = invoice.deliveryDate ?? invoice.issueDate ?? invoice.createdAt;
  const outcomes: AutoOutcome[] = [];

  for (const line of invoice.lines) {
    const mapping = await prisma.supplierItemMapping.findUnique({
      where: {
        supplierIdno_normalizedName: { supplierIdno, normalizedName: line.normalizedName },
      },
    });

    const kind: StockTargetKind | null =
      mapping && isStockTargetKind(mapping.targetKind) ? mapping.targetKind : null;
    const trusted: boolean =
      kind !== null &&
      isConfidentMapping(
        mapping && {
          targetKind: mapping.targetKind,
          confirmedCount: mapping.confirmedCount,
          lastUnitPriceExVat: mapping.lastUnitPriceExVat != null ? Number(mapping.lastUnitPriceExVat) : null,
        },
        line.unitPriceExVat != null ? Number(line.unitPriceExVat) : null,
        AUTO_POST_CONFIRMATIONS,
        isStockTargetKind,
      );

    const factor: number = mapping ? Number(mapping.unitsPerInvoiceUnit) : 1;
    const unit: PurchaseStockUnit | null =
      trusted && kind === StockTargetKind.StockVariant && mapping?.targetId
        ? await unifiedVariantUnit(prisma, mapping.targetId)
        : null;
    const link: AutoLinkDecision =
      mapping && kind && trusted
        ? await decideAutoLink(
            kind,
            mapping.targetId,
            isPostableKind(kind) ? stockQuantityFromInvoice(kind, Number(line.quantity), factor, unit) : 0,
            invoiceDate,
          )
        : { safe: false, receiptId: null };

    if (mapping && kind && trusted && link.safe) {
      try {
        const result = await postPurchaseLine({
          lineId: line.id,
          kind,
          targetId: mapping.targetId,
          unitsPerInvoiceUnit: factor,
          createdById: null,
          auto: true,
          costsIncludeVat,
          linkReceiptId: link.receiptId,
        });
        outcomes.push(result.status === PurchaseLineStatus.Ignored ? "ignored" : "posted");
        continue;
      } catch (err) {
        if (!(err instanceof PostLineFailure)) throw err;
        console.warn(`purchase auto-post skipped for line ${line.id}: ${err.code}`);
      }
    }

    const status = mapping ? PurchaseLineStatus.Suggested : PurchaseLineStatus.Unmatched;
    if (line.status !== status || line.mappingId !== (mapping?.id ?? null)) {
      await prisma.purchaseInvoiceLine.update({
        where: { id: line.id },
        data: { status, mappingId: mapping?.id ?? null },
      });
    }
    outcomes.push("review");
  }

  await prisma.$transaction((tx) => refreshInvoiceStatus(tx, invoiceId), HEAVY_TX_OPTIONS);
  return outcomes;
}

export type InvoiceIdentity = { seria: string; number: string; status: number };

/**
 * Lists invoice identities (no totals) issued in the range, per e-Factura status.
 * `shouldStop` (time budget) is checked before each search call.
 */
export async function discoverPurchaseInvoices(
  client: EFacturaClient,
  range: { issuedFrom: Date; issuedTo: Date; statuses?: readonly number[] },
  shouldStop?: () => boolean,
): Promise<InvoiceIdentity[]> {
  if (!client.searchInvoices) return [];
  const { issuedFrom, issuedTo } = range;
  const found: InvoiceIdentity[] = [];
  for (const invoiceStatus of range.statuses ?? INCOMING_STATUSES) {
    if (shouldStop?.()) break;
    const rows = await client.searchInvoices({ invoiceStatus, issuedFrom, issuedTo });
    for (const r of rows) {
      if (r.seria && r.number) found.push({ seria: r.seria, number: r.number, status: r.status });
    }
  }
  return found;
}

/**
 * Pulls incoming supplier invoices (we are the buyer) from e-Factura, stores
 * their lines and auto-posts lines covered by trusted supplier mappings.
 * Idempotent: re-running only refreshes statuses and resumes pending work.
 *
 * `shouldStop` (the cron's time budget) is checked before every SOAP call and
 * before each invoice's mapping pass: once true, the run keeps what it saved
 * and returns `stoppedByTime` (the rest resumes next run).
 */
export async function syncPurchaseInvoices(
  options: { lookbackDays?: number; statuses?: readonly number[]; shouldStop?: () => boolean } = {},
): Promise<PurchaseSyncResult> {
  const result: PurchaseSyncResult = {
    skipped: null,
    discovered: 0,
    imported: 0,
    autoPosted: 0,
    autoIgnored: 0,
    needsReview: 0,
    needsReviewInvoices: 0,
    remainingDetails: 0,
    failedDetails: 0,
    stoppedByTime: false,
  };
  const shouldStop = (): boolean => {
    if (options.shouldStop?.()) result.stoppedByTime = true;
    return result.stoppedByTime;
  };

  const client: EFacturaClient | null = getEFacturaBuyerClient();
  if (!client) return { ...result, skipped: "efactura_mock" };

  const lookbackDays: number = options.lookbackDays ?? DEFAULT_LOOKBACK_DAYS;
  const issuedFrom = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);
  const identities = await discoverPurchaseInvoices(client, {
    issuedFrom,
    issuedTo: new Date(),
    statuses: options.statuses,
  }, shouldStop);
  result.discovered = identities.length;

  // «Бумажные накладные» are ours: the sync never updates, overwrites or deletes them.
  const paperKeys = await loadPaperKeys();
  for (const id of identities) {
    if (paperKeys.has(`${id.seria}|${id.number}`)) continue;
    await prisma.purchaseInvoice.upsert({
      where: { seria_number: { seria: id.seria, number: id.number } },
      create: { seria: id.seria, number: id.number, eFacturaStatus: id.status },
      update: { eFacturaStatus: id.status, lastSyncedAt: new Date() },
    });
  }

  // Backfilled history fetches its own totals and never gets lines.
  const pending = await prisma.purchaseInvoice.findMany({
    where: { detailsFetchedAt: null, historical: false, source: { not: PAPER_SOURCE } },
    orderBy: { createdAt: "asc" },
    select: { id: true, seria: true, number: true },
  });

  let attempted = 0;
  /** Invoices that got their supplier and total in this run (the supplier matching runs for them). */
  const imported: string[] = [];
  for (const inv of pending.slice(0, MAX_DETAIL_FETCHES)) {
    if (shouldStop()) break;
    attempted += 1;
    try {
      const full = await client.getInvoiceBySeriaNumber(inv.seria, inv.number);
      const xml: string | null = typeof full?.raw === "string" ? full.raw : null;
      if (!xml) continue;
      const parsed = parseInvoiceXml(xml);
      await storeInvoiceDetails(inv.id, parsed, xml);
      result.imported += 1;
      imported.push(inv.id);
      await rememberSupplierBankAccount({
        invoiceId: inv.id,
        supplierIdno: parsed.supplierIdno,
        issueDate: toDate(parsed.issueDate),
        xml,
      });
    } catch (err) {
      if (classifySyncFailure(err) === PurchaseSyncFailure.DatabaseSchemaOutdated) throw err;
      console.error(`purchase sync: invoice ${inv.seria} ${inv.number}:`, err);
      result.failedDetails += 1;
    }
  }
  result.remainingDetails = Math.max(0, pending.length - attempted);
  // New invoices may be what earlier transfers paid: «Подобрать» for their suppliers (logs, never throws).
  if (imported.length > 0) await runSupplierAutoMatchFor({ invoiceIds: imported }, "purchase_sync");

  const openWhere = {
    detailsFetchedAt: { not: null },
    historical: false,
    source: { not: PAPER_SOURCE },
    lines: {
      some: { status: { in: [PurchaseLineStatus.Unmatched, PurchaseLineStatus.Suggested] } },
    },
  } satisfies Prisma.PurchaseInvoiceWhereInput;
  // Supplier rules «Расход» and «до начала учёта склада» first: their lines never wait for review.
  try {
    const before = await prisma.purchaseInvoice.findMany({ where: openWhere, select: { id: true } });
    const policy = await applyPoliciesToInvoices(before.map((i) => i.id));
    result.autoIgnored += policy.ignoredByRule + policy.ignoredByCutoff;
  } catch (err) {
    if (classifySyncFailure(err) === PurchaseSyncFailure.DatabaseSchemaOutdated) throw err;
    console.error("purchase sync: supplier rules not applied:", err);
  }
  const open = await prisma.purchaseInvoice.findMany({ where: openWhere, select: { id: true } });
  const costsIncludeVat: boolean = await purchaseCostsIncludeVat();
  for (const inv of open) {
    if (shouldStop()) break;
    let review = false;
    for (const outcome of await applyMappings(inv.id, costsIncludeVat)) {
      if (outcome === "posted") result.autoPosted += 1;
      else if (outcome === "ignored") result.autoIgnored += 1;
      else {
        result.needsReview += 1;
        review = true;
      }
    }
    if (review) result.needsReviewInvoices += 1;
  }

  return result;
}
