import { CROP_WARN_PCT } from "@/lib/storefront/printFit";
import { cutPct, startChoice, type CropChoice, type CropMode, type PaperCm, type PhotoPx } from "./geometry";
import { defaultCropMode } from "./paper";

/** What the customer chose for one picture on one paper; another paper starts a new one. */
export interface PhotoDecision {
  paperType: string;
  choice: CropChoice;
  /** Opened large or changed by hand. */
  seen: boolean;
  confirmed: boolean;
}

export function decisionFor(prev: PhotoDecision | null | undefined, paperType: string): PhotoDecision {
  if (prev?.paperType === paperType) return prev;
  return { paperType, choice: startChoice(defaultCropMode(paperType)), seen: false, confirmed: false };
}

/** A new choice has to be confirmed again; the same one stays as it was. */
export function withChoice(d: PhotoDecision, choice: CropChoice): PhotoDecision {
  const same: boolean = choiceKey(d.paperType, d.choice) === choiceKey(d.paperType, choice);
  return { ...d, choice, seen: true, confirmed: d.confirmed && same };
}

/** «For all»: only the way it is printed; a frame already moved stays where it is. */
export function withMode(d: PhotoDecision, mode: CropMode): PhotoDecision {
  return d.choice.mode === mode ? d : { ...d, choice: { ...d.choice, mode }, confirmed: false };
}

/** A big cut the customer has not looked at yet. */
export function needsLook(px: PhotoPx, paper: PaperCm, d: PhotoDecision): boolean {
  return !d.seen && !d.confirmed && cutPct(px, paper, d.choice) >= CROP_WARN_PCT;
}

/** Identity of the ready file: the same key = the same bytes. */
export function choiceKey(paperType: string, c: CropChoice): string {
  if (c.mode === "whole") return `${paperType}|whole`;
  return [paperType, "fill", ...[c.zoom, c.cx, c.cy].map((v) => v.toFixed(5))].join("|");
}
