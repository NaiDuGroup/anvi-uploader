/**
 * Which soft (half-transparent) dots of a picture belong to solid artwork and
 * which are noise lying between or around it. Pure pixel math, linear time.
 *
 * A smoothed edge, a taper, a glow or a shadow only fades on its way from solid
 * artwork: walking away from the solid dots the opacity never comes up again.
 * Leftovers of a generated or badly cut-out picture do not: between the letter and
 * the streak there is a valley. Those hills are the suspects; hair, twigs, thin
 * strokes and brush texture are hills as well, so a suspect is removed only when it
 * also has no plateau (a designed 50 % shape has one), is small, stays close to the
 * solid artwork, and its colour is not the colour of any real artwork around it.
 */

export type Rgba = Uint8Array | Uint8ClampedArray;

/** Below this a dot is practically invisible on any background. */
export const VISIBLE_ALPHA = 16;
/** From here on a dot looks solid (cut-out tools leave 250–254 inside the artwork). */
export const SOLID_ALPHA = 240;
/** Softer dots are cut off by the normal cleanup, so only the rest needs a decision. */
const PRINTED_ALPHA = 64;
const REF_DPI = 300;

/** How far opacity must come up again on the way from the artwork to count as a hill. */
const HILL_RISE = 16;
/** Steps a normal smoothed edge takes from solid to empty (px at 300 dpi). */
const EDGE_STEPS = 3;
/** A ghost never looks solid anywhere. */
const GHOST_PEAK = 215;
/** …and has no plateau: share of its dots close to its peak. */
const GHOST_MAX_PLATEAU = 0.5;
/** px at 300 dpi (13 mm²): a larger region is somebody's decision, not a leftover. */
const GHOST_MAX_AREA = 1800;
const GHOST_MIN_AREA = 13;
/** A ghost hugs the artwork: a brush stroke or a spark reaches further out (px at 300 dpi, 1 mm). */
const GHOST_REACH = 12;
/** …with at least this share of its dots (measured: ghosts 0.67–1, real detail up to 0.05). */
const GHOST_CLOSE_SHARE = 0.5;
/** Sum of the R, G and B differences under which two colours are «the same». */
const SAME_COLOUR = 70;
/** Dots of real artwork in the ghost's colour nearby, as a share of the ghost. */
const SAME_COLOUR_SHARE = 0.12;
/** Dots this opaque show the colour of real artwork. */
const COLOUR_ALPHA = 140;
/** Artwork this close decides about the colour; with none there the bit lies apart (px at 300 dpi, 3 mm). */
const SURROUNDINGS = 36;
/** More soft bits without any link to solid artwork are a pattern (snow, faint text), not leftovers. */
const LOOSE_MAX = 3;
/** Ghosts, and other soft areas, above these shares of the printed area: the picture is soft on purpose. */
const GHOST_MAX_SHARE = 0.15;
const SOFT_PICTURE_SHARE = 0.08;

export function scaleFor(dpi: number | null | undefined): number {
  const d = dpi && Number.isFinite(dpi) && dpi > 0 ? dpi : REF_DPI;
  return Math.min(4, Math.max(0.1, d / REF_DPI));
}

export interface SoftRegions {
  /** Dots of removable ghosts, 1 each; null when there are none. */
  ghosts: Uint8Array | null;
  /**
   * Steps from the nearest solid dot through visible and invisible haze:
   * 0 solid, empty or not connected to anything solid; 255 = 255 or more.
   */
  steps: Uint8Array;
  /** Up to this many steps a soft dot is an ordinary smoothed edge. */
  edgeSteps: number;
}

/** Runs of a 0/1 mask joined into 8-connected groups; linear, small memory. */
export interface MaskGroups {
  runs: number;
  start: Int32Array;
  end: Int32Array;
  root: (run: number) => number;
}

export function groupMask(mask: Uint8Array, width: number, height: number): MaskGroups {
  let runs = 0;
  for (let y = 0, i = 0; y < height; y++) {
    let prev = 0;
    for (let x = 0; x < width; x++, i++) {
      if (mask[i] && !prev) runs++;
      prev = mask[i];
    }
  }
  const start = new Int32Array(runs);
  const end = new Int32Array(runs);
  const parent = new Int32Array(runs);
  const root = (i: number): number => {
    let k = i;
    while (parent[k] !== k) {
      parent[k] = parent[parent[k]];
      k = parent[k];
    }
    return k;
  };
  let count = 0;
  let prevFrom = 0;
  let prevTo = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const from = count;
    let p = prevFrom;
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue;
      const s = x;
      while (x < width && mask[row + x]) x++;
      const id = count++;
      start[id] = row + s;
      end[id] = row + x - 1;
      parent[id] = id;
      // Runs of the row above touching this one, corners included.
      const up = row - width;
      while (p < prevTo && end[p] - up < s - 1) p++;
      for (let q = p; q < prevTo && start[q] - up <= x; q++) {
        const a = root(q);
        const b = root(id);
        if (a !== b) parent[b] = a;
      }
    }
    prevFrom = from;
    prevTo = count;
  }
  return { runs, start, end, root };
}

/** Puts the up to eight neighbours of a dot into `at` and returns how many there are. */
function neighbours(p: number, width: number, n: number, at: Int32Array): number {
  const x = p % width;
  let c = 0;
  const left = x > 0;
  const right = x < width - 1;
  if (p >= width) {
    if (left) at[c++] = p - width - 1;
    at[c++] = p - width;
    if (right) at[c++] = p - width + 1;
  }
  if (left) at[c++] = p - 1;
  if (right) at[c++] = p + 1;
  if (p < n - width) {
    if (left) at[c++] = p + width - 1;
    at[c++] = p + width;
    if (right) at[c++] = p + width + 1;
  }
  return c;
}

const HILL = 1;
const LISTED = 2;

interface Suspect {
  dots: number[];
  r: number;
  g: number;
  b: number;
  /** Not joined to solid artwork even by invisible haze. */
  loose: boolean;
}

export function findSoftRegions(px: Rgba, width: number, height: number, dpi?: number | null): SoftRegions {
  const n = width * height;
  const scale = scaleFor(dpi);
  const area = scale * scale;
  const edgeSteps = Math.max(3, Math.round(EDGE_STEPS * scale));
  const alpha = new Uint8Array(n);
  let softDots = 0;
  let printed = 0;
  for (let i = 0, k = 3; i < n; i++, k += 4) {
    const a = px[k];
    alpha[i] = a;
    if (a > 0 && a < SOLID_ALPHA) softDots++;
    if (a >= PRINTED_ALPHA) printed++;
  }
  const steps = new Uint8Array(n);
  const at = new Int32Array(8);

  // Walk outwards from the solid dots, one step at a time. `support` is the lowest
  // opacity on the best way back to them.
  const support = new Uint8Array(n);
  const queue = new Int32Array(softDots);
  let queued = 0;
  for (let p = 0; p < n; p++) {
    const a = alpha[p];
    if (a === 0 || a >= SOLID_ALPHA) continue;
    const c = neighbours(p, width, n, at);
    for (let j = 0; j < c; j++) {
      if (alpha[at[j]] >= SOLID_ALPHA) {
        steps[p] = 1;
        support[p] = a;
        queue[queued++] = p;
        break;
      }
    }
  }
  for (let from = 0, layer = 2; from < queued; layer++) {
    const to = queued;
    const step = Math.min(255, layer);
    for (let k = from; k < to; k++) {
      const c = neighbours(queue[k], width, n, at);
      for (let j = 0; j < c; j++) {
        const q = at[j];
        if (steps[q] === 0 && alpha[q] > 0 && alpha[q] < SOLID_ALPHA) {
          steps[q] = step;
          queue[queued++] = q;
        }
      }
    }
    // Dots of the new layer have no support yet (0), so only earlier layers count.
    for (let k = to; k < queued; k++) {
      const p = queue[k];
      let best = 0;
      const c = neighbours(p, width, n, at);
      for (let j = 0; j < c; j++) {
        const q = at[j];
        if (steps[q] < step && support[q] > best) best = support[q];
        else if (step === 255 && support[q] > best) best = support[q];
      }
      support[p] = Math.min(alpha[p], best);
    }
    from = to;
  }

  // Hills: printed soft dots the solid artwork does not explain.
  const state = new Uint8Array(n);
  let hills = 0;
  let softPrinted = 0;
  for (let p = 0; p < n; p++) {
    const a = alpha[p];
    if (a < PRINTED_ALPHA || a >= SOLID_ALPHA) continue;
    if (steps[p] === 0 || steps[p] > edgeSteps) softPrinted++;
    if (steps[p] === 0 || (steps[p] > 1 && a - support[p] > HILL_RISE)) {
      state[p] = HILL;
      hills++;
    }
  }
  const result: SoftRegions = { ghosts: null, steps, edgeSteps };
  if (hills === 0 || hills > printed * 0.5) return result;

  /** Is there a solid dot straight left, right, up or down? */
  const solidWithin = (p: number, dist: number): boolean => {
    const x = p % width;
    for (let d = 1; d <= dist; d++) {
      if (d <= x && alpha[p - d] >= SOLID_ALPHA) return true;
      if (x + d < width && alpha[p + d] >= SOLID_ALPHA) return true;
      if (p - d * width >= 0 && alpha[p - d * width] >= SOLID_ALPHA) return true;
      if (p + d * width < n && alpha[p + d * width] >= SOLID_ALPHA) return true;
    }
    return false;
  };

  const suspects: Suspect[] = [];
  const minArea = Math.max(3, GHOST_MIN_AREA * area);
  const maxArea = GHOST_MAX_AREA * area;
  const reach = Math.max(4, Math.round(GHOST_REACH * scale));
  const surroundings = Math.round(SURROUNDINGS * scale);
  let ghostDots = 0;
  for (let s = 0; s < n; s++) {
    if (state[s] !== HILL) continue;
    const dots = [s];
    state[s] = LISTED;
    let peak = 0;
    let weight = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    let x0 = width;
    let x1 = 0;
    for (let k = 0; k < dots.length; k++) {
      const p = dots[k];
      const a = alpha[p];
      if (a > peak) peak = a;
      weight += a;
      r += px[p * 4] * a;
      g += px[p * 4 + 1] * a;
      b += px[p * 4 + 2] * a;
      const x = p % width;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      const c = neighbours(p, width, n, at);
      for (let j = 0; j < c; j++) {
        if (state[at[j]] === HILL) {
          state[at[j]] = LISTED;
          dots.push(at[j]);
        }
      }
    }
    if (dots.length < minArea || dots.length > maxArea || peak >= GHOST_PEAK) continue;
    let plateau = 0;
    let y0 = height;
    let y1 = 0;
    let inner = false;
    for (const p of dots) {
      if (alpha[p] >= peak * 0.9) plateau++;
      const y = (p / width) | 0;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (!inner && neighbours(p, width, n, at) === 8 && at.every((q) => state[q] === LISTED)) inner = true;
    }
    // One or two dots wide: a hairline, a tip.
    if (!inner || plateau > dots.length * GHOST_MAX_PLATEAU) continue;
    r /= weight;
    g /= weight;
    b /= weight;

    /** Printed dots around the suspect that are no hills themselves, and those of its colour. */
    const around = (dist: number): { art: number; same: number } => {
      let art = 0;
      let same = 0;
      const right = Math.min(width - 1, x1 + dist);
      const bottom = Math.min(height - 1, y1 + dist);
      for (let y = Math.max(0, y0 - dist); y <= bottom; y++) {
        for (let x = Math.max(0, x0 - dist), p = y * width + x; x <= right; x++, p++) {
          if (alpha[p] < COLOUR_ALPHA || state[p] !== 0) continue;
          art++;
          const i = p * 4;
          if (Math.abs(px[i] - r) + Math.abs(px[i + 1] - g) + Math.abs(px[i + 2] - b) < SAME_COLOUR) same++;
        }
      }
      return { art, same };
    };
    const { art, same } = around(surroundings);
    if (art === 0) {
      // Alone. Joined to something by haze it is rather the end of a spark or a brush stroke.
      if (steps[s] !== 0) continue;
    } else {
      if (same > dots.length * SAME_COLOUR_SHARE) continue;
      let close = 0;
      for (const p of dots) if (solidWithin(p, reach)) close++;
      if (close < dots.length * GHOST_CLOSE_SHARE) continue;
    }
    suspects.push({ dots, r, g, b, loose: steps[s] === 0 });
    ghostDots += dots.length;
  }
  const looseCount = suspects.filter((q) => q.loose).length;
  const real = looseCount > LOOSE_MAX ? suspects.filter((q) => !q.loose) : suspects;
  if (real.length === 0 || ghostDots > printed * GHOST_MAX_SHARE || softPrinted - ghostDots > printed * SOFT_PICTURE_SHARE) return result;

  const ghosts = new Uint8Array(n);
  const slope = Math.max(1, Math.round(2 * scale));
  for (const q of real) {
    for (const p of q.dots) ghosts[p] = 1;
    // The slopes of the hill go with it, and what is left of its colour at its foot.
    let ring = q.dots;
    for (let step = 0; step < reach && ring.length > 0; step++) {
      const next: number[] = [];
      for (const p of ring) {
        const c = neighbours(p, width, n, at);
        for (let j = 0; j < c; j++) {
          const o = at[j];
          const a = alpha[o];
          if (ghosts[o] || a < PRINTED_ALPHA || a >= GHOST_PEAK || state[o] !== 0) continue;
          const i = o * 4;
          const sameColour = Math.abs(px[i] - q.r) + Math.abs(px[i + 1] - q.g) + Math.abs(px[i + 2] - q.b) < SAME_COLOUR;
          if (!sameColour && (step >= slope || steps[o] === 1 || a > alpha[p])) continue;
          ghosts[o] = 1;
          next.push(o);
        }
      }
      ring = next;
    }
  }
  result.ghosts = ghosts;
  return result;
}
