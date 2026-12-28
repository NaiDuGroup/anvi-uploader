/**
 * Where a transparent picture would print something its author does not see:
 * the places the normal cleanup removes, and soft areas only a person can judge.
 * An ordinary smoothed edge is never reported, or people would stop reading the warning.
 */
import { CLEAN_FILE_REPORT, inspectSoftness, printedMask } from "./cleanAlpha";
import { groupMask, scaleFor, VISIBLE_ALPHA, type MaskGroups, type Rgba } from "./softRegions";

export interface PrintProblemBox {
  /** Pixels of the original. */
  x: number;
  y: number;
  width: number;
  height: number;
  kind: "removed" | "doubtful";
  /** Lies apart from the artwork. */
  stray: boolean;
}

export interface PrintProblems {
  /** «fixable»: the cleanup removes everything that was found; «doubtful»: some of it needs a look. */
  level: "none" | "fixable" | "doubtful";
  /** Largest first, nearby ones merged. */
  boxes: PrintProblemBox[];
  /** Per pixel: 0 none, 1 would print but the cleanup removes it, 2 doubtful. All 0 at level «none». */
  mask: Uint8Array;
  /** The noise enlarges the bounding box of the artwork. */
  artworkGrows: boolean;
}

/**
 * An enlarged picture has blurred edges this wide (px at 300 dpi, 0.7 mm). They print
 * a little bolder or thinner, which nobody complains about, so they do not count.
 */
const BLURRED_EDGE = 8;
/** One patch of haze this large is worth a warning (px at 300 dpi, about 1 mm²). */
const HAZE_MIN_AREA = 150;
/** Ghosts between letters are worth it earlier: they sit where everybody looks. */
const GHOST_MIN_AREA = 40;
/** …and so is a bit lying outside the artwork. */
const OUTSIDE_MIN_AREA = 10;
/** That far outside (px at 300 dpi, 1 mm). */
const OUTSIDE_DISTANCE = 12;
/** Opacities whose look changes when the dot becomes solid; more opaque ones look solid already. */
const SOFT_FROM = 24;
const SOFT_TO = 200;
/** Printed part of one soft area that is worth a look (px at 300 dpi, about 5 mm²). */
const DOUBT_MIN_AREA = 700;
const MAX_BOXES = 12;
/** Bits apart from the artwork are easy to miss, so some are listed even when larger finds fill the list. */
const MIN_STRAY_BOXES = 4;
/** Finds closer than about this share one box (px at 300 dpi, 2 mm); up to four times as far when there are many. */
const MERGE_CELL = 24;

type Bounds = { x0: number; y0: number; x1: number; y1: number };

const emptyBounds = (): Bounds => ({ x0: Infinity, y0: Infinity, x1: -1, y1: -1 });
function stretch(b: Bounds, x0: number, x1: number, y: number): void {
  if (x0 < b.x0) b.x0 = x0;
  if (x1 > b.x1) b.x1 = x1;
  if (y < b.y0) b.y0 = y;
  if (y > b.y1) b.y1 = y;
}
const outside = (b: Bounds, art: Bounds): number => Math.max(art.x0 - b.x0, art.y0 - b.y0, b.x1 - art.x1, b.y1 - art.y1);

/** How many dots of each group count; indexed by root run. */
function groupAreas(g: MaskGroups, counts: (p: number) => boolean): Int32Array {
  const areas = new Int32Array(g.runs);
  for (let i = 0; i < g.runs; i++) {
    const r = g.root(i);
    for (let p = g.start[i]; p <= g.end[i]; p++) if (counts(p)) areas[r]++;
  }
  return areas;
}

/** Tight boxes around the marked runs, those in touching cells of a coarse grid joined. */
function mergedBounds(g: MaskGroups, wanted: (root: number) => boolean, width: number, height: number, cell: number): Bounds[] {
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const cells = new Uint8Array(cols * rows);
  for (let i = 0; i < g.runs; i++) {
    if (!wanted(g.root(i))) continue;
    const row = Math.floor(Math.floor(g.start[i] / width) / cell) * cols;
    cells.fill(1, row + Math.floor((g.start[i] % width) / cell), row + Math.floor((g.end[i] % width) / cell) + 1);
  }
  const joined = groupMask(cells, cols, rows);
  const label = new Int32Array(cells.length);
  for (let i = 0; i < joined.runs; i++) label.fill(joined.root(i), joined.start[i], joined.end[i] + 1);
  const bounds = new Map<number, Bounds>();
  for (let i = 0; i < g.runs; i++) {
    if (!wanted(g.root(i))) continue;
    const y = Math.floor(g.start[i] / width);
    const key = label[Math.floor(y / cell) * cols + Math.floor((g.start[i] % width) / cell)];
    let b = bounds.get(key);
    if (!b) bounds.set(key, (b = emptyBounds()));
    stretch(b, g.start[i] % width, g.end[i] % width, y);
  }
  return [...bounds.values()];
}

export function findPrintProblems(px: Rgba, width: number, height: number, dpi?: number | null): PrintProblems {
  const n = width * height;
  const mask = new Uint8Array(n);
  const none: PrintProblems = { level: "none", boxes: [], mask, artworkGrows: false };
  const { report, regions } = inspectSoftness(px, width, height, dpi);
  if (report === CLEAN_FILE_REPORT) return none;
  const scale = scaleFor(dpi);
  const area = scale * scale;

  const printed = regions && printedMask(px, width, height, "normal", dpi, regions.ghosts);
  if (!regions || !printed) {
    // Nothing solid at all: the cleanup leaves such a picture alone.
    const all = emptyBounds();
    for (let y = 0, p = 0; y < height; y++) {
      for (let x = 0; x < width; x++, p++) {
        if (px[p * 4 + 3] < VISIBLE_ALPHA) continue;
        mask[p] = 2;
        stretch(all, x, x, y);
      }
    }
    if (all.x1 < 0) return none;
    const box = { x: all.x0, y: all.y0, width: all.x1 - all.x0 + 1, height: all.y1 - all.y0 + 1 };
    return { level: "doubtful", boxes: [{ ...box, kind: "doubtful", stray: false }], mask, artworkGrows: false };
  }

  // What the cleanup changes beyond the smoothed edges: removed dots, and soft ones that turn solid.
  const { ghosts, steps, edgeSteps } = regions;
  const removed = new Uint8Array(n);
  const soft = new Uint8Array(n);
  const art = emptyBounds();
  const everything = emptyBounds();
  let ghostArea = 0;
  for (let y = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, p++) {
      const a = px[p * 4 + 3];
      if (a === 0) continue;
      stretch(everything, x, x, y);
      if (printed[p]) stretch(art, x, x, y);
      const ghost = ghosts !== null && ghosts[p] === 1;
      if (ghost) ghostArea++;
      const edge = steps[p] !== 0 && steps[p] <= edgeSteps;
      if (!printed[p] && (ghost || !edge)) removed[p] = 1;
      if (!ghost && !edge && a >= SOFT_FROM && a <= SOFT_TO) soft[p] = 1;
    }
  }

  const blur = Math.min(254, Math.max(edgeSteps, Math.round(BLURRED_EDGE * scale)));
  const beyondBlur = (p: number): boolean => steps[p] === 0 || steps[p] > blur;
  const softGroups = groupMask(soft, width, height);
  const softAreas = groupAreas(softGroups, (p) => printed[p] === 1 && beyondBlur(p));
  const isDoubtful = (root: number): boolean => softAreas[root] >= DOUBT_MIN_AREA * area;
  let doubtful = false;
  for (let i = 0; i < softGroups.runs; i++) {
    if (!isDoubtful(softGroups.root(i))) continue;
    doubtful = true;
    for (let p = softGroups.start[i]; p <= softGroups.end[i]; p++) {
      mask[p] = 2;
      removed[p] = 0;
    }
  }

  const hazeGroups = groupMask(removed, width, height);
  const hazeAreas = groupAreas(hazeGroups, (p) => (ghosts !== null && ghosts[p] === 1) || beyondBlur(p));
  const hazeBounds = new Map<number, Bounds>();
  let fixable = ghostArea >= GHOST_MIN_AREA * area;
  for (let i = 0; i < hazeGroups.runs; i++) {
    const root = hazeGroups.root(i);
    if (hazeAreas[root] < OUTSIDE_MIN_AREA * area) continue;
    if (hazeAreas[root] >= HAZE_MIN_AREA * area) fixable = true;
    let b = hazeBounds.get(root);
    if (!b) hazeBounds.set(root, (b = emptyBounds()));
    stretch(b, hazeGroups.start[i] % width, hazeGroups.end[i] % width, Math.floor(hazeGroups.start[i] / width));
  }
  for (const b of hazeBounds.values()) if (outside(b, art) > OUTSIDE_DISTANCE * scale) fixable = true;
  if (!fixable && !doubtful) return none;
  for (let i = 0; i < hazeGroups.runs; i++) mask.fill(1, hazeGroups.start[i], hazeGroups.end[i] + 1);

  let found: { b: Bounds; kind: PrintProblemBox["kind"] }[] = [];
  for (let tries = 0, cell = Math.max(4, Math.round(MERGE_CELL * scale)); ; cell *= 2, tries++) {
    found = [
      ...mergedBounds(softGroups, isDoubtful, width, height, cell).map((b) => ({ b, kind: "doubtful" as const })),
      ...(fixable ? mergedBounds(hazeGroups, (r) => hazeBounds.has(r), width, height, cell) : []).map((b) => ({ b, kind: "removed" as const })),
    ];
    if (found.length <= MAX_BOXES || tries === 2) break;
  }

  const gap = Math.round(MERGE_CELL * scale);
  let boxes = found.map(({ b, kind }): PrintProblemBox => {
    let stray = true;
    for (let y = Math.max(0, b.y0 - gap); stray && y <= Math.min(height - 1, b.y1 + gap); y++) {
      for (let x = Math.max(0, b.x0 - gap), p = y * width + x; x <= Math.min(width - 1, b.x1 + gap); x++, p++) {
        if (printed[p] && mask[p] !== 2) {
          stray = false;
          break;
        }
      }
    }
    return { x: b.x0, y: b.y0, width: b.x1 - b.x0 + 1, height: b.y1 - b.y0 + 1, kind, stray };
  });
  const larger = (a: PrintProblemBox, b: PrintProblemBox): number => b.width * b.height - a.width * a.height;
  boxes.sort(larger);
  if (boxes.length > MAX_BOXES) {
    const strays = boxes.filter((b) => b.stray).slice(0, MIN_STRAY_BOXES);
    const rest = boxes.filter((b) => !strays.includes(b)).slice(0, MAX_BOXES - strays.length);
    boxes = [...strays, ...rest].sort(larger);
  }
  return {
    level: doubtful ? "doubtful" : "fixable",
    boxes,
    mask,
    artworkGrows: outside(everything, art) > OUTSIDE_DISTANCE * scale,
  };
}
