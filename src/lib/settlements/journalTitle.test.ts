import { describe, expect, it } from "vitest";
import { getSettlementExtraLabels, journalDay, journalText, journalTitle } from "./checkLabels";
import { ignoreAuditEntry } from "@/lib/reconciliation/ignoreAudit";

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

describe("journal: dates in free text (A-7) and «Игнорировать» (B-12)", () => {
  it("a nightly import summary and a moved-payment reason read dd.mm.yyyy", () => {
    const d = J.details("job_run", { job: "maib_statements", ok: true, summary: "2026-12-18 – 2026-12-25: из банка 12, новых: 3" });
    expect(d).toBe("Банк maib · 18.12.2026 – 25.12.2026: из банка 12, новых: 3");
    expect(J.details("auto_replan", { reason: "Снято с EBX000001: её оплатил платёж 549 от 2026-09-11 (номер в назначении)" })).toContain(
      "платёж 549 от 11.09.2026",
    );
    expect(journalText("сбой 2026-12-18T21:30:00.000Z")).toBe("сбой 18.12.2026");
    expect(journalText("2026-12-18T23:30:00.000Z")).toBe("19.12.2026");
    expect(journalText("EBP000774444 · п/п 2026")).toBe("EBP000774444 · п/п 2026");
  });

  it("«Игнорировать» / «вернуть» have readable titles and details", () => {
    const entry = ignoreAuditEntry(
      {
        id: "t1",
        matchStatus: "UNMATCHED",
        bookingDate: new Date("2026-12-21T00:00:00.000Z"),
        amount: "770.00",
        direction: "CREDIT",
        counterpartyName: " FAN-FAN SRL ",
        counterpartyIdno: "1003600000001",
        documentNumber: "611",
      },
      true,
      "розница по карте",
    );
    expect(entry).toMatchObject({ action: "payment_ignored", entityType: "bank_transaction", entityId: "t1", amount: 770 });
    expect(journalTitle(J, { action: entry.action, details: entry.details! })).toBe("Платёж отмечен «Игнорировать»");
    expect(J.details(entry.action, entry.details!)).toBe("п/п 611 · FAN-FAN SRL · 21.12.2026 · «розница по карте»");
    const back = ignoreAuditEntry({ ...entry, id: "t1", matchStatus: "IGNORED", bookingDate: new Date("2026-12-21T00:00:00.000Z"), amount: 770, direction: "CREDIT", counterpartyName: null, counterpartyIdno: null, documentNumber: null }, false);
    expect(back.action).toBe("payment_unignored");
    expect(journalTitle(J, { action: back.action, details: back.details! })).toBe("Платёж возвращён из «Игнорировать»");
    expect(getSettlementExtraLabels("ro").journal.actions.payment_ignored).toBe("Plată marcată «Ignoră»");
  });
});

describe("journal: supplier-match reasons in RO (A-5)", () => {
  it("an auto-confirm reason reads Romanian in the RO journal, Russian in RU", () => {
    const d = { document: "EBN000025614", confidence: 100, reason: "Номер EBN000025614 указан в назначении платежа; сумма совпадает" };
    expect(getSettlementExtraLabels("ro").journal.details("auto_confirm", d)).toBe(
      "EBN000025614 · 100% · Numărul EBN000025614 e indicat în destinația plății; suma coincide",
    );
    expect(J.details("auto_confirm", d)).toContain("указан в назначении платежа");
  });
});
