"use client";

import { DISCUSSION_PHOTO_MAX_SIDE } from "@/lib/discussions/photos";

export type PreparedPhoto = { file: File; width: number | null; height: number | null };

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void } | null> {
  try {
    if (typeof createImageBitmap === "function") {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    }
  } catch {
    /* fall through to <img> */
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function baseName(name: string): string {
  const dot = name.lastIndexOf(".");
  return (dot > 0 ? name.slice(0, dot) : name) || "photo";
}

/**
 * Before upload: a photo whose long side is above {@link DISCUSSION_PHOTO_MAX_SIDE}
 * is drawn smaller (PNG stays PNG so screenshots keep crisp text; others become
 * JPEG 0.88). GIFs and photos already small enough go as they are. A pasted
 * screenshot has no name — it gets «screenshot-<time>.png».
 */
export async function preparePhoto(input: File): Promise<PreparedPhoto> {
  const named =
    input.name && input.name !== "image.png"
      ? input
      : new File([input], `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.png`, {
          type: input.type || "image/png",
        });
  const decoded = await decode(named);
  if (!decoded) return { file: named, width: null, height: null };
  const { width, height } = decoded;
  const long = Math.max(width, height);
  if (named.type === "image/gif" || long <= DISCUSSION_PHOTO_MAX_SIDE) {
    decoded.close();
    return { file: named, width, height };
  }
  const scale = DISCUSSION_PHOTO_MAX_SIDE / long;
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    decoded.close();
    return { file: named, width, height };
  }
  ctx.drawImage(decoded.source, 0, 0, w, h);
  decoded.close();
  const type = named.type === "image/png" ? "image/png" : "image/jpeg";
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.88));
  if (!blob || blob.size >= named.size) return { file: named, width, height };
  const ext = type === "image/png" ? "png" : "jpg";
  return { file: new File([blob], `${baseName(named.name)}.${ext}`, { type }), width: w, height: h };
}
