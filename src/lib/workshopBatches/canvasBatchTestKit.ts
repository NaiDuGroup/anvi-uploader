import { createCanvas, loadImage } from "@napi-rs/canvas";
import sharp from "sharp";

/**
 * Node-only helpers for the tests of the browser batch composers (notebooks,
 * pens, free pack): a `document.createElement("canvas")` and a
 * `createImageBitmap` backed by the node canvas, test cards whose turn and
 * distortion show in the pixels, and pixel readers. Not imported by app code.
 * EXIF is not applied (the test files carry none).
 */

/** Globals the composers use, for `vi.stubGlobal`. */
export function canvasDomStubs(): { document: unknown; createImageBitmap: unknown } {
  return {
    document: {
      createElement(tag: string) {
        if (tag !== "canvas") throw new Error(`test kit: createElement(${tag})`);
        const canvas = createCanvas(1, 1) as unknown as Record<string, unknown> & { toBuffer: (type: "image/png") => Buffer };
        canvas.toBlob = (done: (blob: Blob | null) => void) => done(new Blob([new Uint8Array(canvas.toBuffer("image/png"))], { type: "image/png" }));
        return canvas;
      },
    },
    createImageBitmap: async (file: Blob) => loadImage(Buffer.from(await file.arrayBuffer())),
  };
}

/**
 * Test card W×H: top half red, bottom half blue, a green band along the left
 * edge (10 % of the width), a black disc in the middle (60 % of the shorter
 * side) — a turn moves the colours, a stretch makes the disc an ellipse.
 */
export async function testCard(width: number, height: number, opts: { dpi?: number; format?: "png" | "jpeg" } = {}): Promise<Buffer> {
  const d = Math.round(Math.min(width, height) * 0.6);
  const half = Math.floor(height / 2);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect x="0" y="0" width="${width}" height="${half}" fill="rgb(230,20,20)"/>
    <rect x="0" y="${half}" width="${width}" height="${height - half}" fill="rgb(20,40,230)"/>
    <rect x="0" y="0" width="${Math.max(1, Math.round(width * 0.1))}" height="${height}" fill="rgb(20,180,40)"/>
    <circle cx="${width / 2}" cy="${height / 2}" r="${d / 2}" fill="rgb(0,0,0)"/>
  </svg>`;
  let image = sharp(Buffer.from(svg));
  if (opts.dpi) image = image.withMetadata({ density: opts.dpi });
  return opts.format === "jpeg" ? image.jpeg({ quality: 95 }).toBuffer() : image.png().toBuffer();
}

/** The same picture turned 90° clockwise (a portrait design saved lying). */
export async function turnedClockwise(png: Buffer, dpi?: number): Promise<Buffer> {
  let image = sharp(png).rotate(90);
  if (dpi) image = image.withMetadata({ density: dpi });
  return image.png().toBuffer();
}

export function testFile(buffer: Buffer, name: string, type = "image/png"): File {
  return new File([new Uint8Array(buffer)], name, { type });
}

export interface RgbaImage {
  data: Buffer;
  width: number;
  height: number;
}

export async function rgbaOf(blob: Blob): Promise<RgbaImage> {
  const { data, info } = await sharp(Buffer.from(await blob.arrayBuffer())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Rough colour name of a pixel of a test card. */
export function colourAt(img: RgbaImage, x: number, y: number): string {
  const i = (Math.round(y) * img.width + Math.round(x)) * 4;
  const [r, g, b, a] = [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!, img.data[i + 3]!];
  if (a < 30) return "transparent";
  if (r > 200 && g < 80 && b < 80) return "red";
  if (b > 200 && r < 80 && g < 100) return "blue";
  if (g > 140 && r < 80 && b < 100) return "green";
  if (r < 40 && g < 40 && b < 40) return "black";
  return `rgb(${r},${g},${b})`;
}

/** Bounding box of the black disc inside a rect (px), or null. */
export function discBox(img: RgbaImage, x0: number, y0: number, w: number, h: number): { w: number; h: number } | null {
  let minX = Infinity;
  let maxX = -1;
  let minY = Infinity;
  let maxY = -1;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const i = (y * img.width + x) * 4;
      if (img.data[i + 3]! > 200 && img.data[i]! < 50 && img.data[i + 1]! < 50 && img.data[i + 2]! < 50) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  return maxX < 0 ? null : { w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Resolution in a PNG `pHYs` chunk (dpi, rounded), or null. */
export async function pngDpi(blob: Blob): Promise<number | null> {
  const meta = await sharp(Buffer.from(await blob.arrayBuffer())).metadata();
  return meta.density ? Math.round(meta.density) : null;
}
