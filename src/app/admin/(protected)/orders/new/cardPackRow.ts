/**
 * «Открытки и карточки» · «Пакет файлов» in the order wizard: a pick (or an
 * archive already in a row) → the pack row, and the row → its order line. The
 * names, the corrections and the sheets live in `lib/postcard/postcardPack*`.
 */
import { parseHintPrefill } from "@/lib/orderTypeHint/orderTypeHint";
import type { PostcardPurpose, PostcardPresetId } from "@/lib/postcard/postcard";
import {
  cardPackFromPicks,
  cardPackLine,
  cardPackUploads,
  type CardPackDraft,
  type CardPackLineFile,
} from "@/lib/postcard/postcardPackDraft";
import type { PostcardPackData } from "@/lib/postcard/postcardPack";
import type { PostcardPackNames } from "@/lib/postcard/postcardPackNames";
import { expandLfBulkSelection, isArchiveName, runUploadPool, type LfBulkErrorCode, type SevenZipExtract } from "./lfBulkFiles";

/** `accept` of the card pack input (artworks the sheet print can lay out, and archives). */
export { LF_BULK_INPUT_ACCEPT as CARD_PACK_INPUT_ACCEPT } from "./lfBulkFiles";

export interface CardPackRead {
  draft: CardPackDraft;
  names: PostcardPackNames;
  /** Files of other types left out. */
  skipped: number;
  /** Archive name(s) without the extension; "" for loose files. */
  title: string;
  /** Archive and folder names: what the row settings are read from. */
  hintText: string;
}

/** Picked files / archives → the pack the names propose. */
export async function readCardPack(
  picked: readonly File[],
  opts: { sevenZipBytes?: SevenZipExtract } = {},
): Promise<({ ok: true } & CardPackRead) | { ok: false; code: LfBulkErrorCode }> {
  const res = await expandLfBulkSelection(picked, opts);
  if (!res.ok) return res;
  const { draft, names } = cardPackFromPicks(
    res.files.map((file, i) => ({ file, path: res.paths[i]!, archive: res.archives[i] ?? null })),
  );
  const archives = [...new Set(res.archives.filter((a): a is string => a != null))];
  const folders = [...new Set(res.paths.map((p) => p.split("/").slice(0, -1).join(" ")).filter(Boolean))];
  const hintText = [...archives, ...folders].join(" ; ");
  if (draft.names) draft.names.creaseLines = parseHintPrefill("postcard", { fileNames: [hintText] }).creaseLines ?? 0;
  return {
    ok: true,
    draft,
    names,
    skipped: res.skipped,
    title: archives.map((a) => a.replace(/\.[a-z0-9]{2,3}$/i, "")).join(", "),
    hintText,
  };
}

/** Row settings the names give: size (fields of the row), purpose, crease. */
export function cardPackRowSettings(read: Pick<CardPackRead, "names" | "hintText">): {
  presetId: PostcardPresetId;
  trimWidthStr: string;
  trimHeightStr: string;
  purpose: PostcardPurpose;
  creaseLines: number;
} {
  const { size } = read.names;
  const hint = parseHintPrefill("postcard", { fileNames: [read.hintText] });
  const sheet = size?.presetId === "pc_a4" || size?.presetId === "pc_a3";
  return {
    // No size in the names: an empty custom one, to be typed (never a silent default).
    presetId: size?.presetId ?? "custom",
    trimWidthStr: size ? String(size.widthCm) : "",
    trimHeightStr: size ? String(size.heightCm) : "",
    purpose: hint.postcardPurpose ?? (sheet ? "other" : "card"),
    creaseLines: hint.creaseLines ?? 0,
  };
}

type Upload = (file: File) => Promise<{ fileUrl: string }>;
/** Stored URL of every file a pack has already uploaded, per upload function (the dry run has its own). */
const uploadedBy = new WeakMap<Upload, WeakMap<File, string>>();

/** A file uploaded by an attempt that failed later is not uploaded again on the next one. */
async function uploadOnce(upload: Upload, file: File): Promise<string> {
  const done = uploadedBy.get(upload) ?? new WeakMap<File, string>();
  uploadedBy.set(upload, done);
  const known = done.get(file);
  if (known) return known;
  const { fileUrl } = await upload(file);
  done.set(file, fileUrl);
  return fileUrl;
}

/** Uploads the pack's fresh files (in parallel, retried) and builds the line's files and its `pack`. */
export async function cardPackLineInput(
  draft: CardPackDraft,
  upload: Upload,
  onProgress?: (done: number, total: number) => void,
): Promise<{ pack: PostcardPackData; files: CardPackLineFile[] }> {
  const todo = cardPackUploads(draft);
  if (todo.length > 0) onProgress?.(0, todo.length);
  const done = await runUploadPool(todo, ({ file }) => uploadOnce(upload, file), { onDone: onProgress });
  return cardPackLine(draft, new Map(todo.map(({ key }, i) => [key, done[i]!])));
}

/** An archive sits in an ordinary row: its file (or stored name) can be opened as a pack. */
export function rowArchiveName(row: {
  file?: File;
  existingFile?: { fileName: string };
  reuse?: { fileName: string };
}): string | null {
  const name = row.file?.name ?? row.existingFile?.fileName ?? row.reuse?.fileName ?? null;
  return name && isArchiveName(name) ? name : null;
}

/** A stored archive as a file, to unpack it here. */
export async function fetchArchive(url: string, name: string): Promise<File> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error("archive_download_failed");
  return new File([await res.blob()], name);
}

/**
 * The stored line a row opened as a pack is saved to: its own one, or none (a
 * new line) while other rows still belong to it — a pack never shares a line.
 */
export function packRowLineId(rows: readonly { id: string; sourceOrderLineId: string | null }[], rowId: string): string | null {
  const lid = rows.find((r) => r.id === rowId)?.sourceOrderLineId ?? null;
  return lid != null && rows.some((r) => r.id !== rowId && r.sourceOrderLineId === lid) ? null : lid;
}

/** Rows saved as one line: `rows[start]` and the ones right after it from the same stored line. `alone` rows never join. */
export function storedLineRun<R extends { sourceOrderLineId: string | null }>(
  rows: readonly R[],
  start: number,
  alone: (row: R) => boolean,
): R[] {
  const first = rows[start]!;
  const run = [first];
  if (first.sourceOrderLineId == null || alone(first)) return run;
  for (let i = start + 1; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.sourceOrderLineId !== first.sourceOrderLineId || alone(r)) break;
    run.push(r);
  }
  return run;
}
