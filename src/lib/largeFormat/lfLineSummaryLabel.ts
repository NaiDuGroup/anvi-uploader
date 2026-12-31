import { lfLineCanvasEdge, type LfCanvasEdge } from "./canvasEdge";
import { lfContourCutSummaryRu, storedLfContourCutInput } from "./lfContourCut";
import type { LfContourCutInput } from "./lfContourCutTypes";
import { lfFinishingSummaryRu, type LfFinishingInput } from "./lfFinishing";
import { lfKitTitleRu } from "./lfKits";
import { parseLargeFormatLineData } from "./parseLargeFormatLineData";
import { lfSheetsCountRu } from "./lfSheet";
import type { LargeFormatLineData } from "./types";

export interface LfLineSummaryParts {
  materialName: string;
  widthCm: number;
  heightCm: number;
  quantity: number;
  /**
   * Staff text (Russian) of the line's extras: the roll-up / X-banner set
   * and / or the banner finishing; null without extras. Shown in the admin.
   */
  extrasRu: string | null;
  /** Sheet material line: «3 листа A1»; null for roll lines. */
  sheetsLabel?: string | null;
  /** «Край холста»: set only for a canvas line with white sides (the mirror is the norm). */
  canvasEdge?: LfCanvasEdge;
  /** «Резка по контуру» as chosen (shape, radius, outline) — the dealer cabinet shows it in its language. */
  contourCut?: LfContourCutInput;
  /** Banner finishing as chosen — the cabinet shows it in its language. */
  finishing?: LfFinishingInput;
}

/** Compact LF line facts for admin order list rows (material + size + qty). */
export function lfLineSummaryPartsFromRaw(raw: unknown): LfLineSummaryParts | null {
  const data = parseLargeFormatLineData(raw);
  if (!data) return null;

  const name = data.materialSnapshot?.name;
  if (typeof name !== "string" || name.trim() === "") return null;

  return {
    materialName: name.trim(),
    widthCm: data.printWidthCm,
    heightCm: data.printHeightCm,
    quantity: data.quantity,
    extrasRu: lfLineExtrasRu(data),
    ...(lfLineCanvasEdge(data) === "white" ? { canvasEdge: "white" as const } : {}),
    ...((): { contourCut?: LfContourCutInput } => {
      const cut = storedLfContourCutInput(data.contourCut);
      return cut ? { contourCut: cut } : {};
    })(),
    ...(data.finishing ? { finishing: data.finishing.input } : {}),
    ...(data.sheetLayout
      ? { sheetsLabel: lfSheetsCountRu(data.sheetLayout.sheetsCount, data.sheetLayout) }
      : {}),
  };
}

/** «Roll-up 80×200 со стойкой» / «люверсы шаг ≤50 см по периметру (12 шт.), проклейка …»; null without extras. */
export function lfLineExtrasRu(data: {
  kit?: LargeFormatLineData["kit"];
  finishing?: LargeFormatLineData["finishing"];
  contourCut?: LargeFormatLineData["contourCut"];
}): string | null {
  const parts: string[] = [];
  if (data.kit) {
    parts.push(lfKitTitleRu(data.kit));
    if (data.kit.cornerEyelets) parts.push("люверсы по углам (4 шт.)");
  }
  const finishing: string = lfFinishingSummaryRu(data.finishing);
  if (finishing) parts.push(finishing);
  // «Резка по контуру» (Purcell): shape and frames.
  const cut = lfContourCutSummaryRu(data.contourCut);
  if (cut) parts.push(cut);
  return parts.length ? parts.join(", ") : null;
}
