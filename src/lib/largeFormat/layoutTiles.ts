import type { GroupTilePackTile } from "@/lib/largeFormat/groupTilePack";
import type { LfCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import type { LfEyeletMarks } from "@/lib/largeFormat/lfEyeletMarks";
import {
  resolveGalleryWrapCm,
  resolveLayoutBorderCm,
} from "@/lib/largeFormat/lfLayoutBorder";
import type { LfLineFacts, WorkshopBoardLine } from "@/lib/workshopBoard/types";

/**
 * Tiles for a workshop roll layout, expanded per copy from LF board lines.
 * Shared between the layout planner modal and the board card roll-cost hint,
 * so both price exactly the same tile set.
 */

export interface PreparedTile extends GroupTilePackTile {
  colorIdx: number;
  /** White margin (cm) added on every side; 0 for materials without a border. */
  borderCm: number;
  /**
   * Gallery-wrap margin (cm) added on every side for canvas; 0 otherwise.
   * Mutually exclusive with {@link borderCm}.
   */
  galleryWrapCm: number;
  /** Canvas: what fills {@link galleryWrapCm}, a mirror of the picture or white. Same footprint. */
  canvasEdge?: LfCanvasEdge;
  /** Banner with eyelets: punch marks for the layout PDF. */
  eyeletMarks?: LfEyeletMarks;
}

/** White field (cm) of an LF line: its material's, none for a banner ordered without hem or pockets. */
export function lineLayoutBorderCm(facts: Pick<LfLineFacts, "materialName" | "noFold">): number {
  return facts.noFold ? 0 : resolveLayoutBorderCm(facts.materialName);
}

export function prepareTiles(
  lines: WorkshopBoardLine[],
  orderColorMap: ReadonlyMap<number, number>,
  includeBorder: boolean,
): PreparedTile[] {
  const tiles: PreparedTile[] = [];

  for (const line of lines) {
    if (line.facts.kind !== "lf") continue;
    // «Резка по контуру»: the stickers go on the roll inside their cut frames
    // (one tile per frame, added by the layout modal), never one by one.
    if (line.facts.data.contourCut) continue;
    const { widthCm, heightCm, quantity, materialName, canvasEdge, eyelets } = line.facts.data;
    const { orderNumber, orderLineId, lineIndex, totalLines } = line;
    const colorIdx = orderColorMap.get(orderNumber) ?? 0;
    // Some materials grow the footprint by an extra margin on every side:
    //  • BANNER MATT → a blank white band (`borderCm`) — can be switched off
    //    by the user via the modal checkbox (`includeBorder`); a banner
    //    without hem or pockets never has it
    //  • canvas / "Panza din bumbac" → a gallery-wrap, mirrored or white (`galleryWrapCm`)
    // Both inflate the roll footprint by 2× the margin per axis (mutually
    // exclusive, but summed defensively).
    const borderCm = includeBorder ? lineLayoutBorderCm(line.facts.data) : 0;
    const galleryWrapCm = resolveGalleryWrapCm(materialName);
    const marginCm = borderCm + galleryWrapCm;

    for (let copy = 1; copy <= quantity; copy++) {
      const label = totalLines > 1
        ? `#${orderNumber}.${lineIndex}/${totalLines} (${copy}/${quantity})`
        : `#${orderNumber} (${copy}/${quantity})`;
      tiles.push({
        id: `${orderLineId}::${copy}`,
        label,
        widthCm: widthCm + 2 * marginCm,
        heightCm: heightCm + 2 * marginCm,
        allowRotate: true,
        colorIdx,
        borderCm,
        galleryWrapCm,
        ...(canvasEdge ? { canvasEdge } : {}),
        ...(eyelets ? { eyeletMarks: { orderNumber, widthCm, heightCm, ...eyelets } } : {}),
      });
    }
  }
  return tiles;
}
