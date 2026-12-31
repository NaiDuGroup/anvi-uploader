import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  live: true,
  syncFiscalInvoices: vi.fn(),
  enrichFiscalInvoiceDetails: vi.fn(),
  runAutoMatch: vi.fn(),
  syncPurchaseInvoices: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/notify/telegram", () => ({ sendTelegram: vi.fn() }));
vi.mock("@/lib/efactura", () => ({ isEFacturaLive: () => m.live }));
vi.mock("@/lib/efactura/sync", () => ({
  syncFiscalInvoices: m.syncFiscalInvoices,
  enrichFiscalInvoiceDetails: m.enrichFiscalInvoiceDetails,
}));
vi.mock("@/lib/reconciliation/autoMatch", () => ({ runAutoMatch: m.runAutoMatch }));
vi.mock("@/lib/purchasing/syncPurchaseInvoices", () => ({ syncPurchaseInvoices: m.syncPurchaseInvoices }));
vi.mock("@/lib/maibApi/importStatements", () => ({ importFromMaibApi: vi.fn(), recentImportWindow: vi.fn() }));
vi.mock("@/lib/bookkeeping/supplierPaymentsLoad", () => ({ refreshSupplierPaymentStates: vi.fn() }));
vi.mock("@/lib/telegramBook/asksServer", () => ({ askAboutNewPurchaseInvoices: vi.fn(async () => ({ skipped: "not_configured", asked: 0, rest: 0, failed: 0 })) }));

import { asksSummary, JOB_TIME_BUDGET_MS, purchasesSummary, runEfacturaPurchasesJob, runEfacturaSalesJob, salesSummary } from "./cronJobs";
import type { PurchaseSyncResult } from "@/lib/purchasing/dto";

const syncResult = (stoppedByTime = false) => ({
  fetched: 12,
  upserted: 12,
  linkedClients: 0,
  linkedInvoices: 0,
  archivedListed: 0,
  archivedCreated: 0,
  searchedListed: 0,
  searchedUpserted: 0,
  statusChecked: 0,
  statusUpdated: 0,
  markedDead: 0,
  stoppedByTime,
});

/** Fake clock: every SOAP-ish step advances it. */
function clock() {
  let t = 1_000_000;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.live = true;
  m.runAutoMatch.mockResolvedValue({ applied: 3 });
});

describe("e-Factura sales job time budget", () => {
  it("within budget: sync, enrich chunks until done, auto-match", async () => {
    m.syncFiscalInvoices.mockResolvedValue(syncResult());
    m.enrichFiscalInvoiceDetails
      .mockResolvedValueOnce({ processed: 50, settledFound: 0, retryLater: 0, remaining: 20, stoppedByTime: false })
      .mockResolvedValueOnce({ processed: 20, settledFound: 1, retryLater: 0, remaining: 0, stoppedByTime: false });
    const out = await runEfacturaSalesJob();
    expect(m.enrichFiscalInvoiceDetails).toHaveBeenCalledTimes(2);
    expect(m.runAutoMatch).toHaveBeenCalledTimes(1);
    expect(out.summary).toBe("найдено в e-Factura: 12 (принятые 12, поиск 0, архив 0), новых из архива: 0, детали: 70, оплат сопоставлено: 3");
    expect(out.value).toMatchObject({ ok: true, stoppedByTime: false });
    // The deadline reaches the SOAP loops.
    expect(typeof m.syncFiscalInvoices.mock.calls[0]![0].shouldStop).toBe("function");
    expect(typeof m.enrichFiscalInvoiceDetails.mock.calls[0]![0].shouldStop).toBe("function");
  });

  it("deadline hit during enrich: remaining chunks and auto-match skipped, still ok", async () => {
    const c = clock();
    m.syncFiscalInvoices.mockImplementation(async () => {
      c.advance(100_000);
      return syncResult();
    });
    m.enrichFiscalInvoiceDetails.mockImplementation(async ({ shouldStop }: { shouldStop: () => boolean }) => {
      c.advance(100_000);
      return { processed: 40, settledFound: 0, retryLater: 0, remaining: 300, stoppedByTime: shouldStop() };
    });
    const out = await runEfacturaSalesJob({ now: c.now, budgetMs: JOB_TIME_BUDGET_MS });
    // 100 s sync + 100 s chunk 1 + 100 s chunk 2 (stopped inside at 300 s ≥ 240 s).
    expect(m.enrichFiscalInvoiceDetails).toHaveBeenCalledTimes(2);
    expect(m.runAutoMatch).not.toHaveBeenCalled();
    expect(out.summary).toBe(
      "найдено в e-Factura: 12 (принятые 12, поиск 0, архив 0), новых из архива: 0, детали: 80 (осталось 300), сопоставление оплат — в следующий запуск; остановлено по времени, остаток — в следующий запуск",
    );
    expect(out.value).toMatchObject({ ok: true, stoppedByTime: true, match: { skipped: "time_budget" } });
  });

  it("deadline hit during discovery: no enrich, no auto-match", async () => {
    m.syncFiscalInvoices.mockResolvedValue({ ...syncResult(true), fetched: 5, upserted: 5 });
    const out = await runEfacturaSalesJob();
    expect(m.enrichFiscalInvoiceDetails).not.toHaveBeenCalled();
    expect(m.runAutoMatch).not.toHaveBeenCalled();
    expect(out.summary).toContain("; остановлено по времени, остаток — в следующий запуск");
  });

  it("mock mode is a skip", async () => {
    m.live = false;
    expect(await runEfacturaSalesJob()).toMatchObject({ skipped: "efactura_mock" });
    expect(m.syncFiscalInvoices).not.toHaveBeenCalled();
  });

  it("summary wording", () => {
    const base = {
      fetched: 1,
      searchedListed: 0,
      archivedListed: 0,
      archivedCreated: 0,
      statusUpdated: 0,
      enrichProcessed: 0,
      enrichRemaining: 0,
      matched: 0,
      stoppedByTime: false,
    };
    expect(salesSummary(base)).toBe(
      "найдено в e-Factura: 1 (принятые 1, поиск 0, архив 0), новых из архива: 0, детали: 0, оплат сопоставлено: 0",
    );
    expect(salesSummary({ ...base, failedLists: ["accepted"] })).toMatch(/; не ответили списки: принятые$/);
  });

  it("a run with an empty accepted list still shows what search + archive refreshed", async () => {
    m.syncFiscalInvoices.mockResolvedValue({
      ...syncResult(),
      fetched: 0,
      upserted: 0,
      searchedListed: 410,
      searchedUpserted: 410,
      archivedListed: 663,
      archivedCreated: 2,
      statusUpdated: 1,
    });
    m.enrichFiscalInvoiceDetails.mockResolvedValue({ processed: 5, settledFound: 0, retryLater: 0, remaining: 0, stoppedByTime: false });
    const out = await runEfacturaSalesJob();
    expect(out.summary).toBe(
      "найдено в e-Factura: 1073 (принятые 0, поиск 410, архив 663), новых из архива: 2, статус изменился: 1, детали: 5, оплат сопоставлено: 3",
    );
  });
});

describe("e-Factura purchases job", () => {
  const base: PurchaseSyncResult = {
    skipped: null,
    discovered: 40,
    imported: 3,
    autoPosted: 7,
    autoIgnored: 2,
    needsReview: 2109,
    needsReviewInvoices: 555,
    remainingDetails: 0,
    failedDetails: 0,
    stoppedByTime: false,
  };

  it("summary counts invoices to review, lines in brackets", () => {
    expect(purchasesSummary(base)).toBe("найдено: 40, новых фактур: 3, строк проведено авто: 7, фактур к разбору: 555 (строк: 2109)");
    expect(purchasesSummary({ ...base, failedDetails: 2, stoppedByTime: true })).toBe(
      "найдено: 40, новых фактур: 3, строк проведено авто: 7, фактур к разбору: 555 (строк: 2109), не скачано XML: 2; остановлено по времени, остаток — в следующий запуск",
    );
  });

  it("passes the deadline into the sync", async () => {
    m.syncPurchaseInvoices.mockResolvedValue(base);
    const c = clock();
    const out = await runEfacturaPurchasesJob({ now: c.now, budgetMs: 1000 });
    const { shouldStop } = m.syncPurchaseInvoices.mock.calls[0]![0] as { shouldStop: () => boolean };
    expect(shouldStop()).toBe(false);
    c.advance(1000);
    expect(shouldStop()).toBe(true);
    expect(out.summary).toContain("фактур к разбору: 555");
  });

  it("asks the Telegram group after the sync, inside the same budget; their failure never fails the job", async () => {
    m.syncPurchaseInvoices.mockResolvedValue(base);
    const c = clock();
    const ask = vi.fn(async (shouldStop: () => boolean) => {
      expect(shouldStop()).toBe(false);
      c.advance(1000);
      expect(shouldStop()).toBe(true);
      return { skipped: null, asked: 3, rest: 2, failed: 0 } as const;
    });
    const out = await runEfacturaPurchasesJob({ now: c.now, budgetMs: 1000, askNewInvoices: ask });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(out.summary).toMatch(/; вопросов в Telegram: 3 \(ещё 2 — в следующий запуск\)$/);
    expect(out.value.telegramAsks).toMatchObject({ asked: 3 });

    const failing = await runEfacturaPurchasesJob({ askNewInvoices: async () => Promise.reject(new Error("boom")) });
    expect(failing.value.telegramAsks).toEqual({ error: "boom" });
    expect(failing.summary).toContain("вопросы в Telegram не отправлены");
  });

  it("skipped sync (mock mode) → no questions", async () => {
    m.syncPurchaseInvoices.mockResolvedValue({ ...base, skipped: "efactura_mock" });
    const ask = vi.fn();
    const out = await runEfacturaPurchasesJob({ askNewInvoices: ask });
    expect(ask).not.toHaveBeenCalled();
    expect(out.skipped).toBe("efactura_mock");
  });

  it("asksSummary shows refused messages and reopened questions (a silent stop is visible in «Журнал»)", () => {
    expect(asksSummary({ skipped: null, asked: 0, rest: 0, failed: 3 })).toBe(
      "; вопросы в Telegram не отправлены: 3 (Telegram отказал — проверьте бота в группе)",
    );
    expect(asksSummary({ skipped: null, asked: 2, rest: 1, failed: 1, reopened: 1 })).toBe(
      "; вопросов в Telegram: 2 (ещё 1 — в следующий запуск); вопросы в Telegram не отправлены: 1 (Telegram отказал — проверьте бота в группе); снова открыто вопросов без ответа 2 ч: 1",
    );
    expect(asksSummary({ error: "connection refused" })).toBe("; вопросы в Telegram не отправлены (ошибка: connection refused)");
  });

  it("asksSummary is empty when nothing was asked", () => {
    expect(asksSummary({ skipped: "not_configured", asked: 0, rest: 0, failed: 0 })).toBe("");
    expect(asksSummary({ skipped: "time_budget", asked: 0, rest: 0, failed: 0 })).toBe("; вопросы в Telegram — в следующий запуск");
  });
});
