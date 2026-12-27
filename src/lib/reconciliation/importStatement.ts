/**
 * Shared «save a parsed bank statement» step for the CSV/TXT upload and the
 * MAIB API import: one BankStatement row, its transactions inserted with
 * `skipDuplicates` on `dedupeKey` (re-imports are idempotent), operational
 * credits (terminal settlements, own transfers…) set to IGNORED, and the raw
 * file archived to R2.
 *
 * «Повторы без названия» (`namelessTwins.ts`): a row without any payer
 * details that repeats a stored named row of the same account, day, direction
 * and amount is not saved; a named row whose nameless twin is already stored
 * (and still free: UNMATCHED / IGNORED, no allocations) fills that row in
 * instead of adding a second one.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { NormalizedTransaction, ParsedStatement } from "@/lib/bankStatement";
import {
  hasPayerDetails,
  planNamelessTwins,
  statementAccountScope,
  twinGroupKey,
  type StoredTwinRow,
} from "@/lib/bankStatement/namelessTwins";
import { putObjectBuffer, isLocalObjectStorage } from "@/lib/r2";
import { BANK_STATEMENT_INCLUDE, type BankStatementWithMeta } from "@/lib/reconciliation/serialize";
import {
  isOperationalIdno,
  loadOperationalIdnos,
  markOperationalCreditsIgnored,
} from "@/lib/reconciliation/operational";

export interface SaveParsedStatementInput {
  parsed: ParsedStatement;
  fileName: string;
  /** Parser / source id stored on BankStatement.format. */
  format: string;
  uploadedById: string | null;
  /** Original document for R2 archival (best effort). */
  raw?: { body: Buffer; contentType: string; /** Object name; defaults to fileName. */ name?: string } | null;
  /**
   * API import: remove the statement again when every row was already in the
   * system, so automatic runs leave no empty statements behind.
   */
  dropIfNothingInserted?: boolean;
}

export interface SaveParsedStatementResult {
  /** null when `dropIfNothingInserted` removed it. */
  statement: BankStatementWithMeta | null;
  insertedCount: number;
  parsedCount: number;
  /** Rows already stored under the same dedupe key. */
  duplicateCount: number;
  /** Nameless rows not saved: a named row of the same operation is stored. */
  namelessTwinCount: number;
  /** Named rows that filled in a stored nameless row instead of a new row. */
  enrichedCount: number;
  /** Outgoing rows saved or filled in by this import (the supplier matching runs for their suppliers). */
  debitIds: string[];
  /** Incoming rows saved or filled in by this import («Оплаты от должников» notice after an API import). */
  creditIds: string[];
}

export async function saveParsedStatement(input: SaveParsedStatementInput): Promise<SaveParsedStatementResult> {
  const { parsed } = input;
  const statement = await prisma.bankStatement.create({
    data: {
      fileName: input.fileName,
      format: input.format,
      accountIban: parsed.accountIban,
      openingBalance: parsed.openingBalance,
      periodFrom: parsed.periodFrom,
      periodTo: parsed.periodTo,
      currency: parsed.currency,
      status: "PARSED",
      rowCount: parsed.transactions.length,
      errorReport:
        parsed.warnings.length > 0
          ? (parsed.warnings as unknown as Prisma.InputJsonValue)
          : undefined,
      uploadedById: input.uploadedById,
    },
  });

  const operationalIdnos = await loadOperationalIdnos();
  const statusFor = (tx: Pick<NormalizedTransaction, "direction" | "counterpartyIdno">) =>
    tx.direction === "CREDIT" && isOperationalIdno(tx.counterpartyIdno, operationalIdnos) ? "IGNORED" : "UNMATCHED";

  const twins = await planStatementTwins(
    parsed.transactions,
    statementAccountScope({ format: input.format, fileName: input.fileName, accountIban: parsed.accountIban }),
  );
  const toInsert = parsed.transactions.filter((tx) => !twins.skipped.has(tx) && !twins.enrich.has(tx));
  const inserted = await prisma.bankTransaction.createMany({
    data: toInsert.map((tx) => ({
      statementId: statement.id,
      bookingDate: tx.bookingDate,
      valueDate: tx.valueDate,
      direction: tx.direction,
      amount: tx.amount,
      currency: tx.currency,
      counterpartyName: tx.counterpartyName,
      counterpartyIdno: tx.counterpartyIdno,
      counterpartyIban: tx.counterpartyIban,
      purpose: tx.purpose,
      documentNumber: tx.documentNumber,
      bankRef: tx.bankRef,
      txTypeCode: tx.txTypeCode,
      dedupeKey: tx.dedupeKey,
      matchStatus: statusFor(tx),
    })),
    skipDuplicates: true,
  });

  // The stored nameless row takes the named row's details and dedupe key (so
  // re-importing either file stays a no-op); its id, statement and notes stay.
  // A free twin has no allocations, so its status is reset as for a new row.
  for (const [tx, id] of twins.enrich) {
    await prisma.bankTransaction.update({
      where: { id },
      data: {
        counterpartyName: tx.counterpartyName,
        counterpartyIdno: tx.counterpartyIdno,
        counterpartyIban: tx.counterpartyIban,
        purpose: tx.purpose,
        documentNumber: tx.documentNumber,
        bankRef: tx.bankRef,
        // An API row has no TD of its own: keep the stored CSV one then.
        txTypeCode: tx.txTypeCode ?? undefined,
        valueDate: tx.valueDate ?? undefined,
        dedupeKey: tx.dedupeKey,
        matchStatus: statusFor(tx),
        historicalDocument: null,
      },
    });
  }

  // Rows this import added or filled in: the caller runs the supplier matching for the
  // outgoing ones and may tell about the incoming ones.
  const insertedRows =
    inserted.count > 0
      ? await prisma.bankTransaction.findMany({ where: { statementId: statement.id }, select: { id: true, direction: true } })
      : [];
  const idsOf = (direction: "DEBIT" | "CREDIT") => [
    ...insertedRows.filter((r) => r.direction === direction).map((r) => r.id),
    ...[...twins.enrich].filter(([tx]) => tx.direction === direction).map(([, id]) => id),
  ];
  const debitIds = idsOf("DEBIT");
  const creditIds = idsOf("CREDIT");

  const counts = {
    debitIds,
    creditIds,
    insertedCount: inserted.count,
    parsedCount: parsed.transactions.length,
    duplicateCount: toInsert.length - inserted.count,
    namelessTwinCount: twins.skipped.size,
    enrichedCount: twins.enrich.size,
  };

  if (input.dropIfNothingInserted && inserted.count === 0) {
    // Nothing references a statement without transactions.
    await prisma.bankStatement.delete({ where: { id: statement.id } });
    return { statement: null, ...counts };
  }

  // Cover any edge case where createMany skipped status (idempotent).
  await markOperationalCreditsIgnored({ statementId: statement.id });

  // Best-effort raw-file archival (skipped on the mocked local storage).
  let storageKey: string | null = null;
  if (input.raw && !isLocalObjectStorage()) {
    try {
      storageKey = `bank-statements/${statement.id}/${input.raw.name ?? statement.fileName}`;
      await putObjectBuffer(storageKey, input.raw.body, input.raw.contentType);
    } catch (err) {
      console.error("Bank statement archival failed:", err);
      storageKey = null;
    }
  }
  if (storageKey) {
    await prisma.bankStatement.update({
      where: { id: statement.id },
      data: { storageKey },
    });
  }

  const withMeta = await prisma.bankStatement.findUniqueOrThrow({
    where: { id: statement.id },
    include: BANK_STATEMENT_INCLUDE,
  });
  return { statement: withMeta, ...counts };
}

interface StatementTwins {
  /** Incoming nameless rows that repeat a stored named row. */
  skipped: Set<NormalizedTransaction>;
  /** Incoming named row → stored nameless twin it fills in. */
  enrich: Map<NormalizedTransaction, string>;
}

/**
 * Applies the «повтор без названия» rule to the rows of one statement that
 * are not stored yet under their own dedupe key. Only the days, amounts and
 * directions of those rows are loaded.
 */
async function planStatementTwins(transactions: readonly NormalizedTransaction[], scope: string): Promise<StatementTwins> {
  const result: StatementTwins = { skipped: new Set(), enrich: new Map() };
  if (transactions.length === 0) return result;

  const storedKeys = new Set<string>();
  const keys = [...new Set(transactions.map((t) => t.dedupeKey))];
  for (let i = 0; i < keys.length; i += 1000) {
    const rows = await prisma.bankTransaction.findMany({
      where: { dedupeKey: { in: keys.slice(i, i + 1000) } },
      select: { dedupeKey: true },
    });
    for (const r of rows) storedKeys.add(r.dedupeKey);
  }
  // New rows, each dedupe key once (the insert skips repeats within the file too).
  const seen = new Set<string>();
  const fresh = transactions.filter((t) => {
    if (storedKeys.has(t.dedupeKey) || seen.has(t.dedupeKey)) return false;
    seen.add(t.dedupeKey);
    return true;
  });
  if (fresh.length === 0) return result;

  const incoming = fresh.map((t) => ({ ...t, scope }));
  const groups = new Set(incoming.map(twinGroupKey));
  const candidates = await prisma.bankTransaction.findMany({
    where: {
      bookingDate: { in: [...new Set(fresh.map((t) => t.bookingDate.getTime()))].map((ms) => new Date(ms)) },
      amount: { in: [...new Set(fresh.map((t) => t.amount))] },
    },
    select: {
      id: true,
      bookingDate: true,
      direction: true,
      amount: true,
      counterpartyName: true,
      counterpartyIdno: true,
      counterpartyIban: true,
      purpose: true,
      matchStatus: true,
      statement: { select: { format: true, fileName: true, accountIban: true } },
      _count: { select: { allocations: true, supplierAllocations: true } },
    },
  });
  const stored: StoredTwinRow[] = [];
  for (const c of candidates) {
    const row: StoredTwinRow = {
      id: c.id,
      scope: statementAccountScope(c.statement),
      bookingDate: c.bookingDate,
      direction: c.direction,
      amount: c.amount.toString(),
      counterpartyName: c.counterpartyName,
      counterpartyIdno: c.counterpartyIdno,
      counterpartyIban: c.counterpartyIban,
      purpose: c.purpose,
      matchStatus: c.matchStatus,
      hasAllocations: c._count.allocations + c._count.supplierAllocations > 0,
    };
    if (groups.has(twinGroupKey(row))) stored.push(row);
  }
  if (stored.length === 0) return result;

  const plan = planNamelessTwins(incoming, stored);
  for (const i of plan.skip) result.skipped.add(fresh[i]);
  for (const [i, id] of plan.enrich) {
    if (hasPayerDetails(fresh[i])) result.enrich.set(fresh[i], id);
  }
  return result;
}
