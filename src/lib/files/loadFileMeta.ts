import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { businessCardFileFrame } from "@/lib/files/businessCardFileFrame";
import { readFileMeta } from "@/lib/files/fileMeta";
import { isThermosUvLine } from "@/lib/uv/thermosLine";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { declaredPictureSizeMm } from "@/lib/sheetProduct/wholeSheet";

const PARALLEL = 4;

const SELECT = {
  id: true,
  fileUrl: true,
  fileName: true,
  sizeBytes: true,
  pixelWidth: true,
  pixelHeight: true,
  dpi: true,
  widthMm: true,
  heightMm: true,
  pageCount: true,
  metaStatus: true,
  metaReadAt: true,
  paperType: true,
  // A sticker design of a pack of mixed sizes is measured against its own size.
  stickerWidthMm: true,
  stickerHeightMm: true,
  // (The line is read with the files, in the same query; `uvLineData` tells a thermos.)
  orderLine: { select: { businessCardLineData: true, uvLineData: true } },
} as const;

/**
 * Weight, pixels, dpi and print size of the files matching `where`. Read from
 * storage the first time a file is asked for, then served from the database.
 * Callers scope `where` (staff: any file; cabinet: the customer's own orders).
 */
export async function loadFileMeta(
  where: Prisma.FileWhereInput,
  /** Staff only: marks the files printed on a thermos and those of a UV line. */
  opts: { thermos?: boolean } = {},
): Promise<Record<string, FileMetaJson>> {
  const files = await prisma.file.findMany({ where, select: SELECT });
  const todo = files.filter((f) => !f.metaReadAt);
  for (let i = 0; i < todo.length; i += PARALLEL) {
    await Promise.all(
      todo.slice(i, i + PARALLEL).map(async (f) => {
        try {
          const meta = await readFileMeta(f.fileUrl, f.fileName);
          // A whole sheet prints by the file's own size: with two densities (`dpiXY` has no column) the true one is kept.
          const wholeSheet = businessCardFileFrame(f.paperType, f.orderLine.businessCardLineData, f)?.wholeSheet === true;
          const size = (wholeSheet && meta.dpiXY ? declaredPictureSizeMm(meta) : null) ?? meta;
          const data = {
            sizeBytes: meta.sizeBytes,
            pixelWidth: meta.pixelWidth,
            pixelHeight: meta.pixelHeight,
            dpi: meta.dpi,
            widthMm: size.widthMm,
            heightMm: size.heightMm,
            pageCount: f.pageCount ?? meta.pageCount,
            metaStatus: meta.metaStatus,
            metaReadAt: new Date(),
          };
          await prisma.file.update({ where: { id: f.id }, data });
          Object.assign(f, data);
        } catch (error) {
          // Storage hiccup: leave it unread so the next view tries again.
          console.error("files/meta:", f.id, error);
        }
      }),
    );
  }

  const meta: Record<string, FileMetaJson> = {};
  for (const f of files) {
    const thermos: boolean = opts.thermos === true && isThermosUvLine(f.orderLine.uvLineData);
    // Not read (storage did not answer): a thermos print still says which end is the lid.
    if (!f.metaReadAt && !thermos) continue;
    meta[f.id] = {
      ...(thermos ? { thermos: true } : {}),
      ...(opts.thermos === true && f.orderLine.uvLineData ? { uv: true } : {}),
      sizeBytes: f.sizeBytes,
      pixelWidth: f.pixelWidth,
      pixelHeight: f.pixelHeight,
      dpi: f.dpi,
      widthMm: f.widthMm,
      heightMm: f.heightMm,
      pageCount: f.pageCount,
      metaStatus: f.metaStatus,
      card: businessCardFileFrame(f.paperType, f.orderLine.businessCardLineData, f),
    };
  }
  return meta;
}
