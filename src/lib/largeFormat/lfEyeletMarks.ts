import {
  lfEyeletPositions,
  LF_EDGES,
  LF_EYELET_INSET_CM,
  type LfEdge,
  type LfEyeletPoint,
  type LfEyeletsInput,
  type LfFinishingData,
} from "./lfFinishing";
import { isLfBannerMaterial } from "./lfFinishingWizard";

/**
 * Punch marks for banner eyelets (люверсы) on the workshop roll layout: the
 * white field is folded to the back and the holes are punched from the front,
 * so each dot lies on the artwork itself, where the hole removes it. Pure (no
 * pdf-lib); drawn by {@link ./rollLayoutPdfCore.ts}.
 */

/** Hole centre from the finished edge (= the artwork's edge), cm. */
export const LF_EYELET_MARK_INSET_CM = 2;
/** Black dot, cm: with its ring it must stay inside the punched hole. Change only this to fit another punch. */
export const LF_EYELET_MARK_DOT_CM = 0.5;
/** The dot with its white ring (0.5 mm wide), cm. */
export const LF_EYELET_MARK_OUTER_CM = LF_EYELET_MARK_DOT_CM + 0.1;

/** Eyelets of one banner piece, read from the order line. Sizes as ordered (the finished size). */
export interface LfEyeletMarks {
  orderNumber: number;
  widthCm: number;
  heightCm: number;
  eyelets: LfEyeletsInput;
  /** Ordered (and charged) eyelets per piece. */
  countPerPiece: number;
}

/** What the board carries of an order line's eyelets; null = no eyelets, or not a banner. */
export function lfLineEyelets(data: {
  materialSnapshot?: { name?: string } | null;
  finishing?: LfFinishingData;
}): Pick<LfEyeletMarks, "eyelets" | "countPerPiece"> | null {
  const eyelets = data.finishing?.input?.eyelets;
  const countPerPiece = data.finishing?.eyelets?.countPerPiece;
  if (!eyelets || !countPerPiece || !isLfBannerMaterial(data.materialSnapshot?.name)) return null;
  return { eyelets, countPerPiece };
}

const insetFor = (insetCm: number, widthCm: number, heightCm: number): number =>
  Math.min(insetCm, widthCm / 4, heightCm / 4);

/**
 * Hole centres on a `laid` piece (cm from its top-left corner). The layout is
 * the ordered one ({@link lfEyeletPositions}, as priced and previewed), moved
 * from the preview's inset to the hole's: counting again with another inset
 * could give one eyelet more on an edge. Null when it does not give the
 * ordered count — no marks are better than wrong ones.
 */
export function lfEyeletMarkPoints(
  marks: LfEyeletMarks,
  laid: { widthCm: number; heightCm: number } = marks,
): LfEyeletPoint[] | null {
  const { widthCm: w, heightCm: h } = marks;
  const points = lfEyeletPositions(marks.eyelets, w, h);
  if (points.length !== marks.countPerPiece) return null;
  const from = insetFor(LF_EYELET_INSET_CM, w, h);
  const to = insetFor(LF_EYELET_MARK_INSET_CM, laid.widthCm, laid.heightCm);
  const move = (v: number, size: number, laidSize: number): number =>
    to + ((v - from) / (size - 2 * from)) * (laidSize - 2 * to);
  return points.map((p) => ({ xCm: move(p.xCm, w, laid.widthCm), yCm: move(p.yCm, h, laid.heightCm) }));
}

/** Piece aspect (log) from which it clearly lies or stands. */
const CLEAR_PIECE_LOG = 0.1;

/** Eyelets on some edges only, not the same after half a turn (top only, top + left…). */
function isOneSided(eyelets: LfEyeletsInput): boolean {
  if (eyelets.mode !== "spacing") return false;
  const has = (e: LfEdge): boolean => (eyelets.edges ?? LF_EDGES).includes(e);
  return has("top") !== has("bottom") || has("left") !== has("right");
}

/**
 * Does the ordered piece lie in its slot with a quarter turn counter-clockwise
 * (its top on the slot's left side), as the artwork is drawn? Null = the file
 * lies the other way than the ordered size, so its «top» is not known and the
 * eyelets are on some edges only: nobody can tell which side gets them.
 */
export function eyeletMarksTurn(marks: LfEyeletMarks, artworkTurned: boolean, rotated: boolean): boolean | null {
  if (artworkTurned === rotated) return artworkTurned;
  // Nearly square: the dots go with the picture. Otherwise the long side decides.
  if (Math.abs(Math.log(marks.widthCm / marks.heightCm)) <= CLEAR_PIECE_LOG) return artworkTurned;
  return isOneSided(marks.eyelets) ? null : rotated;
}

const cm1 = (n: number): string => String(Math.round(n * 10) / 10);

/** Distinct steps between neighbours along the two edges of one direction, cm. */
function steps(points: readonly LfEyeletPoint[], along: "xCm" | "yCm", across: "xCm" | "yCm", size: number): string[] {
  const inset = Math.min(...points.map((p) => Math.min(p[across], size - p[across])));
  const out = new Set<string>();
  for (const edge of [inset, size - inset]) {
    const on = points.filter((p) => Math.abs(p[across] - edge) < 1e-6).map((p) => p[along]).sort((a, b) => a - b);
    for (let i = 1; i < on.length; i++) out.add(cm1(on[i]! - on[i - 1]!));
  }
  return [...out];
}

/** Steps of the marks across and down the piece, cm: «49», «98/196» when two edges differ, "" when there is none. */
export function eyeletSteps(
  points: readonly LfEyeletPoint[],
  laid: { widthCm: number; heightCm: number },
): { horizontal: string; vertical: string } {
  return {
    horizontal: steps(points, "xCm", "yCm", laid.heightCm).join("/"),
    vertical: steps(points, "yCm", "xCm", laid.widthCm).join("/"),
  };
}

/**
 * Caption for the white field. Latin only: the layout PDF uses the built-in
 * Helvetica, which has no Cyrillic (as the cut frames' labels).
 */
export function eyeletCaption(
  marks: LfEyeletMarks,
  points: readonly LfEyeletPoint[] | null,
  laid: { widthCm: number; heightCm: number } = marks,
): string {
  const head = `#${marks.orderNumber}   eyelets: ${marks.countPerPiece}`;
  if (!points) return `${head}   NO MARKS - check the order`;
  const { horizontal, vertical } = eyeletSteps(points, laid);
  if (!horizontal && !vertical) return head;
  if (horizontal === vertical) return `${head}   step: ${horizontal} cm`;
  const parts = [horizontal ? `${horizontal} cm horiz.` : "", vertical ? `${vertical} cm vert.` : ""].filter(Boolean);
  return `${head}   step: ${parts.join(", ")}`;
}
