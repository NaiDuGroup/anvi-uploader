import type { PillowFabric } from "@/lib/pillow/pillowFabric";
import { drawPillowMockup, loadPillowBlank } from "@/lib/studio/pillowMockup";

/** The customer's own front picture on the cushion (cart line image): small JPEG data URL, null when it cannot be drawn. Loaded on «add to cart». */
export async function pillowCartPicture(front: string, fabric: PillowFabric, side = 240): Promise<string | null> {
  try {
    const img = new Image();
    img.src = front;
    await Promise.all([img.decode(), loadPillowBlank(fabric)]);
    // Placed whole, as the print sheets place it: bare cloth on two sides of a picture that is not square.
    const design = document.createElement("canvas");
    design.width = side;
    design.height = side;
    const k: number = Math.min(side / img.naturalWidth, side / img.naturalHeight);
    const [w, h] = [img.naturalWidth * k, img.naturalHeight * k];
    design.getContext("2d")?.drawImage(img, (side - w) / 2, (side - h) / 2, w, h);
    const out = document.createElement("canvas");
    out.width = side;
    out.height = side;
    const ctx = out.getContext("2d");
    if (!ctx) return null;
    drawPillowMockup(ctx, side, side, design, fabric, "front", "#f3f1ee");
    return out.toDataURL("image/jpeg", 0.75);
  } catch {
    return null;
  }
}
