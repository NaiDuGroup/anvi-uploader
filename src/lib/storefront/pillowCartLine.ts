import type { ShopFileRef } from "./types";

/** Cart rules of a pillow line (product page and cart), without React. */

/** A saved line's own files / design, as far as these rules look at them. */
export interface PillowEditLine {
  image: string | null;
  files: readonly Pick<ShopFileRef, "fileKey">[];
  design?: { studio?: unknown } | null;
}

const firstKey = (files: readonly Pick<ShopFileRef, "fileKey">[]): string | null => files[0]?.fileKey ?? null;

/**
 * Saving would leave a Studio design as bare print files: its front stays, a
 * side was added or taken off on the product page.
 */
export function pillowLosesDesign(line: PillowEditLine | null, files: readonly Pick<ShopFileRef, "fileKey">[], sameFiles: boolean): boolean {
  return line?.design?.studio != null && !sameFiles && firstKey(files) != null && firstKey(files) === firstKey(line.files);
}

/**
 * Cart picture of a line with own files: the customer's front on the cushion
 * (`drawn`), else the plain picture; a Studio front keeps the picture it has.
 * Our sample photo only when there is nothing of the customer's to show.
 */
export function pillowLinePicture(front: Pick<ShopFileRef, "fileKey" | "thumb">, drawn: string | null, line: PillowEditLine | null, sample: string | null): string | null {
  const kept: string | null = line && front.fileKey === firstKey(line.files) ? line.image : null;
  return drawn ?? front.thumb ?? kept ?? sample;
}

/** Editors whose print files (one per side / zone) are one design. */
const ONE_DESIGN_EDITORS: ReadonlySet<string> = new Set(["card", "flyer", "apparel", "pillow"]);

/** What the cart says about a line's files. `hasDesign`: the line can be opened in its editor. */
export function cartFilesText(line: { files: readonly { fileName: string }[]; design?: { editor: string } | null }, hasDesign: boolean): "noFile" | "designAttached" | "fileAttached" | "filesAttached" {
  if (line.files.length === 0) return "noFile";
  // A generated file name means nothing to the customer.
  if (hasDesign && (line.files.length === 1 || ONE_DESIGN_EDITORS.has(line.design?.editor ?? ""))) return "designAttached";
  return line.files.length === 1 ? "fileAttached" : "filesAttached";
}
