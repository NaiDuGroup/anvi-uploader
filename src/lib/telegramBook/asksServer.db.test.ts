/**
 * The real SQL of `candidateInvoices` (QA bug 2) against a Postgres copy — skipped unless
 * `TG_ASKS_DB_URL` points at one (e.g. the local prod copy; never production). Everything is
 * written inside one transaction that is rolled back at the end, so the database stays as it was.
 *
 *   TG_ASKS_DB_URL=postgresql://postgres:postgres@localhost:5436/printupload_tgfix npx vitest run src/lib/telegramBook/asksServer.db.test.ts
 */
import { describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";

const URL = process.env.TG_ASKS_DB_URL ?? "";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

class Rollback extends Error {}

describe.skipIf(!URL)("candidateSql on a real database (QA bug 2)", () => {
  it("≥ 200 excluded unpaid invoices (asked, muted, reported, in a maib order) + 1 new → the new one is the only candidate", async () => {
    const { candidateSql } = await import("./asksServer");
    const db = new PrismaClient({ datasources: { db: { url: URL } } });
    const tag = `QAFIX${Date.now().toString(36).toUpperCase()}`;
    const since = new Date(Date.now() - 60_000);
    let result: Array<{ id: string; seria: string; number: string; total: bigint }> = [];
    try {
      await db.$transaction(
        async (tx) => {
          const SUP = "1009000000001";
          const MUTED = "1009000000002";
          const mk = (i: number, supplierIdno = SUP) => ({
            seria: tag,
            number: String(i).padStart(6, "0"),
            eFacturaStatus: 3,
            supplierIdno,
            supplierName: "QA FIX SRL",
            totalAmount: 100 + i,
            issueDate: new Date(),
            detailsFetchedAt: new Date(),
          });
          // 250 excluded: 120 asked, 50 muted supplier, 40 reported in the bot, 40 in an active maib order.
          await tx.purchaseInvoice.createMany({ data: Array.from({ length: 250 }, (_, i) => mk(i + 1, i >= 120 && i < 170 ? MUTED : SUP)) });
          const rows = await tx.purchaseInvoice.findMany({ where: { seria: tag }, orderBy: { number: "asc" }, select: { id: true } });
          const ids = rows.map((r) => r.id);
          await tx.telegramBookSupplierMute.create({ data: { supplierIdno: MUTED, mode: "not_purchase" } });
          await tx.telegramBookEntry.createMany({
            data: ids.slice(0, 120).map((id) => ({ kind: "invoice_ask", status: "answered", step: "done", telegramUserId: "0", senderName: "бот", chatId: "-1", askInvoiceId: id })),
          });
          await tx.telegramBookEntry.createMany({
            data: ids.slice(170, 210).map((id) => ({ kind: "purchase_paid", status: "pending", step: "summary", telegramUserId: "2", senderName: "QA", chatId: "-1", data: { purchaseInvoiceId: id } })),
          });
          const batch = await tx.supplierPaymentBatch.create({ data: { submitId: tag } });
          const order = await tx.supplierPaymentOrder.create({
            data: {
              batchId: batch.id,
              supplierIdno: SUP,
              beneficiaryName: "QA FIX SRL",
              fiscalCode: SUP,
              iban: "MD00QA",
              bic: "AGRNMD2X",
              amount: 1,
              purpose: "QA",
              paymentDate: new Date(),
              documentNumber: `9${Date.now().toString().slice(-11)}`,
              status: "succeeded",
            },
          });
          await tx.supplierPaymentOrderInvoice.createMany({
            data: ids.slice(210, 250).map((id, k) => ({ orderId: order.id, purchaseInvoiceId: id, document: `${tag}${k}`, amount: 1 })),
          });
          // The new one.
          await tx.purchaseInvoice.create({ data: mk(999) });
          result = await tx.$queryRaw(candidateSql(since, 10));
          throw new Rollback();
        },
        { timeout: 60_000, maxWait: 10_000 },
      );
    } catch (error) {
      if (!(error instanceof Rollback)) throw error;
    } finally {
      await db.$disconnect();
    }
    // Only our rows count (another invoice of the copy created in the last minute is not ours).
    const ours = result.filter((r) => r.seria === tag).map((r) => r.number);
    expect(ours).toEqual(["000999"]);
    expect(Number(result[0]!.total)).toBe(result.length);
  }, 120_000);
});
