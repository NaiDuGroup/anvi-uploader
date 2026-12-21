import { describe, expect, it } from "vitest";
import { isEditorPage } from "./unsavedInput";

describe("pages a notice must not leave", () => {
  it("forms, wizards and editors", () => {
    for (const p of [
      "/admin/orders/new",
      "/admin/orders/abc/edit",
      "/admin/orders/abc/edit/",
      "/admin/invoices/new",
      "/admin/invoices/abc/edit",
      "/admin/stock/stocktake",
      "/admin/stock/prices",
      "/admin/stock/incoming-invoices/abc",
      "/admin/stock/imports/abc",
      "/admin/stock/print/dtf",
      "/admin/bookkeeping/purchases/abc",
      "/admin/bookkeeping/reconciliation",
      "/admin/settings",
      "/admin/design-studio/abc",
      "/admin/workshop-batches",
      "/admin/shop/promo",
      "/admin/mug-catalog",
    ]) {
      expect(isEditorPage(p), p).toBe(true);
    }
  });
  it("lists are left (their fields and dialogs are looked at apart)", () => {
    for (const p of ["/admin/orders", "/admin/inbox", "/admin/invoices", "/admin/invoices/abc", "/admin/workshop-board", "/admin/clients", "/admin/stock"]) {
      expect(isEditorPage(p), p).toBe(false);
    }
  });
});
