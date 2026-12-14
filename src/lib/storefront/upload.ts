"use client";

import { hasWhiteBackground } from "./artworkCheck";
import { effectiveDpi, SHOP_LOW_DPI } from "./dtfPrint";
import type { ShopFileRef } from "./types";

/**
 * Artwork upload for a cart line: `POST /api/upload-url` (scope «order»),
 * then a PUT of the file with progress. Returns the reference the checkout
 * sends with the line.
 */
export class ShopUploadError extends Error {
  constructor(public readonly code: "too_big" | "failed") {
    super(code);
  }
}

export function uploadArtwork(file: File, onProgress: (pct: number) => void): Promise<ShopFileRef> {
  return (async () => {
    const res = await fetch("/api/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        contentType: file.type || "application/octet-stream",
        fileSize: file.size,
        scope: "order",
      }),
    });
    if (res.status === 413) throw new ShopUploadError("too_big");
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new ShopUploadError(body?.error && /size|large|big/i.test(body.error) ? "too_big" : "failed");
    }
    const { uploadUrl, fileKey, contentType } = (await res.json()) as {
      uploadUrl: string;
      fileKey: string;
      /** Signed type; may be coerced to octet-stream for HTML/SVG/XML/JS. */
      contentType?: string;
    };

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", uploadUrl);
      xhr.setRequestHeader("Content-Type", contentType || file.type || "application/octet-stream");
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ShopUploadError("failed")));
      xhr.onerror = () => reject(new ShopUploadError("failed"));
      xhr.send(file);
    });
    return { fileKey, fileName: file.name, sizeBytes: file.size };
  })();
}

/** Pixel size of an image file (null for PDFs and unreadable files). */
export function readImageSize(file: File): Promise<{ width: number; height: number } | null> {
  if (!file.type.startsWith("image/")) return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      resolve(null);
      URL.revokeObjectURL(url);
    };
    img.src = url;
  });
}

/** Whether an image file stands on an opaque white background (`artworkCheck.ts`); false for PDFs and unreadable files. */
export async function readWhiteBackground(file: File): Promise<boolean> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") return false;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k: number = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(2, Math.round(img.naturalWidth * k));
    c.height = Math.max(2, Math.round(img.naturalHeight * k));
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return hasWhiteBackground(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface ArtworkQuality {
  dpi: number;
  low: boolean;
}

export function artworkQuality(
  px: { width: number; height: number } | null,
  cm: { widthCm: number; heightCm: number } | null,
): ArtworkQuality | null {
  if (!px || !cm) return null;
  const dpi: number = effectiveDpi(px, cm);
  return { dpi, low: dpi < SHOP_LOW_DPI };
}

/** Small JPEG data URL of a picture (long side `side`), white where it is transparent; null when the browser cannot read it. */
export async function imageThumb(file: File, side = 240, transparent = false): Promise<string | null> {
  const url: string = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k: number = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    if (!transparent) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return transparent ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
