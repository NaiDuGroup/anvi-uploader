export type LfContourCutShape = "rect" | "rounded" | "traced";
export type LfContourCutInput = {
  enabled: true;
  shape: LfContourCutShape;
  radiusMm?: number;
  insetMm?: number;
  outline: boolean;
};
export const LF_CONTOUR_CUT_FAMILIES = ["ORACAL MATT", "ORACAL GLOSS"] as const;
export const LF_CUT_FRAME_WIDTH_MM = 370;
export const LF_CUT_FRAME_DEFAULT_LENGTH_MM = 1000;
