import { describe, expect, it } from "vitest";
import type { SublimationDraft } from "@/lib/sublimation/sublimationDraft";
import type { UvDraft } from "@/lib/uv/uvDraft";
import { carriedQuantity, withCarriedDraftQuantity, withRowQuantity } from "./rowQuantity";

const row = (productType: string, copiesStr = "1") => ({
  productType,
  copiesStr,
  uv: productType === "uv_print" ? ({ quantityStr: copiesStr } as UvDraft) : null,
  sublimation: productType === "sublimation_print" ? ({ quantityStr: copiesStr } as SublimationDraft) : null,
});

describe("row quantity", () => {
  it("goes where the type keeps it; DTF sizes are left alone", () => {
    expect(withRowQuantity(row("paper_print"), 48).copiesStr).toBe("48");
    expect(withRowQuantity(row("uv_print"), 48)).toMatchObject({ copiesStr: "48", uv: { quantityStr: "48" } });
    expect(withRowQuantity(row("sublimation_print"), 48)).toMatchObject({ copiesStr: "48", sublimation: { quantityStr: "48" } });
    expect(withRowQuantity(row("dtf_apparel"), 48).copiesStr).toBe("1");
  });

  it("a type change carries the typed run, else the number in the name", () => {
    expect(carriedQuantity("30", 48)).toBe(30);
    expect(carriedQuantity("1", 48)).toBe(48);
    expect(carriedQuantity("", 48)).toBe(48);
    expect(carriedQuantity("1", null)).toBeNull();
  });

  it("fills only a UV / sublimation draft that starts at 1", () => {
    expect(withCarriedDraftQuantity(row("uv_print"), 48).uv?.quantityStr).toBe("48");
    expect(withCarriedDraftQuantity(row("uv_print", "5"), 48).uv?.quantityStr).toBe("5");
    expect(withCarriedDraftQuantity(row("business_card"), 48).copiesStr).toBe("1");
  });
});
