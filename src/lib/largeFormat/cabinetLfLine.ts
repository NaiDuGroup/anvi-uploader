import type { LfFinishingInput } from "./lfFinishing";
import { isLfBannerMaterial, lfFinishingRowProblem, lfRowFinishingInput, type LfFinishingRow } from "./lfFinishingWizard";
import { parseSelectionValue } from "./lfMaterialFamilyUi";

/** Fields of a cabinet large-format position that decide its price. */
export interface CabinetLfRow extends LfFinishingRow {
  /** `material:<id>` or `family:<key>`. */
  selectionValue: string | null;
  presetId: string | null;
  widthStr: string;
  heightStr: string;
  quantityStr: string;
}

/** What the price quotes and the order line have in common, so the shown price is the stored one. */
export interface CabinetLfLineFields {
  largeFormatMaterialId?: string;
  materialFamilyKey?: string;
  printWidthCm: number;
  printHeightCm: number;
  quantity: number;
  lfSizePresetId: string | null;
  /** `{}` = asked, nothing chosen. */
  lfFinishing?: LfFinishingInput;
}

/** Request fields of a position; null while its material, size or quantity is not filled in. */
export function cabinetLfLineFields(row: CabinetLfRow): CabinetLfLineFields | null {
  const sel = parseSelectionValue(row.selectionValue);
  const printWidthCm: number = Number.parseFloat(row.widthStr);
  const printHeightCm: number = Number.parseFloat(row.heightStr);
  const quantity: number = Number.parseInt(row.quantityStr, 10);
  if (!sel.type || !sel.id || !(printWidthCm > 0) || !(printHeightCm > 0) || !(quantity >= 1)) return null;
  if (!Number.isFinite(printWidthCm) || !Number.isFinite(printHeightCm)) return null;
  const finishing: LfFinishingInput | null = lfRowFinishingInput(row);
  return {
    ...(sel.type === "family" ? { materialFamilyKey: sel.id } : { largeFormatMaterialId: sel.id }),
    printWidthCm,
    printHeightCm,
    quantity,
    lfSizePresetId: row.presetId,
    ...(finishing ? { lfFinishing: finishing } : {}),
  };
}

/** What the banner finishing of a position still misses; null for other materials. */
export function cabinetLfFinishingProblem(
  row: LfFinishingRow,
  materialName: string | null | undefined,
): ReturnType<typeof lfFinishingRowProblem> {
  return isLfBannerMaterial(materialName) ? lfFinishingRowProblem(row) : null;
}
