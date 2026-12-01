/**
 * «Резка по контуру» in the admin order wizard: which large-format rows may
 * offer it (vinyl of the ORACAL MATT / ORACAL GLOSS families), the default
 * draft and the label on the row and the confirm step.
 */
import type { LfContourCutInput, LfContourCutShape } from "@/lib/largeFormat/lfContourCutTypes";
import { lfMaterialFamilyKey } from "@/lib/largeFormat/lfMaterialFamily";
import { parseSelectionValue } from "@/lib/largeFormat/lfMaterialFamilyUi";
import { isLfContourCutFamily } from "@/lib/validations";

/** Radius of a new «Скруглённый» cut (mm). */
export const LF_CONTOUR_CUT_DEFAULT_RADIUS_MM = 3;

export const LF_CONTOUR_CUT_SHAPE_RU: Readonly<Record<LfContourCutShape, string>> = {
  rect: "Прямоугольник",
  rounded: "Скруглённый",
  traced: "По контуру картинки",
};

export const LF_CONTOUR_CUT_HINT_RU = "Раскладка в кадры 37 см для резки, файлы печати и реза скачиваются на доске цеха";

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

/** A freshly ticked «Резка по контуру»: rectangle, no outline. */
export function defaultLfContourCut(): LfContourCutInput {
  return { enabled: true, shape: "rect", outline: false };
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

/** «Резка по контуру: скруглённый R3 мм · чёрная обводка». */
export function lfContourCutLabelRu(cut: LfContourCutInput): string {
  const shape =
    cut.shape === "rounded"
      ? `скруглённый R${cut.radiusMm ?? LF_CONTOUR_CUT_DEFAULT_RADIUS_MM} мм`
      : LF_CONTOUR_CUT_SHAPE_RU[cut.shape].toLowerCase();
  return `Резка по контуру: ${shape}${cut.outline ? " · чёрная обводка" : ""}`;
}
