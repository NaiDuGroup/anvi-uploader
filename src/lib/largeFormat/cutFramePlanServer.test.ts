import { describe, expect, it } from "vitest";
import { loadCutFramePlan } from "./cutFramePlanServer";
import { LayoutFileLoadError, layoutRouteErrorBody } from "./layoutRouteErrors";

const cut = { enabled: true, shape: "rect", outline: false };

function row(id: string, orderNumber: number, opts: { family?: string; materialName: string; w?: number; h?: number; quantity?: number }) {
  return {
    id,
    sortOrder: 0,
    productType: "large_format_print",
    productionStatus: "IN_PRODUCTION",
    largeFormatLineData: {
      materialSnapshot: { id: `m-${id}`, name: opts.materialName },
      ...(opts.family ? { pricingPolicy: "min_sufficient_width", materialFamilyKey: opts.family } : {}),
      printWidthCm: opts.w ?? 10,
      printHeightCm: opts.h ?? 3.5,
      quantity: opts.quantity ?? 10,
      customerType: "retail",
      contourCut: cut,
    },
    order: { orderNumber },
    files: [{ id: `f-${id}`, fileName: `${id}.png`, fileUrl: `uploads/${id}.png`, copies: opts.quantity ?? 10 }],
  };
}

function db(rows: unknown[]) {
  return { orderLine: { findMany: async () => rows } } as never;
}

describe("loadCutFramePlan", () => {
  it("plans lines of one family (family key or roll name)", async () => {
    const r = await loadCutFramePlan(
      db([row("a", 1, { family: "ORACAL MATT", materialName: "ORACAL MATT 1.62*50m" }), row("b", 2, { materialName: "ORACAL MATT 1.27*50m" })]),
      ["a", "b"],
      1000,
    );
    expect(r.ok).toBe(true);
  });

  it("refuses ORACAL MATT and GLOSS together (QA bug 4)", async () => {
    const r = await loadCutFramePlan(
      db([row("a", 1, { family: "ORACAL MATT", materialName: "ORACAL MATT 1.27*50m" }), row("b", 2, { materialName: "ORACAL GLOSS 1.27*50m" })]),
      ["a", "b"],
      1000,
    );
    expect(r).toMatchObject({ ok: false, status: 409, error: "cut_lines_mixed_families" });
    expect(r.ok ? "" : r.message).toContain("разных плёнках");
  });

  it("more than 500 frames: 422 with a Russian message, not a throw (QA bug 2)", async () => {
    // 30 × 90 cm: one piece per frame → 600 frames.
    const r = await loadCutFramePlan(db([row("a", 1, { materialName: "ORACAL MATT 1.27*50m", w: 30, h: 90, quantity: 600 })]), ["a"], 1000);
    expect(r).toMatchObject({ ok: false, status: 422, error: "cut_frames_too_many" });
    expect(r.ok ? "" : r.message).toContain("500");
  });
});

describe("layoutRouteErrorBody (QA A)", () => {
  it("a missing file → 422 with order number and file name in Russian", () => {
    const r = layoutRouteErrorBody(new LayoutFileLoadError("501.png", 9826));
    expect(r?.status).toBe(422);
    expect(r?.body).toMatchObject({ error: "file_load_failed", fileName: "501.png", orderNumber: 9826 });
    expect(r?.body.message).toBe(
      "Не удалось загрузить файл «501.png» заказа №9826 — снимите галочку с этой позиции или перезагрузите файл",
    );
  });

  it("other errors stay 500 (null)", () => {
    expect(layoutRouteErrorBody(new Error("boom"))).toBeNull();
    expect(layoutRouteErrorBody(new Error("cut_frames_too_many"))?.status).toBe(422);
  });
});
