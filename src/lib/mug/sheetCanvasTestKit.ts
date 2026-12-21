import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";

/**
 * Node-only helpers for tests of the browser-side sheet composers (mug A4,
 * flat sublimation sheets): stand-ins for `document.createElement("canvas")`
 * and `createImageBitmap` on the node canvas, a test picture whose top and
 * left can be read back from pixels, and the reader. Not imported by app code.
 */

type Globals = { document?: unknown; createImageBitmap?: unknown };

/** Installs the canvas stand-ins; returns the function that puts the old globals back. */
export function installSheetCanvas(): () => void {
  const g = globalThis as Globals;
  const before: Globals = { document: g.document, createImageBitmap: g.createImageBitmap };
  g.document = {
    createElement: (tag: string) => {
      if (tag !== "canvas") throw new Error(`only canvas, got ${tag}`);
      const canvas: Canvas & { toBlob?: (cb: (b: Blob | null) => void, type?: string) => void } = createCanvas(1, 1);
      canvas.toBlob = (cb) => cb(new Blob([new Uint8Array(canvas.toBuffer("image/png"))], { type: "image/png" }));
      return canvas;
    },
  };
  // Pixels as stored: the test pictures carry no EXIF orientation.
  g.createImageBitmap = async (file: Blob) => loadImage(Buffer.from(await file.arrayBuffer()));
  return () => {
    g.document = before.document;
    g.createImageBitmap = before.createImageBitmap;
  };
}

const RED = [230, 0, 0] as const;
const BLUE = [0, 0, 230] as const;
const GREEN = [0, 200, 0] as const;

/**
 * A `width` x `height` PNG: top half red, bottom half blue, a green square in
 * the top-left corner. `turn` = quarter turns clockwise of that picture (the
 * file a customer saves after turning the design: 1 = its top on the right).
 */
export async function testPicture(width: number, height: number, name = "pic.png", turn: 0 | 1 | 2 | 3 = 0): Promise<File> {
  const upright = turn % 2 === 0 ? { w: width, h: height } : { w: height, h: width };
  const src = createCanvas(upright.w, upright.h);
  const c = src.getContext("2d");
  c.fillStyle = `rgb(${RED.join(",")})`;
  c.fillRect(0, 0, upright.w, upright.h / 2);
  c.fillStyle = `rgb(${BLUE.join(",")})`;
  c.fillRect(0, upright.h / 2, upright.w, upright.h - upright.h / 2);
  const g = Math.round(Math.min(upright.w, upright.h) * 0.2);
  c.fillStyle = `rgb(${GREEN.join(",")})`;
  c.fillRect(0, 0, g, g);
  const out = createCanvas(width, height);
  const o = out.getContext("2d");
  o.translate(width / 2, height / 2);
  o.rotate((turn * Math.PI) / 2);
  o.drawImage(src, -upright.w / 2, -upright.h / 2);
  return new File([new Uint8Array(out.toBuffer("image/png"))], name, { type: "image/png" });
}

export interface RawImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Decodes a PNG blob (a composed sheet) to RGBA pixels. */
export async function readPng(blob: Blob | Uint8Array): Promise<RawImage> {
  const bytes = blob instanceof Uint8Array ? blob : new Uint8Array(await blob.arrayBuffer());
  const img = await loadImage(Buffer.from(bytes));
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, img.width, img.height);
  return { width: img.width, height: img.height, data };
}

export type Up = "up" | "down" | "left" | "right";

/**
 * The test picture inside `region` of `raw`: how much of the region it covers
 * (its bounding box, 0–1 per side), which way its top points on the sheet and
 * whether it is mirrored (green corner not on its top-left).
 */
export function readPicture(raw: RawImage, region: { x: number; y: number; w: number; h: number }) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const sum = { r: [0, 0, 0], b: [0, 0, 0], g: [0, 0, 0] };
  for (let y = region.y; y < region.y + region.h; y += 1) {
    for (let x = region.x; x < region.x + region.w; x += 1) {
      const i = (y * raw.width + x) * 4;
      const R = raw.data[i]!;
      const G = raw.data[i + 1]!;
      const B = raw.data[i + 2]!;
      if (R > 240 && G > 240 && B > 240) continue; // paper
      if (R < 30 && G < 30 && B < 30) continue; // cut outline
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      const k = G > 150 && R < 80 && B < 80 ? "g" : R > 150 && B < 80 ? "r" : B > 150 && R < 80 ? "b" : null;
      if (k) {
        sum[k][0] += x;
        sum[k][1] += y;
        sum[k][2] += 1;
      }
    }
  }
  const centre = (k: "r" | "b" | "g") => [sum[k][0]! / sum[k][2]!, sum[k][1]! / sum[k][2]!] as const;
  const [rx, ry] = centre("r");
  const [bx, by] = centre("b");
  const [gx, gy] = centre("g");
  const ux = rx - bx;
  const uy = ry - by;
  const up: Up = Math.abs(ux) > Math.abs(uy) ? (ux > 0 ? "right" : "left") : uy < 0 ? "up" : "down";
  const upv = up === "right" ? [1, 0] : up === "left" ? [-1, 0] : up === "up" ? [0, -1] : [0, 1];
  const leftv = [upv[1]!, -upv[0]!];
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const greenLeft = (gx - cx) * leftv[0]! + (gy - cy) * leftv[1]! > 0;
  const greenUp = (gx - cx) * upv[0]! + (gy - cy) * upv[1]! > 0;
  const w = maxX >= minX ? maxX - minX + 1 : 0;
  const h = maxY >= minY ? maxY - minY + 1 : 0;
  return {
    cover: { w: w / region.w, h: h / region.h },
    up,
    mirrored: !(greenLeft && greenUp),
  };
}
