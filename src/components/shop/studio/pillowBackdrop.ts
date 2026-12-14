import { isPillowFabric, type PillowFabric } from "@/lib/pillow/pillowFabric";
import { renderPreviewCanvas } from "@/lib/studio/exportClient";
import { PILLOW_BACK_ID } from "@/lib/studio/pillow";
import { drawPillowMockup, pillowBackdropBox, pillowBlank, type PillowSide } from "@/lib/studio/pillowMockup";
import type { StudioEditorApi } from "./StudioApp";
import type { StudioCanvasBackdrop } from "./StudioCanvas";

const PICTURE_PX = 900;

/** The last picture drawn: the editor asks on every render, the design changes far less often. */
let last: { key: string; canvas: HTMLCanvasElement } | null = null;
let scratch: HTMLCanvasElement | null = null;

/**
 * The bare cushion round the print on the editor's canvas, to scale; while
 * nothing is selected the design is shown dyed into the cloth (what is white
 * takes the colour of linen). A place for a photo that is still empty must
 * stay visible, so it keeps the flat view.
 */
export function pillowCanvasBackdrop(api: StudioEditorApi): StudioCanvasBackdrop | null {
  const fabric: PillowFabric = isPillowFabric(api.item?.fabric) ? api.item.fabric : "satin";
  const side: PillowSide = api.spec.id === PILLOW_BACK_ID ? "back" : "front";
  const image: HTMLImageElement | null = pillowBlank(fabric, side);
  const box = pillowBackdropBox(fabric, api.spec);
  if (!image) return { ...box, image: null };
  const surface = api.doc.surfaces.find((s) => s.id === api.spec.id);
  const empty: boolean = !surface || surface.layers.some((l) => l.kind === "image" && !l.src && !l.hidden);
  if (empty || api.selectedId) return { ...box, image };
  const key = `${api.doc.id}:${api.version}:${api.spec.id}:${api.spec.widthMm}x${api.spec.heightMm}:${fabric}`;
  if (last?.key !== key) {
    scratch ??= document.createElement("canvas");
    const design = renderPreviewCanvas(api.doc, api.spec, api.renderAssets, PICTURE_PX, scratch, false, true);
    const canvas: HTMLCanvasElement = document.createElement("canvas");
    canvas.width = PICTURE_PX;
    canvas.height = PICTURE_PX;
    const ctx = canvas.getContext("2d");
    if (ctx) drawPillowMockup(ctx, PICTURE_PX, PICTURE_PX, design, fabric, side, null);
    last = { key, canvas };
  }
  return { ...box, image, overlay: last.canvas };
}
