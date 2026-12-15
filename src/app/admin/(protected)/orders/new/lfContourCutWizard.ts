/**
 * «Резка по контуру» in the admin order wizard: which large-format rows may
 * offer it (vinyl of the ORACAL MATT / ORACAL GLOSS families), the default
 * draft and the label on the row and the confirm step.
 */
import type { LfContourCutInput, LfContourCutShape } from "@/lib/largeFormat/lfContourCutTypes";
import { lfMaterialFamilyKey } from "@/lib/largeFormat/lfMaterialFamily";
import { parseSelectionValue } from "@/lib/largeFormat/lfMaterialFamilyUi";
import type { TranslationDictionary } from "@/lib/i18n/types";
import {
  isLfContourCutFamily,
  LF_CONTOUR_CUT_MIN_SIDE_MM,
  lfContourCutMaxInsetMm,
  lfContourCutMaxPieceMm,
  lfContourCutPieceIssue,
  lfContourCutSettings,
  type LfContourCutSettings,
} from "@/lib/largeFormat/lfContourCut";
import { LF_CUT_FRAME_WIDTH_MM } from "@/lib/largeFormat/lfContourCutTypes";

/**
 * Copies the roll is picked for: a cut line is billed per piece (its frames go
 * across the roll), so the roll is chosen for ONE piece, as on the server.
 * Use it wherever the wizard resolves the billing roll (price, hint, preview).
 */
export function lfRollPickQuantity(contourCut: LfContourCutInput | null | undefined, copies: number | null): number | null {
  return contourCut ? 1 : copies;
}

/** Radius of a new «Скруглённый» cut (mm). */
export const LF_CONTOUR_CUT_DEFAULT_RADIUS_MM = 3;

type LfContourCutCopy = TranslationDictionary["admin"]["newOrderPage"]["lfContourCut"];

/** Shape name in the admin language. */
export function lfContourCutShapeLabel(shape: LfContourCutShape, copy: LfContourCutCopy): string {
  return shape === "rounded" ? copy.shapeRounded : shape === "traced" ? copy.shapeTraced : copy.shapeRect;
}

/**
 * Family key of a large-format row's selection (`family:<key>` or
 * `material:<id>` → that material's family); null when unknown.
 */
export function lfSelectionFamilyKey(
  selectionValue: string | null,
  materialId: string | null,
  materials: readonly { id: string; name: string }[],
): string | null {
  const sel = parseSelectionValue(selectionValue ?? (materialId ? `material:${materialId}` : null));
  if (sel.type === "family" && sel.id) return sel.id;
  const id = sel.type === "material" ? sel.id : materialId;
  const mat = id ? materials.find((m) => m.id === id) : undefined;
  return mat ? lfMaterialFamilyKey(mat.name) : null;
}

/** The row's material may be contour-cut (ORACAL MATT / GLOSS). */
export function lfSelectionAllowsContourCut(
  selectionValue: string | null,
  materialId: string | null,
  materials: readonly { id: string; name: string }[],
): boolean {
  const key = lfSelectionFamilyKey(selectionValue, materialId, materials);
  return key != null && isLfContourCutFamily(key);
}

/**
 * A freshly ticked «Резка по контуру»: along the artwork's outline (its
 * transparent background; a file without one is cut as a rectangle), no
 * outline. Lines saved earlier keep their own shape.
 */
export function defaultLfContourCut(): LfContourCutInput {
  return { enabled: true, shape: "traced", outline: false };
}

/**
 * Cut settings to restore when «Резка по контуру» is ticked again: the row's
 * own last settings, else the last ones used in this session, else the default.
 */
export function reTickedLfContourCut(
  rowLast: LfContourCutInput | null,
  sessionLast: LfContourCutInput | null,
): LfContourCutInput {
  return { ...(rowLast ?? sessionLast ?? defaultLfContourCut()), enabled: true };
}

/** Shape change keeps the outline; a rounded cut gets a radius when it has none. */
export function withLfContourCutShape(cut: LfContourCutInput, shape: LfContourCutShape): LfContourCutInput {
  if (shape === "rounded") {
    return { ...cut, shape, radiusMm: cut.radiusMm ?? LF_CONTOUR_CUT_DEFAULT_RADIUS_MM };
  }
  const { radiusMm: _r, ...rest } = cut;
  void _r;
  return { ...rest, shape };
}

/** «Резка по контуру: скруглённый R3 мм · чёрная обводка» (admin language). */
export function lfContourCutLabel(cut: LfContourCutInput, copy: LfContourCutCopy): string {
  const shape =
    cut.shape === "rounded"
      ? copy.roundedShort(cut.radiusMm ?? LF_CONTOUR_CUT_DEFAULT_RADIUS_MM)
      : lfContourCutShapeLabel(cut.shape, copy).toLowerCase();
  return copy.summary(shape, cut.outline);
}

/**
 * Cut-specific problem of a row's size (cm), in the admin language: too big
 * for a cut frame («не больше 33×96 см, рамка 37×100 см»), a side under
 * 5 mm, or an inset that leaves no cut line. Null when the size is fine.
 * Shown instead of the roll-width / price messages, which do not apply.
 */
export function lfContourCutPieceMessage(
  widthCm: number,
  heightCm: number,
  cut: LfContourCutInput,
  copy: Pick<LfContourCutCopy, "tooBig" | "tooSmall" | "insetTooLarge">,
  settings?: LfContourCutSettings | null,
): string | null {
  if (!Number.isFinite(widthCm) || !Number.isFinite(heightCm) || widthCm <= 0 || heightCm <= 0) return null;
  const frameLengthMm = lfContourCutSettings(settings ?? {}).lfContourCutFrameLengthMm;
  const issue = lfContourCutPieceIssue(widthCm * 10, heightCm * 10, cut, frameLengthMm);
  if (issue === "lf_contour_cut_too_small") return copy.tooSmall(LF_CONTOUR_CUT_MIN_SIDE_MM);
  if (issue === "lf_contour_cut_inset_too_large") {
    return copy.insetTooLarge(Math.floor(lfContourCutMaxInsetMm(widthCm * 10, heightCm * 10) * 10) / 10);
  }
  if (issue === "lf_contour_cut_does_not_fit") {
    const max = lfContourCutMaxPieceMm(frameLengthMm);
    return copy.tooBig(max.widthMm / 10, max.heightMm / 10, LF_CUT_FRAME_WIDTH_MM / 10, frameLengthMm / 10);
  }
  return null;
}
