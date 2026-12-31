import { CROP_WARN_PCT } from "@/lib/storefront/printFit";
import { cutPct, startChoice, type CropChoice, type CropMode, type PaperCm, type PhotoPx } from "./geometry";
import { defaultCropMode, paperOfType } from "./paper";

/**
 * A picture up to these proportions (long : short) has no clear long side: turned to a longer sheet and cut in the
 * middle it loses heads and feet. On a 10×15 sheet 1.2 is exactly where the cut reaches `CROP_WARN_PCT`; the next
 * common proportions, 5:4, lose 17 % and stay as they were.
 */
export const SQUARE_PHOTO_MAX_RATIO = 1.2;

/** What the customer chose for one picture on one paper; another paper starts a new one. */
export interface PhotoDecision {
  paperType: string;
  choice: CropChoice;
  /** Opened large or changed by hand. */
  seen: boolean;
  confirmed: boolean;
  /** Printed whole because it is about square, not because the customer said so: worth a look. */
  square?: boolean;
  /** Studio and dealers only: the picked file is sent byte for byte, `choice` waits for a change of mind. */
  asIs?: boolean;
}

/** About square, and filling this sheet would cut a lot of it (never on square paper). */
export function squareOnLongPaper(px: PhotoPx, paper: PaperCm): boolean {
  const ratio: number = Math.max(px.width, px.height) / Math.min(px.width, px.height);
  return ratio <= SQUARE_PHOTO_MAX_RATIO + 1e-9 && cutPct(px, paper, startChoice("fill")) >= CROP_WARN_PCT;
}

export function decisionFor(prev: PhotoDecision | null | undefined, paperType: string, px?: PhotoPx | null): PhotoDecision {
  if (prev?.paperType === paperType) return prev;
  const mode = defaultCropMode(paperType);
  const paper = paperOfType(paperType);
  const square: boolean = mode === "fill" && !!px && !!paper && squareOnLongPaper(px, paper);
  return { paperType, choice: startChoice(square ? "whole" : mode), seen: false, confirmed: false, ...(square ? { square } : {}) };
}

/** A new choice has to be confirmed again; the same one stays as it was. */
export function withChoice(d: PhotoDecision, choice: CropChoice): PhotoDecision {
  const same: boolean = !d.asIs && choiceKey(d.paperType, d.choice) === choiceKey(d.paperType, choice);
  return { ...d, choice, seen: true, confirmed: d.confirmed && same, ...(d.asIs ? { asIs: false } : {}) };
}

/** «For all»: only the way it is printed; a frame already moved stays where it is. */
export function withMode(d: PhotoDecision, mode: CropMode): PhotoDecision {
  if (d.asIs) return { ...d, choice: { ...d.choice, mode }, confirmed: false, square: false, asIs: false };
  if (d.choice.mode === mode) return d.square ? { ...d, square: false } : d;
  return { ...d, choice: { ...d.choice, mode }, confirmed: false, square: false };
}

/** «As it is»: nothing is done to the file; the frame is kept for the way back. */
export function withAsIs(d: PhotoDecision): PhotoDecision {
  return d.asIs ? d : { ...d, asIs: true, confirmed: false };
}

/** A big cut, or a square picture with wide margins, that the customer has not looked at yet. */
export function needsLook(px: PhotoPx, paper: PaperCm, d: PhotoDecision): boolean {
  return !d.asIs && !d.seen && !d.confirmed && (d.square === true || cutPct(px, paper, d.choice) >= CROP_WARN_PCT);
}

/** Identity of the ready file of a picture that matches its paper (`makeExactPhoto`). */
export function exactKey(paperType: string): string {
  return `${paperType}|exact`;
}

/** What becomes of the picked file: the same key = the same file is sent. */
export function decisionKey(d: PhotoDecision): string {
  return d.asIs ? `${d.paperType}|as_is` : choiceKey(d.paperType, d.choice);
}

/** Identity of the ready file: the same key = the same bytes. */
export function choiceKey(paperType: string, c: CropChoice): string {
  if (c.mode === "whole") return `${paperType}|whole`;
  return [paperType, "fill", ...[c.zoom, c.cx, c.cy].map((v) => v.toFixed(5))].join("|");
}
