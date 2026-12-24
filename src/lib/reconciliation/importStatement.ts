/**
 * Shared «save a parsed bank statement» step for the CSV/TXT upload and the
 * MAIB API import: one BankStatement row, its transactions inserted with
 * `skipDuplicates` on `dedupeKey` (re-imports are idempotent), operational
 * credits (terminal settlements, own transfers…) set to IGNORED, and the raw
 * file archived to R2.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { ParsedStatement } from "@/lib/bankStatement";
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
  duplicateCount: number;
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
  const inserted = await prisma.bankTransaction.createMany({
    data: parsed.transactions.map((tx) => ({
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
      matchStatus:
        tx.direction === "CREDIT" &&
        isOperationalIdno(tx.counterpartyIdno, operationalIdnos)
          ? "IGNORED"
          : "UNMATCHED",
    })),
    skipDuplicates: true,
  });

  const counts = {
    insertedCount: inserted.count,
    parsedCount: parsed.transactions.length,
    duplicateCount: parsed.transactions.length - inserted.count,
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
