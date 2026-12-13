import type { SublimationDraft } from "@/lib/sublimation/sublimationDraft";
import type { UvDraft } from "@/lib/uv/uvDraft";

/** The quantity fields of a wizard row: `copiesStr`, mirrored from the draft on UV / sublimation rows. */
interface QuantityRow {
  productType: string;
  copiesStr: string;
  uv: UvDraft | null;
  sublimation: SublimationDraft | null;
}

/** The row with its quantity set where its type keeps it. DTF (sizes) is left alone. */
export function withRowQuantity<T extends QuantityRow>(a: T, quantity: number): T {
  const quantityStr = String(quantity);
  if (a.productType === "dtf_apparel") return a;
  if (a.productType === "uv_print") {
    return a.uv ? { ...a, copiesStr: quantityStr, uv: { ...a.uv, quantityStr } } : a;
  }
  if (a.productType === "sublimation_print") {
    return a.sublimation ? { ...a, copiesStr: quantityStr, sublimation: { ...a.sublimation, quantityStr } } : a;
  }
  return { ...a, copiesStr: quantityStr };
}

/**
 * Quantity a row keeps when its type changes: the typed run, else — while the
 * row still says 1 — the number in its file name (`named`; null when there is
 * none or the manager chose «Оставить 1»).
 */
export function carriedQuantity(copiesStr: string, named: number | null): number | null {
  const typed = Number(copiesStr);
  return Number.isInteger(typed) && typed > 1 ? typed : named;
}

/** A UV / sublimation draft made by the type change starts at 1: give it the carried quantity. */
export function withCarriedDraftQuantity<T extends QuantityRow>(a: T, quantity: number | null): T {
  const hasDraft = a.productType === "uv_print" || a.productType === "sublimation_print";
  return hasDraft && quantity != null && a.copiesStr === "1" ? withRowQuantity(a, quantity) : a;
}
