/**
 * QA 26.12 minor findings against the real test database and server:
 *  - B-7: the same number of the same supplier → 409 with warnings, «Всё равно сохранить» (force) saves it;
 *  - B-8: a free number («12/45», also at a second supplier) reads as typed in the ledger (act source),
 *    the supplier card and the payables — never «BF12/45-…»;
 *  - B-10: a future date, a 5-digit IDNO and a photo key that was never uploaded are refused (Russian text);
 *  - B-12: «Игнорировать» / «вернуть» on a bank payment are written to «Журнал».
 * Test data: two fresh supplier IDNOs, rows created through the API, one bank payment in the DB.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { loadSupplierCard } from "@/lib/settlements/supplierMatchLoad";
import { baseUrl, login, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);
const RUN = randomUUID().slice(0, 8);
const STAMP = Date.now().toString().slice(-11);
const SUPPLIER = `76${STAMP}`;
const SUPPLIER_2 = `75${STAMP}`;
const PAYER = `74${STAMP}`;
const NUM = Date.now().toString().slice(-7);
const FREE = `12/${NUM.slice(-4)}`;

/** 1×1 transparent PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

describe.skipIf(!shouldRun)("integration: paper invoice QA 26.12 (B-7, B-8, B-10) + «Игнорировать» in «Журнал» (B-12)", () => {
  let cookie = "";
  let photo = "";
  let statementId = "";
  let txId = "";
  const startedAt = new Date();

  const call = (method: string, path: string, body?: unknown) =>
    fetch(`${baseUrl()}${path}`, {
      method,
      headers: { Cookie: cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  const json = async (res: Response) => (await res.json()) as Record<string, unknown> & { error?: string; message?: string };
  const body = (over: Record<string, unknown> = {}) => ({
    supplierIdno: SUPPLIER,
    supplierName: "IT QA HIRTIE SRL",
    number: `PQA${NUM}`,
    issueDate: "2026-06-10",
    totalAmount: 120,
    vatMode: "20",
    photoKeys: [photo],
    ...over,
  });

  beforeAll(async () => {
    cookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    await prisma.counterpartyCategory.createMany({
      data: [
        { idno: SUPPLIER, category: "supplier", name: "IT QA HIRTIE SRL" },
        { idno: SUPPLIER_2, category: "supplier", name: "IT QA OTHER SRL" },
      ],
    });
    const pre = await call("POST", "/api/admin/purchase-invoices/paper/photos", {
      idno: SUPPLIER,
      fileName: `qa-${RUN}.png`,
      contentType: "image/png",
      size: PNG.byteLength,
    });
    expect(pre.status).toBe(200);
    const up = (await pre.json()) as { uploadUrl: string; fileKey: string; contentType: string };
    expect((await fetch(up.uploadUrl, { method: "PUT", body: PNG, headers: { "Content-Type": up.contentType } })).ok).toBe(true);
    photo = up.fileKey;

    const st = await prisma.bankStatement.create({ data: { fileName: `it-paper-qa-${RUN}.csv`, rowCount: 1 } });
    statementId = st.id;
    txId = (
      await prisma.bankTransaction.create({
        data: {
          statementId: st.id,
          bookingDate: new Date("2026-12-21T00:00:00.000Z"),
          direction: "CREDIT",
          amount: new Prisma.Decimal("770.00"),
          counterpartyIdno: PAYER,
          counterpartyName: "IT QA PAYER SRL",
          documentNumber: "712",
          purpose: "Alim. din activ. comercial P2B",
          txTypeCode: "1",
          dedupeKey: `it-paper-qa-${RUN}`,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.purchaseInvoice.deleteMany({ where: { supplierIdno: { in: [SUPPLIER, SUPPLIER_2] } } });
    if (statementId) await prisma.bankStatement.delete({ where: { id: statementId } }).catch(() => {});
    await prisma.counterpartyCategory.deleteMany({ where: { idno: { in: [SUPPLIER, SUPPLIER_2] } } });
    await prisma.reconciliationAuditLog.deleteMany({
      where: { OR: [{ counterpartyIdno: { in: [SUPPLIER, SUPPLIER_2, PAYER] } }, { entityId: txId }], at: { gte: startedAt } },
    });
    await prisma.$disconnect();
  });

  it("B-10: a future date, a short IDNO and a never-uploaded photo are refused with a Russian text", async () => {
    const future = await call("POST", "/api/admin/purchase-invoices/paper", body({ issueDate: "2099-01-15" }));
    expect(future.status).toBe(400);
    expect(await json(future)).toMatchObject({ error: "future_day", message: "Дата не может быть позже сегодняшнего дня" });

    const paidLater = await call("POST", "/api/admin/purchase-invoices/paper", body({ payment: { mode: "cash", paidAt: "2099-01-15" } }));
    expect((await json(paidLater)).error).toBe("future_day");

    const idno = await call("POST", "/api/admin/purchase-invoices/paper", body({ supplierIdno: "12345" }));
    expect(idno.status).toBe(400);
    expect(await json(idno)).toMatchObject({ error: "invalid_idno", message: "IDNO поставщика — 13 цифр" });

    const madeUp = await call("POST", "/api/admin/purchase-invoices/paper", body({ photoKeys: [`paper-invoices/${SUPPLIER}/never.jpg`] }));
    expect((await json(madeUp)).error).toBe("invalid_photo_key");
    // The right format, but nothing was uploaded under that key.
    const missing = await call(
      "POST",
      "/api/admin/purchase-invoices/paper",
      body({ photoKeys: [`paper-invoices/${SUPPLIER}/1700000000000-zzzzzzzz-missing.jpg`] }),
    );
    expect(missing.status).toBe(400);
    expect(await json(missing)).toMatchObject({ error: "invalid_photo_key" });
    expect(await prisma.purchaseInvoice.count({ where: { supplierIdno: SUPPLIER } })).toBe(0);
  });

  it("B-7: the same number again → warning; «Всё равно сохранить» saves it, shown with the same number", async () => {
    const first = await call("POST", "/api/admin/purchase-invoices/paper", body());
    expect(first.status).toBe(201);
    const again = await call("POST", "/api/admin/purchase-invoices/paper", body({ issueDate: "2026-09-01", totalAmount: 333 }));
    expect(again.status).toBe(409);
    const warn = await json(again);
    expect(warn.error).toBe("duplicate");
    expect(warn.warnings).toEqual([expect.objectContaining({ kind: "same_number", document: `PQA${NUM}` })]);

    const forced = await call("POST", "/api/admin/purchase-invoices/paper", body({ issueDate: "2026-09-01", totalAmount: 333, force: true }));
    expect(forced.status).toBe(201);
    const inv = (await json(forced)).invoice as { id: string; document: string; seria: string; number: string };
    expect(inv.document).toBe(`PQA${NUM}`);
    expect(inv.number).toBe(`${NUM}#2`);
    // A third one gets its own internal tail, the same visible number.
    const third = await call("POST", "/api/admin/purchase-invoices/paper", body({ issueDate: "2026-10-01", totalAmount: 444, force: true }));
    expect(((await json(third)).invoice as { number: string; document: string })).toMatchObject({ number: `${NUM}#3`, document: `PQA${NUM}` });
    // Editing the repeat keeps its internal number.
    const edit = await call("PATCH", `/api/admin/purchase-invoices/paper/${inv.id}`, { note: "вторая поставка" });
    expect(edit.status).toBe(200);
    expect(((await json(edit)).invoice as { number: string; document: string })).toMatchObject({ number: `${NUM}#2`, document: `PQA${NUM}` });
  });

  it("B-8: a free number reads as typed in the ledger (act), the card and the payables, also at a second supplier", async () => {
    const a = await call("POST", "/api/admin/purchase-invoices/paper", body({ number: FREE, issueDate: "2026-11-05", totalAmount: 50 }));
    expect(a.status).toBe(201);
    expect(((await json(a)).invoice as { document: string; seria: string })).toMatchObject({ document: FREE, seria: "BF" });
    const b = await call(
      "POST",
      "/api/admin/purchase-invoices/paper",
      body({ supplierIdno: SUPPLIER_2, supplierName: "IT QA OTHER SRL", number: FREE, issueDate: "2026-11-05", totalAmount: 60 }),
    );
    expect(b.status).toBe(201);
    expect(((await json(b)).invoice as { document: string; number: string })).toMatchObject({ document: FREE, number: `${FREE}#2` });

    for (const idno of [SUPPLIER, SUPPLIER_2]) {
      const ledger = (await (await call("GET", `/api/admin/settlements/${idno}`)).json()) as { entries: Array<{ document: string | null }> };
      const docs = ledger.entries.map((e) => e.document ?? "");
      expect(docs).toContain(FREE);
      expect(docs.join(" ")).not.toMatch(/BF|#/);
    }
    const card = await loadSupplierCard(SUPPLIER_2);
    expect(card.invoices.map((i) => i.document)).toEqual([FREE]);
    const payables = (await (await call("GET", "/api/admin/bookkeeping/payables")).json()) as {
      suppliers: Array<{ idno: string; invoices: Array<{ document: string }> }>;
    };
    const docs = payables.suppliers.filter((s) => s.idno === SUPPLIER || s.idno === SUPPLIER_2).flatMap((s) => s.invoices.map((i) => i.document));
    expect(docs).toContain(FREE);
    expect(docs.join(" ")).not.toMatch(/BF|#/);
  });

  it("B-12: «Игнорировать» and «вернуть из игнорирования» are in «Журнал»", async () => {
    const ignore = await call("POST", `/api/admin/bank-transactions/${txId}/ignore`, { ignore: true, note: "розница" });
    expect(ignore.status).toBe(200);
    const back = await call("POST", `/api/admin/bank-transactions/${txId}/ignore`, { ignore: false });
    expect(back.status).toBe(200);
    const log = await prisma.reconciliationAuditLog.findMany({ where: { entityId: txId }, orderBy: { at: "asc" } });
    expect(log.map((l) => l.action)).toEqual(["payment_ignored", "payment_unignored"]);
    expect(log[0]).toMatchObject({ counterpartyIdno: PAYER, userName: expect.any(String) });
    expect(Number(log[0]!.amount)).toBe(770);
    expect(log[0]!.details).toMatchObject({ date: "2026-12-21", payer: "IT QA PAYER SRL", paymentDocument: "712", note: "розница", previousStatus: "UNMATCHED" });
    expect(log[1]!.details).toMatchObject({ previousStatus: "IGNORED" });
    const journal = (await (await call("GET", `/api/admin/settlements/journal?idno=${PAYER}`)).json()) as { entries: Array<{ action: string }> };
    expect(journal.entries.map((e) => e.action)).toEqual(expect.arrayContaining(["payment_ignored", "payment_unignored"]));
  });
});
