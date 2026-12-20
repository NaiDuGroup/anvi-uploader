/**
 * Where a file's picture lands on a layout page, as one PDF transformation
 * matrix: the way the file is stored (EXIF orientation of a JPEG / TIFF, the
 * /Rotate of a PDF page) → the picture as everybody sees it → a quarter turn
 * into its slot when it lies the other way → the slot on the page.
 *
 * Pure (no pdf-lib), so the planner and the tests can reason about it. Matrices
 * are PDF-style `[a, b, c, d, e, f]`: X = a·x + c·y + e, Y = b·x + d·y + f.
 */

export type Mat = readonly [number, number, number, number, number, number];

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

/** A ∘ B: apply B first, then A. */
export function mul(A: Mat, B: Mat): Mat {
  const [a1, b1, c1, d1, e1, f1] = A;
  const [a2, b2, c2, d2, e2, f2] = B;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

export function apply(m: Mat, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/**
 * EXIF orientation (1–8) as a map of the normalised picture, y down, unit
 * square: stored → visible. 2/4/5/7 are mirrored.
 */
export function orientationMatrix(orientation: number | undefined): Mat {
  switch (orientation) {
    case 2:
      return [-1, 0, 0, 1, 1, 0];
    case 3:
      return [-1, 0, 0, -1, 1, 1];
    case 4:
      return [1, 0, 0, -1, 0, 1];
    case 5:
      return [0, 1, 1, 0, 0, 0];
    case 6:
      return [0, 1, -1, 0, 1, 0];
    case 7:
      return [0, -1, -1, 0, 1, 1];
    case 8:
      return [0, -1, 1, 0, 0, 1];
    default:
      return IDENTITY;
  }
}

/** Orientations 5–8 swap width and height. */
export function orientationSwapsAxes(orientation: number | undefined): boolean {
  return orientation != null && orientation >= 5 && orientation <= 8;
}

/** A PDF page's /Rotate (clockwise when shown) as the EXIF orientation that shows it the same way. */
export function pdfRotationToOrientation(angle: number): number {
  const a = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  if (a === 90) return 6;
  if (a === 180) return 3;
  if (a === 270) return 8;
  return 1;
}

/** Size of the picture as it is seen. */
export function visibleSize(
  storedWidth: number,
  storedHeight: number,
  orientation: number | undefined,
): { width: number; height: number } {
  return orientationSwapsAxes(orientation)
    ? { width: storedHeight, height: storedWidth }
    : { width: storedWidth, height: storedHeight };
}

/** An image XObject (unit square, y up) → the stored picture normalised, y down. */
export const IMAGE_TO_STORED: Mat = [1, 0, 0, -1, 0, 1];

/** A page form XObject of `width × height` points (y up) → the stored page normalised, y down. */
export function pageToStored(width: number, height: number): Mat {
  return mul(IMAGE_TO_STORED, [1 / width, 0, 0, 1 / height, 0, 0]);
}

export interface SlotRectPt {
  /** Bottom-left corner on the PDF page (y up), points. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The visible picture (normalised, y down) → the slot on the page. `turn`
 * gives it a quarter turn counter-clockwise: its top goes to the slot's left
 * side, as the layouts always did.
 */
export function slotMatrix(rect: SlotRectPt, turn: boolean): Mat {
  const { x, y, width: w, height: h } = rect;
  return turn ? [0, h, w, 0, x, y] : [w, 0, 0, -h, x, y + h];
}

/** Mirror across the vertical line X = x0. */
export function mirrorX(x0: number): Mat {
  return [-1, 0, 0, 1, 2 * x0, 0];
}

/** Mirror across the horizontal line Y = y0. */
export function mirrorY(y0: number): Mat {
  return [1, 0, 0, -1, 0, 2 * y0];
}

export interface WrapBand {
  /** Clip rectangle of the band on the page. */
  clip: SlotRectPt;
  /** Mirror (page space) applied after the face matrix. */
  mirror: Mat;
}

/**
 * Gallery wrap: the 8 bands around the face (4 sides + 4 corners), each filled
 * with the face mirrored across the edge(s) it touches, as a mirror-extended
 * raster would be. `overlapPt` lets each band reach that far into the face so
 * no hairline shows where band and face meet (the mirror is seamless there).
 */
export function wrapBands(face: SlotRectPt, wrapPt: number, overlapPt = 0.5): WrapBand[] {
  const x0 = face.x;
  const x1 = face.x + face.width;
  const y0 = face.y;
  const y1 = face.y + face.height;
  const o = overlapPt;
  const cols = [
    { x: x0 - wrapPt, w: wrapPt + o, mirror: mirrorX(x0) },
    { x: x0, w: face.width, mirror: IDENTITY },
    { x: x1 - o, w: wrapPt + o, mirror: mirrorX(x1) },
  ];
  const rows = [
    { y: y0 - wrapPt, h: wrapPt + o, mirror: mirrorY(y0) },
    { y: y0, h: face.height, mirror: IDENTITY },
    { y: y1 - o, h: wrapPt + o, mirror: mirrorY(y1) },
  ];
  const bands: WrapBand[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (r === 1 && c === 1) continue;
      const col = cols[c]!;
      const row = rows[r]!;
      bands.push({
        clip: { x: col.x, y: row.y, width: col.w, height: row.h },
        mirror: mul(col.mirror, row.mirror),
      });
    }
  }
  return bands;
}
