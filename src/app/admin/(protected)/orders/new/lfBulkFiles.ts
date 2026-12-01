/**
 * «Пакет файлов» for a large-format row: many artworks on ONE order line
 * (e.g. 1000 unique stickers, one print each). The row's quantity is the
 * number of files; every file is printed once at the line's single size.
 *
 * Pure helpers (no React): picking / unzipping, natural sort, and the upload
 * pool. A `.zip` is unpacked in the browser (fflate); `.7z` is refused.
 */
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

/** `accept` of the bulk file input: artworks plus archives (`.7z` only to explain the refusal). */
export const LF_BULK_INPUT_ACCEPT = ".png,.jpg,.jpeg,.pdf,.zip,.7z,image/png,image/jpeg,application/pdf,application/zip";

export type LfBulkErrorCode = "sevenZip" | "badZip" | "empty" | "tooMany";

export const LF_BULK_ERROR_RU: Readonly<Record<LfBulkErrorCode, string>> = {
  sevenZip: "Архив .7z не поддерживается — загрузите .zip или выберите файлы",
  badZip: "Не удалось распаковать архив .zip",
  empty: "В выбранном нет файлов PNG, JPG или PDF",
  tooMany: `Слишком много файлов: не больше ${LF_BULK_MAX_FILES} в одной позиции`,
};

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

/** An artwork the bulk row takes (PNG / JPG / PDF). */
export function isLfBulkArtworkName(name: string): boolean {
  return extOf(name) in ACCEPTED_EXT_MIME;
}

/** Archive entries that are not artwork: folders, macOS resource forks, hidden files. */
function isJunkZipEntry(path: string): boolean {
  if (path.endsWith("/")) return true;
  if (path.startsWith("__MACOSX/") || path.includes("/__MACOSX/")) return true;
  return baseName(path).startsWith(".");
}

/** Artworks inside an unpacked zip as Files (folders flattened to the base name). */
export function filesFromUnzipped(entries: Unzipped): File[] {
  const out: File[] = [];
  for (const [path, bytes] of Object.entries(entries)) {
    if (isJunkZipEntry(path) || !isLfBulkArtworkName(path)) continue;
    const name = baseName(path);
    // Copy into a fresh ArrayBuffer-backed view (the File constructor wants BlobPart).
    out.push(new File([new Uint8Array(bytes)], name, { type: ACCEPTED_EXT_MIME[extOf(name)] }));
  }
  return out;
}

function unzipAsync(bytes: Uint8Array): Promise<Unzipped> {
  return new Promise((resolve, reject) => {
    unzip(bytes, (err, data) => (err ? reject(err) : resolve(data)));
  });
}

export type LfBulkExpandResult =
  | { ok: true; files: File[]; skipped: number }
  | { ok: false; code: LfBulkErrorCode };

/**
 * Picked files (and dropped archives) → the artworks of one bulk row, naturally
 * sorted by file name. `.zip` is unpacked; `.7z` refuses the whole pick; other
 * types are skipped and counted.
 */
export async function expandLfBulkSelection(
  picked: readonly File[],
  unzipBytes: (bytes: Uint8Array) => Promise<Unzipped> = unzipAsync,
): Promise<LfBulkExpandResult> {
  if (picked.some((f) => extOf(f.name) === "7z")) return { ok: false, code: "sevenZip" };
  const files: File[] = [];
  let skipped = 0;
  for (const f of picked) {
    const ext = extOf(f.name);
    if (ext === "zip") {
      let entries: Unzipped;
      try {
        entries = await unzipBytes(new Uint8Array(await f.arrayBuffer()));
      } catch {
        return { ok: false, code: "badZip" };
      }
      const inside = filesFromUnzipped(entries);
      skipped += Object.keys(entries).filter((p) => !p.endsWith("/") && !isJunkZipEntry(p)).length - inside.length;
      files.push(...inside);
    } else if (ext in ACCEPTED_EXT_MIME) {
      files.push(f);
    } else {
      skipped += 1;
    }
  }
  if (files.length === 0) return { ok: false, code: "empty" };
  if (files.length > LF_BULK_MAX_FILES) return { ok: false, code: "tooMany" };
  files.sort((a, b) => naturalCompare(a.name, b.name));
  return { ok: true, files, skipped };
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

/** «Загружено 312 / 1000». */
export function lfBulkProgressLabel(done: number, total: number): string {
  return `Загружено ${done} / ${total}`;
}

/** Row label of a bulk row: «Пакет: 1000 файлов». */
export function lfBulkRowLabel(count: number): string {
  const n10 = count % 10;
  const n100 = count % 100;
  const word =
    n10 === 1 && n100 !== 11 ? "файл" : n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? "файла" : "файлов";
  return `Пакет: ${count} ${word}`;
}
