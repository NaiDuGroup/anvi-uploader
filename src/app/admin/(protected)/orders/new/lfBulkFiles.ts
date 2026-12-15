/**
 * «Пакет файлов» for a large-format row: many artworks on ONE order line
 * (e.g. 1000 unique stickers, one print each). The row's quantity is the
 * number of files; every file is printed once at the line's single size.
 *
 * «Наклейки на листе» use the same pick (`kind: "sticker"`): many designs on
 * one pooled sticker line, copies read from the archive paths.
 *
 * Pure helpers (no React): picking / unpacking, natural sort, and the upload
 * pool. A `.zip` is unpacked in the browser (fflate); a `.7z` with 7-Zip
 * compiled to WASM (`7z-wasm`), loaded only when a .7z is picked from
 * `/vendor/7z/` (see {@link loadSevenZipFromPublic}).
 */
import type { TranslationDictionary } from "@/lib/i18n/types";
import { unzip, type Unzipped } from "fflate";
import { LF_FILE_BATCH_MAX_FILES } from "@/lib/validations";

/** Hard cap on files in one bulk row (the order line holds them all). */
export const LF_BULK_MAX_FILES = LF_FILE_BATCH_MAX_FILES;

/** Parallel PUTs while uploading a bulk row. */
export const LF_BULK_UPLOAD_CONCURRENCY = 6;

/** Attempts per file (first try + retries) before the upload fails. */
export const LF_BULK_UPLOAD_ATTEMPTS = 3;

const ACCEPTED_EXT_MIME: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  pdf: "application/pdf",
};

/** Sticker rows also take these (printed from the raster as is). */
const STICKER_EXTRA_EXT_MIME: Readonly<Record<string, string>> = {
  webp: "image/webp",
  tif: "image/tiff",
  tiff: "image/tiff",
};

/** `accept` of the bulk file input: artworks plus archives. */
export const LF_BULK_INPUT_ACCEPT = ".png,.jpg,.jpeg,.pdf,.zip,.7z,image/png,image/jpeg,application/pdf,application/zip";

/** `accept` of the sticker «Пакет файлов» input (WebP / TIFF too). */
export const STICKER_BULK_INPUT_ACCEPT = `${LF_BULK_INPUT_ACCEPT},.webp,.tif,.tiff,image/webp,image/tiff`;

/** `sevenZip`: a .7z that could not be unpacked. */
export type LfBulkErrorCode = "sevenZip" | "badZip" | "empty" | "tooMany";

/** Error text of a refused batch pick, in the admin language (`t.admin.newOrderPage.lfBulk`). */
export function lfBulkErrorText(code: LfBulkErrorCode, copy: TranslationDictionary["admin"]["newOrderPage"]["lfBulk"]): string {
  switch (code) {
    case "sevenZip":
      return copy.errorSevenZip;
    case "badZip":
      return copy.errorBadZip;
    case "empty":
      return copy.errorEmpty;
    case "tooMany":
      return copy.errorTooMany(LF_BULK_MAX_FILES);
  }
}

const collator = new Intl.Collator(["ru", "en"], { numeric: true, sensitivity: "base" });

/** «file2» before «file10»; ties broken by plain order so the sort is stable across browsers. */
export function naturalCompare(a: string, b: string): number {
  const c = collator.compare(a, b);
  if (c !== 0) return c;
  return a < b ? -1 : a > b ? 1 : 0;
}

function extOf(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

function baseName(path: string): string {
  return path.split(/[/\\]/).pop() ?? path;
}

function mimeTable(extraImages: boolean): Readonly<Record<string, string>> {
  return extraImages ? { ...ACCEPTED_EXT_MIME, ...STICKER_EXTRA_EXT_MIME } : ACCEPTED_EXT_MIME;
}

/** An artwork the bulk row takes (PNG / JPG / PDF; sticker rows also WebP / TIFF). */
export function isLfBulkArtworkName(name: string, extraImages = false): boolean {
  return extOf(name) in mimeTable(extraImages);
}

/** Archive entries that are not artwork: folders, macOS resource forks, hidden files, Windows thumbnails. */
function isJunkZipEntry(path: string): boolean {
  if (path.endsWith("/")) return true;
  if (path.startsWith("__MACOSX/") || path.includes("/__MACOSX/")) return true;
  const base = baseName(path);
  return base.startsWith(".") || /^(thumbs\.db|desktop\.ini)$/i.test(base);
}

/** An artwork of a bulk row with the path it came from (archive entry path / picked folder path). */
export interface LfBulkEntry {
  file: File;
  path: string;
}

/** Artworks among archive entries (`path → bytes`) as Files named by the base name, path kept. */
export function entriesFromArchive(
  entries: Iterable<readonly [string, Uint8Array]>,
  extraImages = false,
): { entries: LfBulkEntry[]; skipped: number } {
  const mime = mimeTable(extraImages);
  const out: LfBulkEntry[] = [];
  let skipped = 0;
  for (const [rawPath, bytes] of entries) {
    const path = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (isJunkZipEntry(path)) continue;
    const ext = extOf(path);
    if (!(ext in mime)) {
      skipped += 1;
      continue;
    }
    // Copy into a fresh ArrayBuffer-backed view (the File constructor wants BlobPart).
    out.push({ file: new File([new Uint8Array(bytes)], baseName(path), { type: mime[ext] }), path });
  }
  return { entries: out, skipped };
}

/** Artworks inside an unpacked zip as Files (folders flattened to the base name). */
export function filesFromUnzipped(entries: Unzipped, extraImages = false): File[] {
  return entriesFromArchive(Object.entries(entries), extraImages).entries.map((e) => e.file);
}

/** Unpacks a .7z: every file entry `path → bytes` (folders left out). Throws when 7-Zip fails. */
export type SevenZipExtract = (bytes: Uint8Array) => Promise<Array<[string, Uint8Array]>>;

/** The part of the 7z-wasm module the unpacking uses. */
interface SevenZipModuleLike {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
    readdir(path: string): string[];
    stat(path: string): { mode: number };
    isDir(mode: number): boolean;
    mkdir(path: string): void;
  };
  callMain(args: string[]): void;
}
type SevenZipFactory = (opts?: Record<string, unknown>) => Promise<SevenZipModuleLike>;

/**
 * 7-Zip in the browser: the emscripten module and its wasm are served as
 * static files from `public/vendor/7z/` (copies of `node_modules/7z-wasm`,
 * refreshed by `npm run vendor:7z`) and loaded only when a .7z is picked —
 * nothing of it is in the JS bundles. `webpackIgnore` keeps the bundler away
 * from the module (it would try to resolve its Node-only branch).
 */
async function loadSevenZipFromPublic(): Promise<SevenZipFactory> {
  const url = "/vendor/7z/7zz.es6.js";
  const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as { default: SevenZipFactory };
  return mod.default;
}

/** `.7z` → file entries with a fresh 7-Zip instance (its memory goes with it). */
export async function sevenZipExtractWith(factory: SevenZipFactory, bytes: Uint8Array): Promise<Array<[string, Uint8Array]>> {
  const log: string[] = [];
  const sz = await factory({
    print: (s: string) => log.push(s),
    printErr: (s: string) => log.push(s),
    // No stdin: 7-Zip must never ask (emscripten would open a browser prompt()).
    stdin: () => null,
    locateFile: (p: string, dir: string) => (p.endsWith(".wasm") && typeof window !== "undefined" ? "/vendor/7z/7zz.wasm" : dir + p),
  });
  sz.FS.writeFile("/in.7z", bytes);
  sz.FS.mkdir("/out");
  try {
    // `-p` = empty password: an encrypted archive fails («Wrong password») instead of asking for one.
    sz.callMain(["x", "/in.7z", "-o/out", "-y", "-bd", "-p"]);
  } catch {
    // 7-Zip «exits» by throwing; an archive it could not read has no files below.
  }
  const out: Array<[string, Uint8Array]> = [];
  const walk = (dir: string, rel: string): void => {
    for (const name of sz.FS.readdir(dir)) {
      if (name === "." || name === "..") continue;
      const abs = `${dir}/${name}`;
      const relPath = rel ? `${rel}/${name}` : name;
      if (sz.FS.isDir(sz.FS.stat(abs).mode)) walk(abs, relPath);
      else out.push([relPath, sz.FS.readFile(abs)]);
    }
  };
  walk("/out", "");
  if (out.length === 0 && log.some((l) => /error|can(?:not|'t) open/i.test(l))) throw new Error("7z_failed");
  return out;
}

async function sevenZipExtractBrowser(bytes: Uint8Array): Promise<Array<[string, Uint8Array]>> {
  return sevenZipExtractWith(await loadSevenZipFromPublic(), bytes);
}

function unzipAsync(bytes: Uint8Array): Promise<Unzipped> {
  return new Promise((resolve, reject) => {
    unzip(bytes, (err, data) => (err ? reject(err) : resolve(data)));
  });
}

export type LfBulkExpandResult =
  | {
      ok: true;
      files: File[];
      /** Path of each file (parallel to `files`): archive entry path, else the picked folder path / name. */
      paths: string[];
      skipped: number;
    }
  | { ok: false; code: LfBulkErrorCode };

/**
 * Picked files (and dropped archives) → the artworks of one bulk row, naturally
 * sorted by path (then name). `.zip` and `.7z` are unpacked with their folder
 * paths kept (folder names may carry the copies); junk entries (folders,
 * `__MACOSX`, dotfiles, Thumbs.db, desktop.ini) are dropped, other types
 * skipped and counted.
 */
export async function expandLfBulkSelection(
  picked: readonly File[],
  opts: {
    unzipBytes?: (bytes: Uint8Array) => Promise<Unzipped>;
    sevenZipBytes?: SevenZipExtract;
    /** Sticker rows: WebP / TIFF too. */
    extraImages?: boolean;
  } = {},
): Promise<LfBulkExpandResult> {
  const unzipBytes = opts.unzipBytes ?? unzipAsync;
  const sevenZipBytes = opts.sevenZipBytes ?? sevenZipExtractBrowser;
  const extraImages = opts.extraImages === true;
  const mime = mimeTable(extraImages);
  const entries: LfBulkEntry[] = [];
  let skipped = 0;
  for (const f of picked) {
    const ext = extOf(f.name);
    if (ext === "zip" || ext === "7z") {
      let raw: Array<readonly [string, Uint8Array]>;
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        raw = ext === "zip" ? Object.entries(await unzipBytes(bytes)) : await sevenZipBytes(bytes);
      } catch {
        return { ok: false, code: ext === "zip" ? "badZip" : "sevenZip" };
      }
      const inside = entriesFromArchive(raw, extraImages);
      skipped += inside.skipped;
      entries.push(...inside.entries);
    } else if (isJunkZipEntry(f.name)) {
      continue;
    } else if (ext in mime) {
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath;
      entries.push({ file: f, path: rel && rel.length > 0 ? rel : f.name });
    } else {
      skipped += 1;
    }
  }
  if (entries.length === 0) return { ok: false, code: "empty" };
  if (entries.length > LF_BULK_MAX_FILES) return { ok: false, code: "tooMany" };
  // By file name (then path): the order the server prints a pooled sticker line in
  // (it only stores names), so the wizard table and the PDF pages agree.
  entries.sort((a, b) => naturalCompare(a.file.name, b.file.name) || naturalCompare(a.path, b.path));
  return { ok: true, files: entries.map((e) => e.file), paths: entries.map((e) => e.path), skipped };
}

/**
 * Runs `worker` over `items` with at most `concurrency` in flight, retrying a
 * failed item up to `attempts` times in all. Results keep the input order.
 * The first item that still fails after its retries rejects the whole run
 * (in-flight items finish; no new ones start).
 */
export async function runUploadPool<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  opts: {
    concurrency?: number;
    attempts?: number;
    onDone?: (doneCount: number, total: number) => void;
    /** Delay before retry `n` (1-based); default 400 ms × n. */
    retryDelayMs?: (n: number) => number;
  } = {},
): Promise<R[]> {
  const concurrency = Math.max(1, opts.concurrency ?? LF_BULK_UPLOAD_CONCURRENCY);
  const attempts = Math.max(1, opts.attempts ?? LF_BULK_UPLOAD_ATTEMPTS);
  const delay = opts.retryDelayMs ?? ((n: number) => 400 * n);
  const results: R[] = new Array(items.length);
  let next = 0;
  let done = 0;
  let failed: unknown = null;

  async function runOne(i: number): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        results[i] = await worker(items[i]!, i);
        return;
      } catch (err) {
        if (attempt >= attempts) throw err;
        const ms = delay(attempt);
        if (ms > 0) await new Promise((r) => setTimeout(r, ms));
      }
    }
  }

  async function lane(): Promise<void> {
    while (failed == null && next < items.length) {
      const i = next++;
      try {
        await runOne(i);
      } catch (err) {
        failed ??= err;
        return;
      }
      done += 1;
      opts.onDone?.(done, items.length);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => lane()));
  if (failed != null) throw failed;
  return results;
}
