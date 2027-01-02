import { parseCustomItemLineData } from "@/lib/customItem";
import { parseStockItemLineData } from "@/lib/stockItem/stockItem";
import { lfContourCutGeometry, storedLfContourCutInput } from "@/lib/largeFormat/lfContourCut";
import { normalizeLfFinishing, type LfFinishingInput } from "@/lib/largeFormat/lfFinishing";

/**
 * What a line IS, apart from how many (`spec`), and how many (`qty`): the
 * dealer edit keeps a studio price only while the spec is the same
 * (`applyStoredLinePricesToResolved`, dealer mode). Pricing figures, costs and
 * catalog names never take part, so a re-resolve of an unchanged line gives
 * the same key. Sheet products are compared by `sheetLineRunUnchanged`.
 * Pure (unit-tested).
 */

export interface LineSpecSource {
  productType: string;
  files: readonly { paperType?: string | null; color?: string | null; pageCount?: number | null; photoMagnet?: { finish: string } | null }[];
  stockVariantId?: string | null;
  customItemData?: unknown;
  stockItemData?: unknown;
  largeFormatLineData?: unknown;
  dtfLineData?: unknown;
  uvLineData?: unknown;
  sublimationLineData?: unknown;
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v != null && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : null);
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? v.map((x) => rec(x) ?? {}) : []);
const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
const s = (v: unknown): string | null => (typeof v === "string" ? v.trim() : v == null ? null : String(v));

function pick(o: Rec | null, keys: readonly string[]): Rec | null {
  if (!o) return null;
  const out: Rec = {};
  for (const k of keys) {
    const v = o[k];
    out[k] = typeof v === "number" ? n(v) : typeof v === "string" ? v.trim() : v ?? null;
  }
  return out;
}

export function lineSpecKey(src: LineSpecSource): { spec: string; qty: number | null } {
  const pt = src.productType;
  switch (pt) {
    case "paper_print": {
      // Format, colour mode, pages per file (copies are the quantity); a photo magnet is another product than the photo.
      const files = src.files
        .map((f) => `${s(f.paperType) ?? ""}|${s(f.color) ?? ""}|${n(f.pageCount) ?? 1}${f.photoMagnet ? `|magnet-${f.photoMagnet.finish}` : ""}`)
        .sort();
      return { spec: `paper:${files.join(";")}`, qty: null };
    }
    case "mug":
    case "notebook":
    case "pen":
      return { spec: `${pt}:${src.stockVariantId ?? "other"}`, qty: null };
    case "custom_item": {
      const d = parseCustomItemLineData(src.customItemData);
      return { spec: `custom:${(d?.name ?? "").toLocaleLowerCase()}`, qty: d?.quantity ?? null };
    }
    case "stock_item":
      return { spec: `stock:${src.stockVariantId ?? ""}`, qty: parseStockItemLineData(src.stockItemData)?.quantity ?? null };
    case "large_format_print": {
      const d = rec(src.largeFormatLineData);
      // `canvasEdge` is left out: white or mirrored canvas sides cost the same.
      const material = s(d?.materialFamilyKey) ?? s(rec(d?.materialSnapshot)?.id);
      const cut = storedLfContourCutInput(rec(d?.contourCut) as Parameters<typeof storedLfContourCutInput>[0]);
      const spec = {
        material,
        w: n(d?.printWidthCm),
        h: n(d?.printHeightCm),
        preset: s(rec(d?.sizePresetSnapshot)?.presetId),
        wrap: n(d?.galleryWrapCm),
        finishing: normalizeLfFinishing(rec(d?.finishing)?.input as LfFinishingInput | undefined),
        kit: s(rec(d?.kit)?.id),
        // The black outline is left out: it costs nothing.
        cut: cut ? lfContourCutGeometry(cut) : null,
      };
      return { spec: `lf:${JSON.stringify(spec)}`, qty: n(d?.quantity) };
    }
    case "dtf_apparel": {
      const d = rec(src.dtfLineData);
      const g = rec(d?.garment);
      const spec = {
        source: s(d?.garmentSource),
        garment: s(g?.garmentProductId),
        variant: s(g?.variantId),
        color: s(g?.colorName),
        sizes: arr(d?.sizes)
          .map((z) => `${s(z.size)}:${n(z.quantity)}`)
          .sort(),
        zones: arr(d?.zones).map((z) =>
          pick(z, ["placement", "placementNote", "presetId", "widthCm", "heightCm", "noPress", "unplaced"]),
        ),
        mode: s(d?.clientMode),
      };
      return { spec: `dtf:${JSON.stringify(spec)}`, qty: n(d?.quantity) };
    }
    case "uv_print": {
      const d = rec(src.uvLineData);
      const spec = {
        source: s(d?.source),
        technique: s(d?.technique),
        item: s(rec(d?.item)?.variantId),
        client: pick(rec(d?.clientItem), ["description", "widthCm", "heightCm"]),
        zones: arr(d?.zones).map((z) => pick(z, ["placement", "widthCm", "heightCm", "whiteLayers", "varnish", "primer"])),
      };
      return { spec: `uv:${JSON.stringify(spec)}`, qty: n(d?.quantity) };
    }
    case "sublimation_print": {
      const d = rec(src.sublimationLineData);
      const spec = {
        source: s(d?.source),
        item: s(rec(d?.item)?.variantId),
        client: pick(rec(d?.clientItem), ["description", "widthCm", "heightCm"]),
        // Only on two-sided lines, so one-sided keys stay what they were.
        ...(d?.sides === 2 ? { sides: 2 } : {}),
      };
      return { spec: `subl:${JSON.stringify(spec)}`, qty: n(d?.quantity) };
    }
    default:
      return { spec: `${pt}:${JSON.stringify(src.files.map((f) => s(f.paperType)))}`, qty: null };
  }
}

/**
 * Dealer edit: may the studio's price of the stored line stay on the edited one?
 * A price per piece needs the same spec (a quantity change multiplies it);
 * a line total (large format, DTF, UV, sublimation) needs the same spec AND quantity.
 */
export function storedLinePriceStillApplies(
  next: LineSpecSource,
  prev: LineSpecSource,
  kind: "unit" | "lineTotal",
): boolean {
  if (next.productType !== prev.productType) return false;
  const a = lineSpecKey(next);
  const b = lineSpecKey(prev);
  if (a.spec !== b.spec) return false;
  return kind === "unit" || a.qty === b.qty;
}
