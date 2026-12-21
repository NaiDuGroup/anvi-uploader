"use client";

/**
 * Small pictures and facts of the files of a «Пакет файлов»: a pack may hold
 * 300 designs of several MB each, so a picture is decoded only when its row is
 * on screen, two at a time, and kept as a ~10 KB thumbnail.
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { resolveR2Key } from "@/app/admin/_components/orderForms/uploadHelpers";
import { readLocalFileMetaCached } from "@/lib/files/useLocalFileMeta";
import { useFileMetaMap } from "@/lib/files/useFileMeta";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import type { CardPackFile } from "@/lib/postcard/postcardPackDraft";

export interface PackThumb {
  url: string;
  /** Upright pixels of the file (EXIF applied). */
  width: number;
  height: number;
}

const THUMB_PX = 240;
const PARALLEL = 2;
const IMAGE_NAME = /\.(png|jpe?g|webp)$/i;

/** What a thumbnail is made of: the picked file or the stored one; null = no picture (PDF). */
function thumbSource(f: CardPackFile): File | string | null {
  if (f.file) return /^image\/(png|jpeg|webp)$/i.test(f.file.type) ? f.file : null;
  const stored = f.existing ?? f.reuse;
  return stored && IMAGE_NAME.test(stored.fileName) ? resolveR2Key(stored.fileUrl) : null;
}

const byFile = new WeakMap<File, Promise<PackThumb | null>>();
const byUrl = new Map<string, Promise<PackThumb | null>>();
const queue: (() => Promise<void>)[] = [];
let running = 0;

function runNext(): void {
  while (running < PARALLEL && queue.length > 0) {
    const job = queue.shift()!;
    running += 1;
    void job().finally(() => {
      running -= 1;
      runNext();
    });
  }
}

async function drawThumb(source: File | string): Promise<PackThumb | null> {
  try {
    let blob: Blob;
    if (typeof source === "string") {
      const res = await fetch(source, { credentials: "same-origin" });
      if (!res.ok) return null;
      blob = await res.blob();
    } else blob = source;
    const bmp = await createImageBitmap(blob);
    const { width, height } = bmp;
    const k = Math.min(1, THUMB_PX / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * k));
    canvas.height = Math.max(1, Math.round(height * k));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bmp.close();
      return null;
    }
    // Printed on white paper.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return { url: canvas.toDataURL("image/jpeg", 0.8), width, height };
  } catch {
    return null;
  }
}

function loadThumb(source: File | string): Promise<PackThumb | null> {
  const cached = typeof source === "string" ? byUrl.get(source) : byFile.get(source);
  if (cached) return cached;
  const job = new Promise<PackThumb | null>((resolve) => {
    queue.push(async () => resolve(await drawThumb(source)));
  });
  if (typeof source === "string") byUrl.set(source, job);
  else byFile.set(source, job);
  runNext();
  return job;
}

/** Thumbnails of the given files, by key (missing while loading or without a picture). */
export function usePackThumbs(files: readonly CardPackFile[]): ReadonlyMap<string, PackThumb> {
  const [done, setDone] = useState<ReadonlyMap<File | string, PackThumb>>(new Map());
  useEffect(() => {
    let alive = true;
    for (const f of files) {
      const source = thumbSource(f);
      if (!source) continue;
      void loadThumb(source).then((thumb) => {
        if (alive && thumb) setDone((prev) => (prev.get(source) === thumb ? prev : new Map(prev).set(source, thumb)));
      });
    }
    return () => {
      alive = false;
    };
  }, [files]);
  return useMemo(() => {
    const out = new Map<string, PackThumb>();
    for (const f of files) {
      const source = thumbSource(f);
      const thumb = source ? done.get(source) : undefined;
      if (thumb) out.set(f.key, thumb);
    }
    return out;
  }, [files, done]);
}

/** One file's picture, loaded when it comes near the screen; a PDF gets an icon. */
export function PackThumbImage({ file, className }: { file: CardPackFile; className?: string }): ReactElement {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  const wanted = useMemo(() => (near ? [file] : []), [near, file]);
  const thumb = usePackThumbs(wanted).get(file.key);
  return (
    <span
      ref={ref}
      className={cn("flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded border border-gray-200 bg-white text-gray-400", className)}
    >
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- small data URL
        <img src={thumb.url} alt="" className="h-full w-full object-contain" />
      ) : (
        <FileText className="h-4 w-4" aria-hidden />
      )}
    </span>
  );
}

/** What the pack checks need of one file. */
export interface PackFileFacts {
  /** Sides whose proportions are judged (pixels, or a PDF page with and without its bleed). */
  sizes: { width: number; height: number }[];
  pages: number | null;
}

function factsOf(m: FileMetaJson): PackFileFacts {
  const sizes: { width: number; height: number }[] = [];
  if (m.pixelWidth && m.pixelHeight) sizes.push({ width: m.pixelWidth, height: m.pixelHeight });
  else {
    if (m.widthMm && m.heightMm) sizes.push({ width: m.widthMm, height: m.heightMm });
    if (m.mediaWidthMm && m.mediaHeightMm) sizes.push({ width: m.mediaWidthMm, height: m.mediaHeightMm });
  }
  return { sizes, pages: m.pageCount };
}

const NO_IDS: readonly string[] = [];

/** Size and page count of every file that could be read (headers only for pictures), by key. */
export function usePackFileFacts(files: readonly CardPackFile[]): ReadonlyMap<string, PackFileFacts> {
  const [local, setLocal] = useState<ReadonlyMap<File, FileMetaJson>>(new Map());
  useEffect(() => {
    const todo = files.flatMap((f) => (f.file ? [f.file] : []));
    if (todo.length === 0) return;
    let alive = true;
    let next = 0;
    const found = new Map<File, FileMetaJson>();
    const lane = async () => {
      while (alive && next < todo.length) {
        const file = todo[next++]!;
        const meta = await readLocalFileMetaCached(file).catch(() => null);
        if (meta) found.set(file, meta);
      }
    };
    void Promise.all([lane(), lane(), lane(), lane()]).then(() => {
      if (alive) setLocal(found);
    });
    return () => {
      alive = false;
    };
  }, [files]);
  const ids = useMemo(() => {
    const list = files.flatMap((f) => (f.existing ? [f.existing.id] : []));
    return list.length > 0 ? list : NO_IDS;
  }, [files]);
  const stored = useFileMetaMap(ids);
  return useMemo(() => {
    const out = new Map<string, PackFileFacts>();
    for (const f of files) {
      const meta = f.file ? local.get(f.file) : f.existing ? stored.get(f.existing.id) : null;
      if (meta) out.set(f.key, factsOf(meta));
    }
    return out;
  }, [files, local, stored]);
}
