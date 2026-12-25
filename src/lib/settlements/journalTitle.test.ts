import { describe, expect, it } from "vitest";
import { getSettlementExtraLabels, journalDay, journalTitle } from "./checkLabels";

const J = getSettlementExtraLabels("ru").journal;

describe("journal titles and details (QA #7, #15, #16)", () => {
  it("a payment order with no clear bank answer is not «Платёжка не создана»", () => {
    expect(journalTitle(J, { action: "supplier_payment_failed", details: { status: "send_unknown" } })).toBe(
      "Банк не ответил — проверьте платёжку в maib",
    );
    expect(journalTitle(J, { action: "supplier_payment_failed", details: { status: "failed_validation" } })).toBe(
      "Платёжка не создана",
    );
  });

  it("«Изменил дату начала учёта» only when the date changed", () => {
    const termOnly = {
      startDate: "2026-01-01",
      carryMonths: 3,
      previousStartDate: "2026-01-01",
      previousCarryMonths: 3,
      paymentTermDays: 30,
      previousPaymentTermDays: 14,
    };
    expect(journalTitle(J, { action: "cutover_set", details: termOnly })).toBe("Изменил срок оплаты клиентов");
    expect(J.details("cutover_set", termOnly)).toBe("срок оплаты 30 дн.");
    const dateToo = { ...termOnly, startDate: "2026-02-01" };
    expect(journalTitle(J, { action: "cutover_set", details: dateToo })).toBe("Изменил дату начала учёта");
    expect(J.details("cutover_set", dateToo)).toBe("с 01.02.2026 · перенос 3 мес. · срок оплаты 30 дн.");
  });

  it("Russian words for raw keys, aborts, amounts and dates", () => {
    expect(J.details("check_dismissed", { key: "vat_anomaly:sales:1003600000001:x" })).toBe("НДС");
    expect(J.details("job_run", { job: "efactura_sales", error: "This operation was aborted", ok: false })).toContain(
      "не прошла: прервано (таймаут)",
    );
    expect(J.details("debt_reminder", { channel: "whatsapp", overdue: 8700 })).toMatch(/просрочено 8\s700,00 MDL/);
    expect(J.details("money_decision", { date: "2026-12-07", decision: "advance" })).toContain("07.12.2026");
    expect(journalDay("2026-12-07")).toBe("07.12.2026");
    expect(journalDay("п/п 5")).toBe("п/п 5");
  });
});
