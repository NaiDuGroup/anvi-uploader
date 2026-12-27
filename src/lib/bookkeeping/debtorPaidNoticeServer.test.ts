import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findMany: vi.fn(),
  report: vi.fn(),
  reminders: vi.fn(),
  sendTelegram: vi.fn(),
  bookSend: vi.fn(),
  bookOn: true,
  writeAudit: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { bankTransaction: { findMany: m.findMany } } }));
vi.mock("@/lib/notify/telegram", async (orig) => ({
  ...(await orig<typeof import("@/lib/notify/telegram")>()),
  sendTelegram: m.sendTelegram,
}));
vi.mock("@/lib/reconciliation/operational", () => ({
  loadOperationalIdnos: async () => new Set(["1002600003778", "1023600000396"]),
}));
vi.mock("@/lib/settlements/load", () => ({ computeSettlementsReport: m.report }));
vi.mock("@/lib/settlements/audit", () => ({ writeAudit: m.writeAudit }));
vi.mock("./reminderLoad", () => ({ loadLastReminders: m.reminders }));
vi.mock("@/lib/telegramBook/config", () => ({ bookChatId: () => (m.bookOn ? "-100123" : null) }));
vi.mock("@/lib/telegramBook/notify", () => ({ bookNotifier: () => (m.bookOn ? m.bookSend : undefined) }));

import { notifyDebtorPayments } from "./debtorPaidNoticeServer";

const NOW = new Date("2026-12-28T12:00:00Z");
const tx = (id: string, idno: string, amount: number) => ({
  id,
  amount,
  bookingDate: new Date("2026-12-28T00:00:00Z"),
  counterpartyIdno: idno,
  counterpartyName: `payer ${idno}`,
  matchStatus: "AUTO",
});

beforeEach(() => {
  vi.clearAllMocks();
  m.bookOn = true;
  m.findMany.mockResolvedValue([tx("a", "1001", 660), tx("b", "1002600003778", 9000)]);
  m.report.mockResolvedValue({
    rows: [
      { idno: "1001", name: "M-KARA TRANS", balance: 0, state: "settled", category: null },
      { idno: "1002600003778", name: "BC MAIB", balance: 50000, state: "service", category: null },
    ],
  });
  m.reminders.mockResolvedValue(new Map([["1001", { at: "2026-12-26T09:00:00Z", channel: "email", by: null }]]));
  m.bookSend.mockResolvedValue(true);
  m.sendTelegram.mockResolvedValue({ status: "sent" });
});

describe("notifyDebtorPayments", () => {
  it("sends plain text to the bookkeeping group and writes one «Журнал» entry", async () => {
    const out = await notifyDebtorPayments(["a", "b"], NOW);
    expect(out).toEqual({ told: 1, sentTo: "book", telegram: "sent" });
    expect(m.bookSend).toHaveBeenCalledWith("-100123", "💰 Оплаты от должников\n• M-KARA TRANS — 660 лей (28.12). Напоминали 26.12. Долг закрыт.");
    expect(m.sendTelegram).not.toHaveBeenCalled();
    expect(m.reminders).toHaveBeenCalledWith(["1001"]);
    expect(m.writeAudit).toHaveBeenCalledTimes(1);
    expect(m.writeAudit.mock.calls[0]![1]).toMatchObject({
      action: "debtor_paid_notice",
      counterpartyIdno: "1001",
      amount: 660,
      details: { sentTo: "book", telegram: "sent", items: [{ idno: "1001", paid: 660, debtBefore: 660, balanceAfter: 0 }] },
    });
  });

  it("without the bookkeeping group: HTML to the staff chat", async () => {
    m.bookOn = false;
    const out = await notifyDebtorPayments(["a"], NOW);
    expect(out.sentTo).toBe("staff");
    expect(m.sendTelegram.mock.calls[0]![0]).toMatch(/^<b>💰 Оплаты от должников<\/b>\n• M-KARA TRANS/);
  });

  it("only operational rows: no settlements load, nothing sent", async () => {
    m.findMany.mockResolvedValue([tx("b", "1002600003778", 9000)]);
    expect(await notifyDebtorPayments(["b"], NOW)).toEqual({ told: 0, sentTo: null, telegram: null });
    expect(m.report).not.toHaveBeenCalled();
    expect(m.writeAudit).not.toHaveBeenCalled();
  });

  it("never throws: a failing load is logged and ignored", async () => {
    m.report.mockRejectedValue(new Error("db down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await notifyDebtorPayments(["a"], NOW)).toEqual({ told: 0, sentTo: null, telegram: null });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("no ids: nothing loaded", async () => {
    await notifyDebtorPayments([], NOW);
    expect(m.findMany).not.toHaveBeenCalled();
  });
});
