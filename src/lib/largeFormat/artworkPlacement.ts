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

/**
 * Gallery wrap: the 8 mirror images of the face around it (4 sides, 4 corners),
 * each the face reflected across the edge(s) it touches, as a mirror-extended
 * raster would be. Applied after the face matrix; clip to the piece.
 */
export function wrapMirrors(face: SlotRectPt): Mat[] {
  const x0 = face.x;
  const x1 = face.x + face.width;
  const y0 = face.y;
  const y1 = face.y + face.height;
  const xs: (Mat | null)[] = [mirrorX(x0), null, mirrorX(x1)];
  const ys: (Mat | null)[] = [mirrorY(y0), null, mirrorY(y1)];
  const out: Mat[] = [];
  for (const mx of xs) {
    for (const my of ys) {
      if (!mx && !my) continue;
      out.push(mul(mx ?? IDENTITY, my ?? IDENTITY));
    }
  }
  return out;
}

/**
 * Grow whatever a matrix draws over `rect` by `marginPt` on every side (scaled
 * about the rect's centre). Pictures that meet edge to edge leave a light
 * hairline where both anti-aliased edges fall on the same pixel; drawn a hair
 * larger, each one overlaps its neighbour instead.
 */
export function grownAbout(rect: SlotRectPt, marginPt: number): Mat {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const sx = (rect.width + 2 * marginPt) / rect.width;
  const sy = (rect.height + 2 * marginPt) / rect.height;
  return [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy];
}
