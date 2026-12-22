import { prisma } from "@/lib/prisma";
import type { AdminOrderLineInput } from "@/lib/validations";
import { lineLfContourCut } from "./lfContourCut";
import { findMatchingLfSizePreset, lfLineMayMatchSizePreset, lfSizePresetsApplyTo } from "./lfPresetPricing";
import type { LargeFormatCustomerType } from "./types";

/**
 * Server side of the rule «прайс главнее»: a wide-format line typed with a
 * custom size that is on the material's price list is billed as that size
 * preset — the same as if the preset had been picked. The server decides, so
 * typing «30 × 42» by hand never gets a lower price than the 30 × 42 preset.
 * Retail only: dealers are always billed per metre (`lfSizePresetsApplyTo`).
 */

/** The active preset of `materialId` with this size (either orientation), or null. */
export async function findMatchingActiveLfSizePreset(
  materialId: string,
  widthCm: number,
  heightCm: number,
  customerType: LargeFormatCustomerType,
): Promise<{ id: string } | null> {
  // Dealers are billed per metre: the price list never applies to them.
  if (!lfSizePresetsApplyTo(customerType)) return null;
  const presets = await prisma.lfMaterialSizePreset.findMany({
    where: { materialId, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { widthCm: "asc" }],
  });
  return findMatchingLfSizePreset(presets, widthCm, heightCm, customerType);
}

/**
 * Order lines with `lfSizePresetId` filled in where a custom size equals an
 * active preset of the line's material (`lfLineMayMatchSizePreset`). Runs
 * before same-material pooling (`groupLinesForPacking`), so a matched line is
 * priced on its own by the preset, like a line with a picked preset. Lines
 * that do not match come back unchanged (same object).
 */
export async function withMatchedLfSizePresets<L extends AdminOrderLineInput>(lines: readonly L[]): Promise<L[]> {
  const candidates = (l: L): boolean =>
    l.productType === "large_format_print" &&
    !l.lfSizePresetId &&
    !!l.customerType &&
    lfSizePresetsApplyTo(l.customerType) &&
    Number.isFinite(l.printWidthCm) &&
    Number.isFinite(l.printHeightCm) &&
    lfLineMayMatchSizePreset({
      largeFormatMaterialId: l.largeFormatMaterialId,
      materialFamilyKey: l.materialFamilyKey,
      contourCut: lineLfContourCut(l),
      lfKit: l.lfKit,
    });
  const materialIds = [...new Set(lines.filter(candidates).map((l) => l.largeFormatMaterialId!))];
  if (materialIds.length === 0) return [...lines];
  const presets = await prisma.lfMaterialSizePreset.findMany({
    where: { materialId: { in: materialIds }, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { widthCm: "asc" }],
  });
  return lines.map((l) => {
    if (!candidates(l)) return l;
    const own = presets.filter((p) => p.materialId === l.largeFormatMaterialId);
    const match = findMatchingLfSizePreset(own, l.printWidthCm!, l.printHeightCm!, l.customerType!);
    return match ? { ...l, lfSizePresetId: match.id } : l;
  });
}
