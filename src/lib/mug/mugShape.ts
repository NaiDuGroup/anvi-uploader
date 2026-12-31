/**
 * Physical shape of a mug for the 3D preview: the body is built from these
 * sizes (no GLB per mug), the handle is one of a few styles.
 *
 * Browser-safe: shared by the catalog API, order snapshots and the 3D previews.
 */

export const MUG_HANDLE_STYLES = ["classic", "heart", "none"] as const;
export type MugHandleStyle = (typeof MUG_HANDLE_STYLES)[number];

export type MugShape = {
  bodyHeightCm: number;
  topDiameterCm: number;
  bottomDiameterCm: number;
  handleStyle: MugHandleStyle;
  /** Height of the cork cup the ceramic stands in (cm), part of `bodyHeightCm`; absent = no cork. */
  corkBaseHeightCm?: number;
  /** Radius of the rounded lower edge (cm), e.g. 1.6 on the 440 ml mugs; absent = the ordinary tight edge. */
  baseRoundCm?: number;
  /** Comes with a drink-through lid; absent = none. */
  hasLid?: true;
};

/** Standard 11 oz (320–350 ml) sublimation mug. */
export const MUG_SHAPE_DEFAULTS: MugShape = {
  bodyHeightCm: 9.6,
  topDiameterCm: 8.2,
  bottomDiameterCm: 8.2,
  handleStyle: "classic",
};

export const MUG_SHAPE_LIMITS = { minCm: 4, maxCm: 30 } as const;

/** Cork cup height: from a thin plate to this share of the mug (the rest is ceramic). */
export const MUG_CORK_LIMITS = { minCm: 0.5, maxShare: 0.6 } as const;

export type MugShapePresetKey = "std330" | "tall450" | "conical" | "enamel" | "tumbler";
export type MugShapePreset = { key: MugShapePresetKey; shape: MugShape };

/** Quick picks in the admin form; any size can still be typed in. */
export const MUG_SHAPE_PRESETS: readonly MugShapePreset[] = [
  { key: "std330", shape: MUG_SHAPE_DEFAULTS },
  {
    key: "tall450",
    shape: { bodyHeightCm: 12, topDiameterCm: 8.7, bottomDiameterCm: 8.7, handleStyle: "classic" },
  },
  {
    key: "conical",
    shape: { bodyHeightCm: 11.5, topDiameterCm: 9, bottomDiameterCm: 6.5, handleStyle: "classic" },
  },
  {
    key: "enamel",
    shape: { bodyHeightCm: 8, topDiameterCm: 8.5, bottomDiameterCm: 8.5, handleStyle: "classic" },
  },
  {
    key: "tumbler",
    shape: { bodyHeightCm: 17, topDiameterCm: 7.5, bottomDiameterCm: 6.8, handleStyle: "none" },
  },
];

export function isMugHandleStyle(v: unknown): v is MugHandleStyle {
  return typeof v === "string" && (MUG_HANDLE_STYLES as readonly string[]).includes(v);
}

function cm(v: unknown, fallback: number): number {
  const n: number = typeof v === "string" ? Number(v) : (v as number);
  if (typeof n !== "number" || !Number.isFinite(n)) return fallback;
  return Math.min(MUG_SHAPE_LIMITS.maxCm, Math.max(MUG_SHAPE_LIMITS.minCm, Math.round(n * 10) / 10));
}

/** Cork height for a mug of this height, or null for a mug without cork (0, empty, not a number). */
export function parseMugCorkHeight(v: unknown, bodyHeightCm: number): number | null {
  const n: number = typeof v === "string" && v.trim() !== "" ? Number(v) : (v as number);
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  const max: number = bodyHeightCm * MUG_CORK_LIMITS.maxShare;
  return Math.round(Math.min(max, Math.max(MUG_CORK_LIMITS.minCm, n)) * 100) / 100;
}

/** Rounded lower edge: from just above the ordinary one to these shares of the height / of the bottom diameter. */
export const MUG_BASE_ROUND_LIMITS = { minCm: 0.4, maxHeightShare: 0.2, maxDiameterShare: 0.25 } as const;

/** Rounding of the lower edge for a mug of this size, or null for the ordinary edge (0, empty, not a number). */
export function parseMugBaseRound(v: unknown, bodyHeightCm: number, bottomDiameterCm: number): number | null {
  const n: number = typeof v === "string" && v.trim() !== "" ? Number(v) : (v as number);
  if (typeof n !== "number" || !Number.isFinite(n) || n < MUG_BASE_ROUND_LIMITS.minCm) return null;
  const max: number = Math.min(bodyHeightCm * MUG_BASE_ROUND_LIMITS.maxHeightShare, bottomDiameterCm * MUG_BASE_ROUND_LIMITS.maxDiameterShare);
  return max < MUG_BASE_ROUND_LIMITS.minCm ? null : Math.round(Math.min(max, n) * 100) / 100;
}

/** Where the ceramic wall starts above the table (cm): the top of the cork, 0 without one. */
export function mugCeramicBaseCm(shape: Pick<MugShape, "corkBaseHeightCm">): number {
  return shape.corkBaseHeightCm ?? 0;
}

/** Read shape fields from any loose object (item attributes, order snapshot). */
export function parseMugShape(raw: unknown): MugShape {
  const r: Record<string, unknown> =
    raw != null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const d = MUG_SHAPE_DEFAULTS;
  const bodyHeightCm: number = cm(r.bodyHeightCm, d.bodyHeightCm);
  const cork: number | null = parseMugCorkHeight(r.corkBaseHeightCm, bodyHeightCm);
  const bottomDiameterCm: number = cm(r.bottomDiameterCm, d.bottomDiameterCm);
  // A mug in a cork cup has its own lower edge.
  const round: number | null = cork != null ? null : parseMugBaseRound(r.baseRoundCm, bodyHeightCm, bottomDiameterCm);
  return {
    bodyHeightCm,
    topDiameterCm: cm(r.topDiameterCm, d.topDiameterCm),
    bottomDiameterCm,
    handleStyle: isMugHandleStyle(r.handleStyle) ? r.handleStyle : d.handleStyle,
    // Only on mugs that have them: every other mug keeps the shape object it always had.
    ...(cork != null ? { corkBaseHeightCm: cork } : {}),
    ...(round != null ? { baseRoundCm: round } : {}),
    ...(r.hasLid === true ? { hasLid: true as const } : {}),
  };
}
