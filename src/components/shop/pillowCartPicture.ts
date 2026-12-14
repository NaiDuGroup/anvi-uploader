import { pillowArtworkSize } from "@/lib/pillow/pillowArtwork";
import type { PillowFabric } from "@/lib/pillow/pillowFabric";
import { drawPillowMockup, loadPillowBlank } from "@/lib/studio/pillowMockup";

/** The customer's own front picture on the cushion (cart line image): small JPEG data URL, null when it cannot be drawn. Loaded on «add to cart». */
export async function pillowCartPicture(front: string, fabric: PillowFabric, side = 240): Promise<string | null> {
  try {
    const img = new Image();
    img.src = front;
    await Promise.all([img.decode(), loadPillowBlank(fabric)]);
    // At its true size on the cover: its own proportions, up to 29 × 36 cm.
    const print = pillowArtworkSize({ width: img.naturalWidth, height: img.naturalHeight });
    if (!print) return null;
    const k: number = side / Math.max(img.naturalWidth, img.naturalHeight);
    const design = document.createElement("canvas");
    design.width = Math.max(1, Math.round(img.naturalWidth * k));
    design.height = Math.max(1, Math.round(img.naturalHeight * k));
    design.getContext("2d")?.drawImage(img, 0, 0, design.width, design.height);
    const out = document.createElement("canvas");
    out.width = side;
    out.height = side;
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    drawPillowMockup(ctx, side, side, design, fabric, "front", "#f3f1ee", print);
    return out.toDataURL("image/jpeg", 0.75);
  } catch {
    return null;
  }
}
