/**
 * «Повторы без названия» in the statement import (`saveParsedStatement`):
 *  - a maib card CSV row without payer details that repeats a stored named
 *    row (other document number) is not saved, also on a second upload;
 *  - the named row arriving after its nameless twin fills that row in (same
 *    id, named dedupe key, IGNORED → UNMATCHED), a second named payment of the
 *    same day and amount is a new row;
 *  - «Итоги» leave a nameless twin out of the money.
 * Runs against the test database; its own account IBAN and 2031 dates keep it
 * apart from any other row.
 */
import { describe, it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { buildBankTxDedupeKey } from "@/lib/bankStatement/dedupeKey";
import type { NormalizedTransaction, ParsedStatement } from "@/lib/bankStatement";
import { saveParsedStatement } from "@/lib/reconciliation/importStatement";
import { loadBankDetail } from "@/lib/bookkeeping/resultsLoad";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

const RUN = randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
const IBAN = `MD99IT${RUN}`;

function row(o: {
  day: string;
  amount: string;
  doc: string;
  name?: string;
  idno?: string;
  iban?: string;
  purpose?: string;
}): NormalizedTransaction {
  const bookingDate = new Date(`${o.day}T00:00:00.000Z`);
  const base = {
    bookingDate,
    valueDate: null,
    direction: "CREDIT" as const,
    amount: o.amount,
    currency: "MDL",
    counterpartyName: o.name ?? null,
    counterpartyIdno: o.idno ?? null,
    counterpartyIban: o.iban ?? null,
    purpose: o.purpose ?? null,
    documentNumber: o.doc,
    bankRef: o.doc,
    txTypeCode: "1",
  };
  return { ...base, dedupeKey: buildBankTxDedupeKey({ accountIban: IBAN, ...base }) };
}

const statement = (transactions: NormalizedTransaction[]): ParsedStatement => ({
  accountIban: IBAN,
  openingBalance: null,
  periodFrom: null,
  periodTo: null,
  currency: "MDL",
  transactions,
  warnings: [],
});

const save = (name: string, txs: NormalizedTransaction[]) =>
  saveParsedStatement({ parsed: statement(txs), fileName: `it-twins-${RUN}-${name}.csv`, format: "maib_card_csv", uploadedById: null });

const PFB = { name: "PFB LEGAL CONSULTING S.R.L.", idno: "1009600036715", iban: "MD31AG000000022511496378", purpose: "plata servicii" };
const PRUT = { name: "PRUT INTERNATIONAL S.R.L.", idno: "1003600029104", iban: "MD10AG000002251304011399", purpose: "plata servicii 2" };

describe.skipIf(!shouldRun)("integration: nameless twins in the bank statement import", () => {
  afterAll(async () => {
    await prisma.bankStatement.deleteMany({ where: { fileName: { startsWith: `it-twins-${RUN}` } } });
  });

  it("skips a nameless repeat of a stored named row, on every upload", async () => {
    const named = await save("named", [row({ day: "2031-05-07", amount: "408.00", doc: "2126", ...PFB })]);
    expect(named.insertedCount).toBe(1);

    const nameless = [row({ day: "2031-05-07", amount: "408.00", doc: "1275446" })];
    for (const n of ["batch", "batch-again"]) {
      const res = await save(n, nameless);
      expect(res).toMatchObject({ insertedCount: 0, namelessTwinCount: 1, enrichedCount: 0, duplicateCount: 0 });
    }
    // A nameless row of another amount (own top-up) is kept.
    const topup = await save("topup", [row({ day: "2031-05-07", amount: "10000.00", doc: "1241231" })]);
    expect(topup.insertedCount).toBe(1);
  });

  it("fills in a stored nameless row when the named row comes later", async () => {
    const first = await save("rev-batch", [
      row({ day: "2031-06-11", amount: "5000.00", doc: "7249359" }),
      row({ day: "2031-06-12", amount: "2000.00", doc: "6215798" }),
    ]);
    expect(first.insertedCount).toBe(2);
    const stored = await prisma.bankTransaction.findMany({
      where: { statementId: first.statement!.id },
      orderBy: { bookingDate: "asc" },
    });
    await prisma.bankTransaction.update({ where: { id: stored[1].id }, data: { matchStatus: "IGNORED" } });

    const named = await save("rev-named", [
      row({ day: "2031-06-11", amount: "5000.00", doc: "489", ...PRUT }),
      row({ day: "2031-06-12", amount: "2000.00", doc: "569", ...PRUT }),
      // A second real payment of the same day and amount: a new row.
      row({ day: "2031-06-11", amount: "5000.00", doc: "490", ...PFB }),
    ]);
    expect(named).toMatchObject({ insertedCount: 1, enrichedCount: 2, namelessTwinCount: 0 });

    const after = await prisma.bankTransaction.findMany({ where: { id: { in: stored.map((s) => s.id) } }, orderBy: { bookingDate: "asc" } });
    expect(after.map((a) => [a.counterpartyIdno, a.documentNumber, a.matchStatus])).toEqual([
      [PRUT.idno, "489", "UNMATCHED"],
      [PRUT.idno, "569", "UNMATCHED"],
    ]);
    expect(after[0].statementId).toBe(first.statement!.id);

    // Re-uploading either file changes nothing.
    expect(
      await save("rev-named-again", [
        row({ day: "2031-06-11", amount: "5000.00", doc: "489", ...PRUT }),
        row({ day: "2031-06-12", amount: "2000.00", doc: "569", ...PRUT }),
        row({ day: "2031-06-11", amount: "5000.00", doc: "490", ...PFB }),
      ]),
    ).toMatchObject({ insertedCount: 0, enrichedCount: 0, duplicateCount: 3 });
    expect(
      await save("rev-batch-again", [
        row({ day: "2031-06-11", amount: "5000.00", doc: "7249359" }),
        row({ day: "2031-06-12", amount: "2000.00", doc: "6215798" }),
      ]),
    ).toMatchObject({ insertedCount: 0, namelessTwinCount: 2 });
  });

  it("never fills in a nameless row that already has allocations", async () => {
    const first = await save("alloc-batch", [row({ day: "2031-07-20", amount: "2000.00", doc: "6215799" })]);
    const tx = await prisma.bankTransaction.findFirstOrThrow({ where: { statementId: first.statement!.id } });
    await prisma.bankTransaction.update({ where: { id: tx.id }, data: { matchStatus: "MATCHED" } });
    const named = await save("alloc-named", [row({ day: "2031-07-20", amount: "2000.00", doc: "570", ...PRUT })]);
    expect(named).toMatchObject({ insertedCount: 1, enrichedCount: 0 });
    const kept = await prisma.bankTransaction.findUniqueOrThrow({ where: { id: tx.id } });
    expect(kept.counterpartyIdno).toBeNull();
  });

  it("«Итоги» leave the nameless twin out of the money", async () => {
    // 2031-07-20: one named row (570) + one nameless MATCHED row — the twin.
    const detail = await loadBankDetail({ from: "2031-07-20", to: "2031-07-20" }, "in_client");
    const other = await loadBankDetail({ from: "2031-07-20", to: "2031-07-20" }, "in_other");
    const ours = [...detail.rows, ...other.rows].filter((r) => r.amount === 2000);
    expect(ours.filter((r) => r.idno === PRUT.idno)).toHaveLength(1);
    expect(ours.filter((r) => !r.idno)).toHaveLength(0);
  });
});
