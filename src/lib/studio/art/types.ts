/** Straight colour change between two points of the path's own units. */
export interface ArtGradient {
  from: readonly [number, number];
  to: readonly [number, number];
  stops: readonly (readonly [number, string])[];
}

/** One path of a drawing, painted fill first, then stroke. */
export interface ArtPath {
  d: string;
  fill?: string | ArtGradient;
  stroke?: string;
  /** Line width, units of the path. */
  sw?: number;
  /** Dash and gap, units of the path. */
  dash?: readonly number[];
  opacity?: number;
  /** Keeps its proportions round its (outermost) place when the drawing is stretched over a wrap of another shape. */
  keep?: boolean;
  /** Moved, scaled and turned (degrees), outermost first; `flat`: height share of a thing seen at an angle. */
  at?: readonly ArtPlace[];
}
export type ArtPlace = readonly [x: number, y: number, scale?: number, rot?: number, flat?: number];

/** A drawing: vector paths in a w × h field, stretched over the layer's box. */
export interface StudioArt {
  w: number;
  h: number;
  paths: () => readonly ArtPath[];
  /** Colour a text over this point stands on (contrast check); null: nothing drawn there that matters. */
  under?: (x: number, y: number) => string | null;
  /** Round the mug: where (share of the wrap) the 3D mug opens when the first side is not the one to see first. */
  open?: number;
}

// ─── Path helpers ─────────────────────────────────────────────────────────

const n = (v: number): string => String(Math.round(v * 100) / 100);

export const rect = (x: number, y: number, w: number, h: number): string => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;
export const ellipse = (x: number, y: number, rx: number, ry: number): string => `M${n(x - rx)} ${n(y)}a${n(rx)} ${n(ry)} 0 1 0 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-2 * rx)} 0z`;
export const circle = (x: number, y: number, r: number): string => ellipse(x, y, r, r);
export const roundRect = (x: number, y: number, w: number, h: number, r: number): string =>
  `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(r)}v${n(h - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(r)}h${n(2 * r - w)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(-r)}v${n(2 * r - h)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(-r)}z`;

export const fill = (d: string, color: string, more: Partial<ArtPath> = {}): ArtPath => ({ d, fill: color, ...more });
export const line = (d: string, stroke: string, sw: number, more: Partial<ArtPath> = {}): ArtPath => ({ d, stroke, sw, ...more });
const HEART = "M0 38C-62 -4 -46 -48 -20 -46C-8 -45 -2 -36 0 -28C2 -36 8 -45 20 -46C46 -48 62 -4 0 38Z";
export const heart = (x: number, y: number, s: number, color: string, rot = 0): ArtPath => fill(HEART, color, { at: [[x, y, s / 100, rot]], keep: true });

/** Round the whole mug: 2100 × 960 units = 21 × 9.6 cm. */
export const wrapArt = (paths: () => readonly ArtPath[], under: (x: number, y: number) => string | null, open?: number): StudioArt => ({ w: 2100, h: 960, paths, under, ...(open != null ? { open } : {}) });
export const flat = (color: string) => (): string => color;

/** The same drawing moved: every path gets one more place around it. */
export const place = (paths: readonly ArtPath[], ...at: ArtPlace[]): ArtPath[] => paths.map((p) => ({ ...p, at: [...at, ...(p.at ?? [])] }));

/** Figures of a ground: moved, and never stretched with it (`keep`). */
export const figures = (paths: readonly ArtPath[], ...at: ArtPlace[]): ArtPath[] => place(paths, ...at).map((p) => ({ ...p, keep: true }));

/** Repeatable «random» numbers 0…1: a drawing is the same every time. */
export function seeded(seed: number): () => number {
  let s: number = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}
