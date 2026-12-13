import { describe, expect, it } from "vitest";
import { emailRowHead, emailStatusSuffix } from "./ShopOrderPanel";

describe("customer e-mails of an order", () => {
  it("a message being sent is not called sent; after two minutes it is not confirmed", () => {
    const l = { sent: "Отправлено", sending: "Отправляется", unconfirmed: "Не подтверждено", failed: "ошибка", logged: "журнал" };
    const now = Date.parse("2026-12-14T10:02:00Z");
    const head = (status: string, createdAt: string) => emailRowHead({ status, createdAt }, l, now);
    expect(head("sending", "2026-12-14T10:00:01Z")).toBe("Отправляется");
    expect(head("sending", "2026-12-14T10:00:00Z")).toBe("Не подтверждено");
    for (const s of ["sent", "logged", "failed"]) expect(head(s, "2026-12-14T09:00:00Z")).toBe("Отправлено");
    expect(emailStatusSuffix("sending", l)).toBe("");
  });
});
