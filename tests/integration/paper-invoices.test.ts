/**
 * «Бумажная накладная» against the real test database and server:
 *  - a bank payment to a supplier without an invoice is our advance; a paper invoice entered
 *    through the API (multipart, with a photo) closes it — balance, supplier card, «Кому мы должны»;
 *  - the photo lands under `paper-invoices/` and is served by file-by-key (accountant too);
 *  - duplicate guard: same total ±0.01 within 10 days → 409 with warnings, `force` saves;
 *    the very same number → refused even with `force`; an e-Factura number → refused;
 *  - studio admin may enter (→ «на проверке»), only the super admin presses «Верно»;
 *    workshop 403; accountant reads, every write → ACCOUNTANT_READ_ONLY_ERROR;
 *  - edit (paid in cash → no debt), delete refused with a confirmed payment link, then allowed;
 *  - every change is a «Журнал» entry; e-Factura rows cannot be edited / deleted here.
 *
 * Test data: a fresh supplier IDNO (category «supplier»), one statement with one transfer.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ACCOUNTANT_READ_ONLY_ERROR } from "@/lib/accountantAccess";
import { computeSettlementsReportFull } from "@/lib/settlements/load";
import { loadSupplierCard } from "@/lib/settlements/supplierMatchLoad";
import { loadPayables } from "@/lib/bookkeeping/payablesLoad";
import { createPaperInvoice } from "@/lib/purchasing/paperInvoices";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN, TEST_WORKSHOP } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);
const TEST_ACCOUNTANT = { name: "e2e-accountant@anvi.test", password: "testpass123" };
const RUN = randomUUID().slice(0, 8);
const SUPPLIER = `79${Date.now().toString().slice(-11)}`;
const NUM = Date.now().toString().slice(-7);
const DOC = `PZX${NUM}`;

/** 1×1 transparent PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

describe.skipIf(!shouldRun)("integration: «Бумажная накладная»", () => {
  let superCookie: string;
  let adminCookie: string;
  let workshopCookie: string;
  let accountantCookie: string;
  let statementId = "";
  let txId = "";
  let paperId = "";
  let photoKey = "";
  const startedAt = new Date();

  const call = (method: string, path: string, cookie: string, body?: unknown) =>
    fetch(`${baseUrl()}${path}`, {
      method,
      headers: { Cookie: cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  const body = (over: Record<string, unknown> = {}) => ({
    supplierIdno: SUPPLIER,
    supplierName: "IT HIRTIE SRL",
    number: `PZY${NUM}`,
    issueDate: "2026-07-12",
    totalAmount: 11681.05,
    vatMode: "20",
    photoKeys: [photoKey],
    ...over,
  });
  const balanceRow = async () => (await computeSettlementsReportFull()).report.rows.find((r) => r.idno === SUPPLIER);

  beforeAll(async () => {
    superCookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    workshopCookie = (await login(TEST_WORKSHOP.name, TEST_WORKSHOP.password)).cookie;
    accountantCookie = (await login(TEST_ACCOUNTANT.name, TEST_ACCOUNTANT.password)).cookie;
    await prisma.counterpartyCategory.create({ data: { idno: SUPPLIER, category: "supplier", name: "IT HIRTIE SRL" } });
    const st = await prisma.bankStatement.create({ data: { fileName: `it-paper-${RUN}.csv`, rowCount: 1 } });
    statementId = st.id;
    const tx = await prisma.bankTransaction.create({
      data: {
        statementId: st.id,
        bookingDate: new Date("2026-07-10T00:00:00.000Z"),
        direction: "DEBIT",
        amount: new Prisma.Decimal("11681.04"),
        counterpartyIdno: SUPPLIER,
        counterpartyName: "IT HIRTIE SRL",
        documentNumber: "501",
        purpose: "Plata pentru marfa conform facturii fiscale AAX",
        txTypeCode: "1",
        dedupeKey: `it-paper-${RUN}`,
      },
    });
    txId = tx.id;
  });

  afterAll(async () => {
    await prisma.supplierPaymentAllocation.deleteMany({ where: { bankTransactionId: txId } });
    await prisma.purchaseInvoice.deleteMany({ where: { supplierIdno: SUPPLIER } });
    if (statementId) await prisma.bankStatement.delete({ where: { id: statementId } }).catch(() => {});
    await prisma.counterpartyCategory.deleteMany({ where: { idno: SUPPLIER } });
    await prisma.reconciliationAuditLog.deleteMany({ where: { counterpartyIdno: SUPPLIER, at: { gte: startedAt } } });
    await prisma.$disconnect();
  });

  it("before: the transfer without an invoice is our advance", async () => {
    expect(await balanceRow()).toMatchObject({ state: "we_overpaid", balance: 11681.04 });
  });

  it("permissions: workshop 403, accountant gets the read-only error on every write", async () => {
    expect((await call("POST", "/api/admin/purchase-invoices/paper", workshopCookie, body())).status).toBe(403);
    const acc = await call("POST", "/api/admin/purchase-invoices/paper", accountantCookie, body());
    expect(acc.status).toBe(403);
    expect(((await acc.json()) as { error: string }).error).toBe(ACCOUNTANT_READ_ONLY_ERROR);
    expect((await call("POST", "/api/admin/purchase-invoices/paper/photos", accountantCookie, { idno: SUPPLIER, fileName: "a.jpg" })).status).toBe(403);
  });

  it("super admin enters a paper invoice with a photo (multipart): the advance is closed", async () => {
    const form = new FormData();
    form.set("supplierIdno", SUPPLIER);
    form.set("supplierName", "IT HIRTIE SRL");
    form.set("number", DOC.toLowerCase());
    form.set("issueDate", "2026-07-09");
    form.set("totalAmount", "11 681,04".replace(/\s/g, "").replace(",", "."));
    form.set("vatMode", "20");
    form.set("note", "Хозтовары, привёз водитель");
    form.append("photos", new Blob([PNG], { type: "image/png" }), "nakladnaya.png");
    const res = await fetch(`${baseUrl()}/api/admin/purchase-invoices/paper`, { method: "POST", headers: { Cookie: superCookie }, body: form });
    expect(res.status).toBe(201);
    const r = (await res.json()) as { invoice: { id: string; seria: string; number: string; photoKeys: string[]; reviewedAt: string | null; vatAmount: number } };
    expect(r.invoice).toMatchObject({ seria: "PZX", number: NUM, vatAmount: 1946.84 });
    expect(r.invoice.reviewedAt).not.toBeNull();
    paperId = r.invoice.id;
    photoKey = r.invoice.photoKeys[0]!;
    expect(photoKey.startsWith(`paper-invoices/${SUPPLIER}/`)).toBe(true);

    const row = await prisma.purchaseInvoice.findUniqueOrThrow({ where: { id: paperId } });
    expect(row).toMatchObject({ source: "paper", eFacturaStatus: 3, historical: true, status: "ignored", rawXml: null });
    expect(row.detailsFetchedAt).not.toBeNull();

    const photo = await fetch(`${baseUrl()}/api/admin/file-by-key?key=${encodeURIComponent(photoKey)}`, { headers: { Cookie: accountantCookie } });
    expect(photo.status).toBe(200);
    expect(Buffer.from(await photo.arrayBuffer()).equals(PNG)).toBe(true);

    expect(await balanceRow()).toMatchObject({ state: "settled", balance: 0 });
    const card = await loadSupplierCard(SUPPLIER);
    const inv = card.invoices.find((i) => i.id === paperId)!;
    expect(inv).toMatchObject({ source: "paper", document: DOC, total: 11681.04 });
    expect(inv.paper).toMatchObject({ photoKeys: [photoKey], note: "Хозтовары, привёз водитель", paymentMode: "unpaid" });

    const accRead = await call("GET", `/api/admin/purchase-invoices/paper/${paperId}`, accountantCookie);
    expect(accRead.status).toBe(200);
    const accPatch = await call("PATCH", `/api/admin/purchase-invoices/paper/${paperId}`, accountantCookie, { note: "x" });
    expect(accPatch.status).toBe(403);
  });

  it("duplicate guard: warns on the same total within 10 days, `force` saves; then it is our debt", async () => {
    const warned = await call("POST", "/api/admin/purchase-invoices/paper", superCookie, body());
    expect(warned.status).toBe(409);
    const w = (await warned.json()) as { error: string; message: string; warnings: Array<{ id: string; kind: string }> };
    expect(w.error).toBe("duplicate");
    expect(w.message).toMatch(/уже есть/);
    expect(w.warnings).toEqual([expect.objectContaining({ id: paperId, kind: "same_total" })]);

    const forced = await call("POST", "/api/admin/purchase-invoices/paper", superCookie, body({ force: true }));
    expect(forced.status).toBe(201);
    const second = ((await forced.json()) as { invoice: { id: string } }).invoice.id;
    expect(await balanceRow()).toMatchObject({ state: "we_owe", balance: -11681.05 });
    const payables = await loadPayables();
    expect(payables.suppliers.find((s) => s.idno === SUPPLIER)).toMatchObject({ owed: 11681.05 });

    // The very same document: warned first, «Всё равно сохранить» (force) saves it as a repeat
    // with the same visible number (QA 26.12 B-7); removed again right away.
    const sameWarn = await call("POST", "/api/admin/purchase-invoices/paper", superCookie, body({ number: DOC, totalAmount: 5, issueDate: "2026-01-20" }));
    expect(sameWarn.status).toBe(409);
    expect(((await sameWarn.json()) as { warnings: Array<{ kind: string }> }).warnings).toEqual([expect.objectContaining({ kind: "same_number" })]);
    const same = await call("POST", "/api/admin/purchase-invoices/paper", superCookie, body({ number: DOC, totalAmount: 5, issueDate: "2026-01-20", force: true }));
    expect(same.status).toBe(201);
    const repeat = ((await same.json()) as { invoice: { id: string; document: string } }).invoice;
    expect(repeat.document).toBe(DOC);
    expect((await call("DELETE", `/api/admin/purchase-invoices/paper/${repeat.id}`, superCookie)).status).toBe(200);
    // An e-Factura number is refused.
    const ef = await call("POST", "/api/admin/purchase-invoices/paper", superCookie, body({ number: "EAA000280800", totalAmount: 7 }));
    expect(ef.status).toBe(400);
    expect(((await ef.json()) as { error: string }).error).toBe("efactura_number");

    // Edit: paid in cash → no debt any more.
    const edit = await call("PATCH", `/api/admin/purchase-invoices/paper/${second}`, superCookie, { payment: { mode: "cash", source: "till" } });
    expect(edit.status).toBe(200);
    expect(((await edit.json()) as { invoice: { paymentMode: string } }).invoice.paymentMode).toBe("cash");
    expect(await balanceRow()).toMatchObject({ balance: 0 });

    const del = await call("DELETE", `/api/admin/purchase-invoices/paper/${second}`, superCookie);
    expect(del.status).toBe(200);
    expect(await prisma.purchaseInvoice.count({ where: { id: second } })).toBe(0);
  });

  it("studio admin enters → «на проверке»; only the super admin presses «Верно»", async () => {
    const res = await call("POST", "/api/admin/purchase-invoices/paper", adminCookie, body({ number: `PZW${NUM}`, totalAmount: 250, issueDate: "2026-03-01" }));
    expect(res.status).toBe(201);
    const inv = ((await res.json()) as { invoice: { id: string; reviewedAt: string | null } }).invoice;
    expect(inv.reviewedAt).toBeNull();
    expect((await call("POST", `/api/admin/purchase-invoices/paper/${inv.id}/confirm`, adminCookie)).status).toBe(403);
    const ok = await call("POST", `/api/admin/purchase-invoices/paper/${inv.id}/confirm`, superCookie);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { invoice: { reviewedAt: string | null } }).invoice.reviewedAt).not.toBeNull();
    await call("DELETE", `/api/admin/purchase-invoices/paper/${inv.id}`, adminCookie);
  });

  it("the lib (future bot) leaves the row «на проверке»", async () => {
    const { invoice } = await createPaperInvoice(
      {
        supplierIdno: SUPPLIER,
        supplierName: "IT HIRTIE SRL",
        number: `PZV${NUM}`,
        issueDate: "2026-02-17",
        totalAmount: 99,
        vatMode: "none",
        photoKeys: [photoKey],
        payment: { mode: "card" },
      },
      { id: "bot", name: "Telegram" },
      { reviewed: false, channel: "telegram" },
    );
    expect(invoice).toMatchObject({ reviewedAt: null, paymentMode: "card", vatAmount: 0 });
    const card = await loadSupplierCard(SUPPLIER);
    expect(card.invoices.find((i) => i.id === invoice.id)).toMatchObject({ status: "receipt" });
    await call("DELETE", `/api/admin/purchase-invoices/paper/${invoice.id}`, superCookie);
  });

  it("delete is refused while a confirmed payment link exists; e-Factura rows are not editable here", async () => {
    await prisma.supplierPaymentAllocation.create({
      data: { bankTransactionId: txId, purchaseInvoiceId: paperId, amount: new Prisma.Decimal("11681.04"), status: "confirmed", confidence: 100 },
    });
    const refused = await call("DELETE", `/api/admin/purchase-invoices/paper/${paperId}`, superCookie);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toBe("has_payments");
    // Paid by links: cash / card marks are refused too.
    const cash = await call("PATCH", `/api/admin/purchase-invoices/paper/${paperId}`, superCookie, { payment: { mode: "cash" } });
    expect(cash.status).toBe(409);

    const ef = await prisma.purchaseInvoice.create({
      data: { seria: "EZZ", number: `9${NUM}00`, eFacturaStatus: 8, supplierIdno: SUPPLIER, supplierName: "IT HIRTIE SRL", totalAmount: new Prisma.Decimal(1), issueDate: new Date("2001-01-01") },
    });
    expect((await call("DELETE", `/api/admin/purchase-invoices/paper/${ef.id}`, superCookie)).status).toBe(409);
    expect((await call("PATCH", `/api/admin/purchase-invoices/paper/${ef.id}`, superCookie, { note: "x" })).status).toBe(409);
    await prisma.purchaseInvoice.delete({ where: { id: ef.id } });

    await prisma.supplierPaymentAllocation.deleteMany({ where: { bankTransactionId: txId } });
    expect((await call("DELETE", `/api/admin/purchase-invoices/paper/${paperId}`, superCookie)).status).toBe(200);
    expect(await balanceRow()).toMatchObject({ state: "we_overpaid", balance: 11681.04 });
  });

  it("every change is in «Журнал»", async () => {
    const log = await prisma.reconciliationAuditLog.findMany({
      where: { counterpartyIdno: SUPPLIER, action: { startsWith: "paper_invoice_" } },
      orderBy: { at: "asc" },
    });
    const actions = log.map((l) => l.action);
    expect(actions.filter((a) => a === "paper_invoice_create")).toHaveLength(5);
    expect(actions).toContain("paper_invoice_update");
    expect(actions).toContain("paper_invoice_confirm");
    expect(actions.filter((a) => a === "paper_invoice_delete")).toHaveLength(5);
    const first = log.find((l) => l.entityId === paperId && l.action === "paper_invoice_create")!;
    expect(first.details).toMatchObject({ document: DOC, total: 11681.04, photos: 1 });
  });
});
