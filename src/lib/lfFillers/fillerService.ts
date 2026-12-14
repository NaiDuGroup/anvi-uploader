import "server-only";
import { nanoid } from "nanoid";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import type { LfFillerDesign } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { readFileMeta } from "@/lib/files/fileMeta";
import { buildRollLayoutPdfBuffer, detectAssetKind } from "@/lib/largeFormat/rollLayoutPdfCore";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import { isUploadsKey } from "@/lib/library/libraryKeys";
import { copyStoredObject, deleteLibraryObject, storedObjectSize } from "@/lib/library/libraryStorage";
import { isSafeKeyPath } from "@/lib/uploads/keyPath";
import { buildFillerKey } from "./fillerKeys";
import {
  LF_FILLER_FILE_MAX_BYTES,
  isLfFillerFileName,
  isLfFillerKind,
  type LfFillerDesignJson,
  type LfFillerErrorCode,
  type LfFillerKind,
} from "./fillerTypes";

export function serializeFillerDesign(row: LfFillerDesign): LfFillerDesignJson {
  return {
    id: row.id,
    title: row.title,
    materialKind: isLfFillerKind(row.materialKind) ? row.materialKind : "oracal",
    fileName: row.fileName,
    sizeBytes: row.sizeBytes,
    pixelWidth: row.pixelWidth,
    pixelHeight: row.pixelHeight,
    dpi: row.dpi,
    widthMm: row.widthMm,
    heightMm: row.heightMm,
    pageCount: row.pageCount,
    widthCm: row.widthCm,
    heightCm: row.heightCm,
    stockLimit: row.stockLimit,
    onShelf: row.onShelf,
    printedTotal: row.printedTotal,
    createdAt: row.createdAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

/**
 * Puts the file into a small trial layout the way the real one will, so a file
 * that cannot be printed is refused at upload, not at the plotter.
 */
export async function fillerFilePrints(bytes: Buffer, fileName: string, kind: LfFillerKind): Promise<boolean> {
  try {
    const asset = detectAssetKind(bytes, fileName);
    if (!asset) return false;
    if (asset === "pdf") return (await PDFDocument.load(bytes)).getPageCount() > 0;
    // Canvas goes through sharp on the server, oracal is usually embedded in the browser.
    const meta = await sharp(bytes, { limitInputPixels: false, failOn: "none" }).metadata();
    if (!meta.width || !meta.height) return false;
    if (kind === "canvas") return true;
    await buildRollLayoutPdfBuffer({
      printableWidthCm: 10,
      totalAlongCm: 10,
      placements: [{ tileId: "t", label: "", xCm: 0, yCm: 0, widthCm: 10, heightCm: 10, rotated: false }],
      getAsset: async () => ({ tileId: "t", fileName, buffer: bytes }),
    });
    return true;
  } catch (error) {
    console.warn("filler: file cannot be embedded", fileName, error instanceof Error ? error.message : error);
    return false;
  }
}

export interface CreateFillerInput {
  /** Fresh upload (`uploads/…`); copied to `library/fillers/…`, which never expires. */
  fileKey: string;
  fileName: string;
  title: string;
  materialKind: LfFillerKind;
  widthCm: number;
  heightCm: number;
  stockLimit: number;
  actorId: string;
}

export async function createFillerDesign(
  input: CreateFillerInput,
): Promise<{ ok: true; design: LfFillerDesignJson } | { ok: false; error: LfFillerErrorCode; status: number }> {
  if (!isUploadsKey(input.fileKey) || !isSafeKeyPath(input.fileKey)) return { ok: false, error: "invalid", status: 400 };
  if (!isLfFillerFileName(input.fileName)) return { ok: false, error: "unsupported_file", status: 415 };
  const size = await storedObjectSize(input.fileKey);
  if (size === null || size === 0) return { ok: false, error: "file_missing", status: 410 };
  if (size > LF_FILLER_FILE_MAX_BYTES) return { ok: false, error: "file_too_large", status: 413 };
  const bytes = await readOrderFileBuffer(input.fileKey);
  if (!bytes) return { ok: false, error: "file_missing", status: 410 };
  if (!(await fillerFilePrints(bytes, input.fileName, input.materialKind))) {
    return { ok: false, error: "file_unreadable", status: 422 };
  }
  const meta = await readFileMeta(input.fileKey, input.fileName);

  const storageKey = buildFillerKey(input.fileName, nanoid(10));
  if (!(await copyStoredObject(input.fileKey, storageKey))) return { ok: false, error: "file_missing", status: 410 };
  try {
    const row = await prisma.lfFillerDesign.create({
      data: {
        title: input.title,
        materialKind: input.materialKind,
        storageKey,
        fileName: input.fileName,
        sizeBytes: size,
        pixelWidth: meta.pixelWidth,
        pixelHeight: meta.pixelHeight,
        dpi: meta.dpi,
        widthMm: meta.widthMm,
        heightMm: meta.heightMm,
        pageCount: meta.pageCount,
        widthCm: input.widthCm,
        heightCm: input.heightCm,
        stockLimit: input.stockLimit,
        createdById: input.actorId,
      },
    });
    return { ok: true, design: serializeFillerDesign(row) };
  } catch (error) {
    await deleteLibraryObject(storageKey).catch(() => {});
    throw error;
  }
}

export interface UpdateFillerInput {
  title?: string;
  materialKind?: LfFillerKind;
  widthCm?: number;
  heightCm?: number;
  stockLimit?: number;
  /** Corrected count, and the count the user saw: a print counted meanwhile is not overwritten. */
  onShelf?: { from: number; to: number };
  archived?: boolean;
}

export async function updateFillerDesign(
  id: string,
  input: UpdateFillerInput,
): Promise<{ ok: true; design: LfFillerDesignJson } | { ok: false; error: LfFillerErrorCode; status: number; design?: LfFillerDesignJson }> {
  const existing = await prisma.lfFillerDesign.findUnique({ where: { id } });
  if (!existing) return { ok: false, error: "not_found", status: 404 };
  if (
    input.materialKind !== undefined &&
    input.materialKind !== existing.materialKind &&
    (existing.printedTotal > 0 || existing.onShelf > 0)
  ) {
    return { ok: false, error: "material_locked", status: 409 };
  }
  const { count } = await prisma.lfFillerDesign.updateMany({
    where: { id, ...(input.onShelf ? { onShelf: input.onShelf.from } : {}) },
    data: {
      title: input.title,
      materialKind: input.materialKind,
      widthCm: input.widthCm,
      heightCm: input.heightCm,
      stockLimit: input.stockLimit,
      onShelf: input.onShelf?.to,
      ...(input.archived === undefined ? {} : { archivedAt: input.archived ? (existing.archivedAt ?? new Date()) : null }),
    },
  });
  const row = await prisma.lfFillerDesign.findUniqueOrThrow({ where: { id } });
  if (count === 0) return { ok: false, error: "shelf_changed", status: 409, design: serializeFillerDesign(row) };
  return { ok: true, design: serializeFillerDesign(row) };
}
