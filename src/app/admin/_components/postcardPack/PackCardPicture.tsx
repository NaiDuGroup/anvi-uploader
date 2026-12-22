import type { ReactElement } from "react";
import { placedSheetArtwork, type TrimSizeCm } from "@/lib/sheetProduct/sheetArtworkPlacement";

/** How the cards of a pack are laid on the sheet, for its previews (wizard, workshop board). */
export interface PackCardLaying {
  trim: TrimSizeCm;
  bleedCm: number;
  /** «Точный размер, не ужимать». */
  exactSize: boolean;
  /** «Головой вверх, как книга». */
  headUpBacks: boolean;
  /** A calendar / block: its backs are shown as the pages are read. */
  assembled: boolean;
}

/** The artwork stands a quarter turn in its slot, as the sheet raster turns it; `bleed` = where the file lies on its card. */
export function packCardPlacement(
  picture: { width: number; height: number },
  slot: { widthCm: number; heightCm: number; rotated: boolean },
  laying: PackCardLaying,
  sizeMm: { widthMm: number; heightMm: number } | null,
) {
  return placedSheetArtwork(picture.width, picture.height, {
    placement: slot,
    trim: laying.trim,
    bleedCm: laying.bleedCm,
    artworkFit: "fill",
    generatesMissingBleed: true,
    ...(laying.exactSize ? { exactSize: { sizeMm } } : {}),
  });
}

/** The back of a loose card lies upside down on the sheet, unless it was turned head up (`packSheetPrint.ts`). */
export function packCardUpsideDown(laying: PackCardLaying, isBack: boolean, turn: boolean): boolean {
  return isBack && !laying.assembled && !(laying.headUpBacks && !turn);
}

/**
 * One card in its slot (sheet cm) as it will be printed: a file without a bleed
 * lies where the raster lays it, its edge colour carried out around it.
 */
export function PackCardPicture({
  picture,
  slot,
  laying,
  sizeMm,
  isBack,
}: {
  picture: { url: string; width: number; height: number };
  slot: { xCm: number; yCm: number; widthCm: number; heightCm: number; rotated: boolean };
  laying: PackCardLaying;
  /** Real size of the file (px ÷ dpi, a PDF's page); null = not known. */
  sizeMm: { widthMm: number; heightMm: number } | null;
  isBack: boolean;
}): ReactElement {
  const { xCm: x, yCm: y, widthCm: w, heightCm: h } = slot;
  const { bleed, turn } = packCardPlacement(picture, slot, laying, sizeMm);
  // The card as drawn before its quarter turn.
  const [cardW, cardH] = turn ? [h, w] : [w, h];
  // Counter-clockwise, as printed.
  const placed = turn ? `translate(${x} ${y + h}) rotate(-90)` : `translate(${x} ${y})`;
  const flipped = packCardUpsideDown(laying, isBack, turn);
  const { width: srcW, height: srcH, url } = picture;
  let drawn: ReactElement;
  if (!bleed) {
    drawn = <image href={url} width={cardW} height={cardH} preserveAspectRatio="none" />;
  } else {
    const kx = cardW / bleed.widthPx;
    const ky = cardH / bleed.heightPx;
    const [left, top, width, height] = [bleed.content.left * kx, bleed.content.top * ky, bleed.content.width * kx, bleed.content.height * ky];
    // Columns and rows of the card with the source pixels each shows: the outer ones stretch one pixel of the edge.
    const cols = [
      [0, left, 1, 1],
      [left, width, 0, srcW],
      [left + width, cardW - left - width, srcW - 2, 1],
    ] as const;
    const rows = [
      [0, top, 1, 1],
      [top, height, 0, srcH],
      [top + height, cardH - top - height, srcH - 2, 1],
    ] as const;
    drawn = (
      <>
        {rows.flatMap(([dy, dh, sy, sh], r) =>
          cols.map(([dx, dw, sx, sw], c) => (
            <svg key={`${r}${c}`} x={dx} y={dy} width={dw} height={dh} viewBox={`${sx} ${sy} ${sw} ${sh}`} preserveAspectRatio="none">
              <image href={url} width={srcW} height={srcH} preserveAspectRatio="none" />
            </svg>
          )),
        )}
      </>
    );
  }
  return (
    <g transform={flipped ? `rotate(180 ${x + w / 2} ${y + h / 2}) ${placed}` : placed} data-flipped={flipped || undefined}>
      {drawn}
    </g>
  );
}
