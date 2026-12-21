"use client";

/**
 * Small pictures and facts of the files of a «Пакет файлов»: a pack may hold
 * 300 designs of several MB each, so a picture is decoded only when its row is
 * on screen, two at a time, and kept as a ~10 KB thumbnail.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import { resolveR2Key } from "@/app/admin/_components/orderForms/uploadHelpers";
import { readLocalFileMetaCached } from "@/lib/files/useLocalFileMeta";
import { generatePreview } from "@/lib/generatePreview";
import { useFileMetaMap } from "@/lib/files/useFileMeta";
import { isWholeImage, type PackFileFact } from "@/lib/postcard/postcardPackCheck";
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

/** What a thumbnail is made of: the picked file or the stored one (a PDF of the order: its server picture); null = no picture. */
function thumbSource(f: CardPackFile): File | string | null {
  if (f.file) return /^(image\/(png|jpeg|webp)|application\/pdf)$/i.test(f.file.type) ? f.file : null;
  if (f.existing && /\.pdf$/i.test(f.existing.fileName)) return `/api/admin/library/order-file-thumb/${f.existing.id}`;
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
  if (source instanceof File && source.type === "application/pdf") {
    const url = await generatePreview(source);
    if (!url) return null;
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {});
    return img.naturalWidth > 0 ? { url, width: img.naturalWidth, height: img.naturalHeight } : null;
  }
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

/** One file's picture, loaded when it comes near the screen; without one an icon. */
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

// ── What is known of the files ──

/** Larger PDFs are not read in the browser: nothing is said of them. */
const PDF_READ_MAX_BYTES = 150 * 1024 * 1024;
const LOOKS_AT_ONCE = 3;
const facts = new WeakMap<File, PackFileFact>();
const asked = new WeakSet<File>();
const toLook: File[] = [];
let looking = 0;
let version = 0;
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

/** A picked file as it will be printed: its size, and whether it opens at all. */
async function lookAt(file: File): Promise<PackFileFact> {
  const meta = await readLocalFileMetaCached(file).catch(() => null);
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    return { meta, broken: meta?.metaStatus !== "ok" && file.size <= PDF_READ_MAX_BYTES };
  }
  try {
    if (!isWholeImage(new Uint8Array(await file.arrayBuffer()))) return { meta, broken: true };
  } catch {
    return { meta, broken: true };
  }
  // Decoded once: the same pass makes the thumbnail.
  return { meta, broken: (await loadThumb(file)) == null };
}

function lookNext(): void {
  while (looking < LOOKS_AT_ONCE && toLook.length > 0) {
    const file = toLook.shift()!;
    looking += 1;
    void lookAt(file).then((fact) => {
      facts.set(file, fact);
      looking -= 1;
      lookNext();
      // Hundreds of files finish one by one: the wizard hears of them in batches.
      notifyTimer ??= setTimeout(() => {
        notifyTimer = null;
        version += 1;
        for (const l of listeners) l();
      }, 150);
    });
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Size and state of every file of the packs in the wizard: `undefined` while a file is still being read. */
export function usePackFileFacts(files: readonly CardPackFile[]): (f: CardPackFile) => PackFileFact | undefined {
  const seen = useSyncExternalStore(
    subscribe,
    () => version,
    () => -1,
  );
  useEffect(() => {
    for (const { file } of files) {
      if (!file || asked.has(file)) continue;
      asked.add(file);
      toLook.push(file);
    }
    lookNext();
  }, [files]);
  // Stored files (an edit, a repeated order): what the server read of them.
  const idsKey = files.flatMap((f) => storedFileId(f) ?? []).join("\n");
  const ids = useMemo(() => (idsKey ? idsKey.split("\n") : []), [idsKey]);
  const stored = useFileMetaMap(ids);
  return useCallback(
    (f: CardPackFile) => {
      if (f.file) return seen < 0 ? undefined : facts.get(f.file);
      const id = storedFileId(f);
      return id && !stored.has(id) ? undefined : { meta: (id && stored.get(id)) || null, broken: false };
    },
    [seen, stored],
  );
}

function storedFileId(f: CardPackFile): string | null {
  return f.file ? null : (f.existing?.id ?? f.reuse?.fileId ?? null);
}
