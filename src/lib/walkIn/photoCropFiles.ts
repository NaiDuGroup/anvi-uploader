import { decisionFor, type PhotoDecision } from "@/lib/photoCrop/decision";
import { photoNeedsChoice, type PhotoPx } from "@/lib/photoCrop/geometry";
import { paperOfType } from "@/lib/photoCrop/paper";

/** The customer's decision for a file on its (resolved) paper; null when nothing has to be chosen. */
export function walkInCropDecision(f: { px?: PhotoPx | "reading" | null; paperType: string; polaroid?: boolean; crop?: PhotoDecision }): PhotoDecision | null {
  // The lab's sheet is laid out from the photo itself (`PolaroidSheets`).
  if (f.polaroid || !f.px || f.px === "reading" || !photoNeedsChoice(f.px, paperOfType(f.paperType))) return null;
  return decisionFor(f.crop, f.paperType, f.px);
}

/** A picture that matches its paper: nothing to choose, but the file is made to the paper's size when it is sent. */
export function walkInExact(f: { px?: PhotoPx | "reading" | null; paperType: string; polaroid?: boolean }): boolean {
  if (f.polaroid) return false;
  const paper = paperOfType(f.paperType);
  return !!f.px && f.px !== "reading" && !!paper && !photoNeedsChoice(f.px, paper);
}
