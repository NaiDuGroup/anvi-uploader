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
  presetCardPackForInlay,
  type CardPackDraft,
  type CardPackLineFile,
} from "@/lib/postcard/postcardPackDraft";
import { POSTCARD_PACK_MAX_CARDS, type PostcardPackData } from "@/lib/postcard/postcardPack";
import { packNamesSeveralSizes, splitPackBySize, type PackFileShape, type PackNamesFallback, type PackSizePart, type PostcardPackNames } from "@/lib/postcard/postcardPackNames";
import { readLocalFileMetaCached } from "@/lib/files/useLocalFileMeta";
import { fileRealSizeMm } from "@/lib/sheetProduct/wholeSheet";
import { splitPageName, splitPdfPages } from "@/lib/pdf/splitPdfPages";
import {
  LF_BULK_MAX_FILES,
  expandLfBulkSelection,
  isArchiveName,
  isPdfName,
  runUploadPool,
  type LfBulkErrorCode,
  type SevenZipExtract,
} from "./lfBulkFiles";

/** `accept` of the card pack input (artworks the sheet print can lay out, and archives). */
export { LF_BULK_INPUT_ACCEPT as CARD_PACK_INPUT_ACCEPT } from "./lfBulkFiles";

export interface CardPackRead {
  draft: CardPackDraft;
  names: PostcardPackNames;
  /** Files of other types left out. */
  skipped: number;
  /** Archive name(s) (or the one PDF taken apart) without the extension; "" for loose files. */
  title: string;
  /** Archive and folder names: what the row settings are read from. */
  hintText: string;
  /** The same with the order comment: the finish of the paper («200g mat»). */
  paperText: string;
  /** An archive of several sizes: the packs of the other ones, each a row of its own after this one. */
  others: CardPackRead[];
}

export type CardPackReadError =
  | { ok: false; code: LfBulkErrorCode }
  /** PDFs whose pages cannot be taken apart, by name: never a silent first page. */
  | { ok: false; code: "pdfLocked" | "pdfUnreadable" | "pdfTooLong"; files: string[] };

/** A design may have a back page. */
const PDF_MAX_PAGES = 2 * POSTCARD_PACK_MAX_CARDS;
/** Above this the wizard cannot look into a file (`readLocalFileMeta`): one it cannot open here is refused, not listed as broken. */
const PDF_LOOK_MAX_BYTES = 150 * 1024 * 1024;

type PackPick = { file: File; path: string; archive: string | null };

/**
 * Every PDF with several pages → one file per page («Calendar cats - 01.pdf»).
 * With other files around, a longer PDF is a set of its own (one calendar);
 * a two-page one is a card with its back.
 */
async function splitPickedPdfs(picks: readonly PackPick[]): Promise<{ ok: true; picks: PackPick[]; split: string[] } | Extract<CardPackReadError, { files: string[] }>> {
  const out: PackPick[] = [];
  const split: string[] = [];
  const refused = { pdfLocked: [] as string[], pdfTooLong: [] as string[], pdfUnreadable: [] as string[] };
  for (const pick of picks) {
    if (!isPdfName(pick.file.name)) {
      out.push(pick);
      continue;
    }
    const res = await splitPdfPages(await pick.file.arrayBuffer(), PDF_MAX_PAGES);
    if (res.kind === "locked") refused.pdfLocked.push(pick.file.name);
    else if (res.kind === "tooMany") refused.pdfTooLong.push(pick.file.name);
    else if (res.kind === "unreadable" && pick.file.size > PDF_LOOK_MAX_BYTES) refused.pdfUnreadable.push(pick.file.name);
    else if (res.kind === "pages") {
      split.push(pick.file.name);
      const folder = pick.path.split("/").slice(0, -1);
      if (res.pages.length > 2 && picks.length > 1) folder.push(pick.file.name.replace(/\.pdf$/i, ""));
      res.pages.forEach((bytes, i) => {
        const name = splitPageName(pick.file.name, i + 1, res.pages.length);
        out.push({ ...pick, file: new File([new Uint8Array(bytes)], name, { type: "application/pdf" }), path: [...folder, name].join("/") });
      });
    } else out.push(pick);
  }
  for (const code of ["pdfLocked", "pdfTooLong", "pdfUnreadable"] as const) {
    if (refused[code].length > 0) return { ok: false, code, files: refused[code] };
  }
  return { ok: true, picks: out, split };
}

/** Proportions and real size of a picked file; null = nothing is known of it. */
async function shapeOf(file: File): Promise<PackFileShape | null> {
  const meta = await readLocalFileMetaCached(file).catch(() => null);
  const sizeMm = fileRealSizeMm(meta);
  if (meta?.pixelWidth && meta.pixelHeight) return { width: meta.pixelWidth, height: meta.pixelHeight, sizeMm };
  return sizeMm && { width: sizeMm.widthMm, height: sizeMm.heightMm, sizeMm };
}

/** The picks by size when their names plainly state several (`splitPackBySize`), else null. */
async function sizeParts(picks: readonly PackPick[]): Promise<PackSizePart[] | null> {
  if (!packNamesSeveralSizes(picks)) return null;
  return splitPackBySize(picks, await runUploadPool(picks, ({ file }) => shapeOf(file), { attempts: 1 }));
}

/** «Новая папка · 15,1×11,8 см»: the rows of a split archive are told apart. */
function partTitle(title: string, { size }: PackSizePart): string {
  const cm = (n: number): string => String(n).replace(".", ",");
  return [title, `${cm(size.widthCm)}×${cm(size.heightCm)}`].filter(Boolean).join(" · ");
}

/** Picked files / archives → the pack the names propose, or one for each size they plainly state (`others`). */
export async function readCardPack(
  picked: readonly File[],
  opts: { sevenZipBytes?: SevenZipExtract; fallback?: PackNamesFallback } = {},
): Promise<({ ok: true } & CardPackRead) | CardPackReadError> {
  const res = await expandLfBulkSelection(picked, opts);
  if (!res.ok) return res;
  const pages = await splitPickedPdfs(res.files.map((file, i) => ({ file, path: res.paths[i]!, archive: res.archives[i] ?? null })));
  if (!pages.ok) return pages;
  if (pages.picks.length > LF_BULK_MAX_FILES) return { ok: false, code: "tooMany" };
  const parts = await sizeParts(pages.picks);
  const read = parts
    ? parts.map((part) => ({ part, picks: part.files.map((i) => pages.picks[i]!) }))
    : [{ part: null, picks: pages.picks }];
  const packs = read.map(({ part, picks }) => ({
    part,
    picks,
    ...cardPackFromPicks(picks, opts.fallback, part && { size: part.size, all: pages.picks }),
  }));
  // A CD inlay with its front: every row of that archive is to be cut to the very size (#12045).
  const inlayArchives = new Set(packs.flatMap((x) => x.names.inlays.map((i) => x.picks[i]!.archive)));
  const archives = [...new Set(res.archives.filter((a): a is string => a != null))];
  const onlyPdf = res.files.length === 1 && pages.split.length === 1 ? pages.split : [];
  const folders = [...new Set(res.paths.map((p) => p.split("/").slice(0, -1).join(" ")).filter(Boolean))];
  const hintText = [...archives, ...folders].join(" ; ");
  const creaseLines = parseHintPrefill("postcard", { fileNames: [hintText] }).creaseLines ?? 0;
  const title = (archives.length > 0 ? archives : onlyPdf).map((a) => a.replace(/\.[a-z0-9]{2,3}$/i, "")).join(", ");
  const [first, ...others] = packs.map(({ part, picks, draft, names }): CardPackRead => {
    if (draft.names) {
      draft.names.creaseLines = creaseLines;
      if (parts) draft.names.splitSizes = parts.map((x) => x.size);
    }
    return {
      draft: picks.some((x) => inlayArchives.has(x.archive)) ? presetCardPackForInlay(draft) : draft,
      names,
      skipped: res.skipped,
      title: part ? partTitle(title, part) : title,
      hintText,
      paperText: [hintText, opts.fallback?.notes ?? ""].filter(Boolean).join(" ; "),
      others: [],
    };
  });
  return { ok: true, ...first!, others };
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

type RowFile = { file?: File; existingFile?: { fileName: string }; reuse?: { fileName: string } };

const rowFileName = (row: RowFile): string | null => row.file?.name ?? row.existingFile?.fileName ?? row.reuse?.fileName ?? null;

/** An archive sits in an ordinary row: its file (or stored name) can be opened as a pack. */
export function rowArchiveName(row: RowFile): string | null {
  const name = rowFileName(row);
  return name && isArchiveName(name) ? name : null;
}

/** The same for a PDF: worth it once it is known to have several pages. */
export function rowPdfName(row: RowFile): string | null {
  const name = rowFileName(row);
  return name && isPdfName(name) ? name : null;
}

/** A stored archive / PDF as a file, to take it apart here. */
export async function fetchArchive(url: string, name: string): Promise<File> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error("archive_download_failed");
  return new File([await res.blob()], name, isPdfName(name) ? { type: "application/pdf" } : undefined);
}

/**
 * The stored line a row opened as a pack is saved to: its own one, or none (a
 * new line) while other rows still belong to it — a pack never shares a line.
 */
export function packRowLineId(rows: readonly { id: string; sourceOrderLineId: string | null }[], rowId: string): string | null {
  const lid = rows.find((r) => r.id === rowId)?.sourceOrderLineId ?? null;
  return lid != null && rows.some((r) => r.id !== rowId && r.sourceOrderLineId === lid) ? null : lid;
}

/**
 * Rows of an edited order saved as one line: `rows[start]` and the later ones of
 * the same stored line. `alone` rows never join; nor does a row that is no
 * longer `same` as the first — the line is saved with the first row's settings,
 * so another size, material or price of the row would be lost.
 */
export function storedLineRun<R extends { sourceOrderLineId: string | null }>(
  rows: readonly R[],
  start: number,
  alone: (row: R) => boolean,
  same: (first: R, row: R) => boolean = () => true,
): R[] {
  const first = rows[start]!;
  if (first.sourceOrderLineId == null || alone(first)) return [first];
  return [
    first,
    ...rows.slice(start + 1).filter((r) => r.sourceOrderLineId === first.sourceOrderLineId && !alone(r) && same(first, r)),
  ];
}

/**
 * Whether two rows of a stored line still say the same of it: `first` / `row`
 * are the fields of the line as each row would send them, without the files.
 * A line total («ручная цена») stands on the first row only, so an empty one on
 * another row is not a difference. `ignore`: fields the line gets another way.
 */
export function sameLineFields(
  first: Readonly<Record<string, unknown>>,
  row: Readonly<Record<string, unknown>>,
  ignore: readonly string[] = [],
): boolean {
  return [...new Set([...Object.keys(first), ...Object.keys(row)])].every(
    (k) =>
      ignore.includes(k) ||
      (k === "manualLineTotalMdl" && row[k] == null) ||
      JSON.stringify(first[k] ?? null) === JSON.stringify(row[k] ?? null),
  );
}
