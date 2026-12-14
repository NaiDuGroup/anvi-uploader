import "server-only";
import type { PrismaClient } from "@prisma/client";
import type { GroupTilePackPlacement } from "@/lib/largeFormat/groupTilePack";
import { pdfFirstPageToPng, isPdfArtwork } from "@/lib/sheetProduct/pdfArtworkToPng";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import { cmToPx } from "@/lib/printDimensions";
import { fillerPlacementProblem } from "./fillerPack";
import { lfFillerFootprint, lfFillerKindOfMaterial, type LfFillerErrorCode, type LfFillerKind } from "./fillerTypes";

/** A filler that cannot go into the layout PDF; `title` names the design. */
export class LfFillerLayoutError extends Error {
  constructor(
    readonly code: LfFillerErrorCode,
    readonly status: number,
    readonly title: string | null = null,
  ) {
    super(code);
    this.name = "LfFillerLayoutError";
  }
}

const MESSAGE_RU: Partial<Record<LfFillerErrorCode, (title: string) => string>> = {
  design_not_found: () => "Изделие для склада не найдено — уберите его из раскладки",
  design_archived: (t) => `Изделие для склада «${t}» в архиве — уберите его из раскладки`,
  design_wrong_material: (t) => `Изделие для склада «${t}» — для другого материала`,
  design_size_changed: (t) => `У изделия для склада «${t}» изменился размер — заполните остатки заново`,
  file_missing: (t) => `Не удалось загрузить файл изделия для склада «${t}» — уберите его из раскладки или загрузите изделие заново`,
  file_unreadable: (t) => `Файл изделия для склада «${t}» не читается — уберите его из раскладки или загрузите изделие заново`,
  material_not_supported: () => "На этом материале остатки не заполняются",
  layout_invalid: () => "Изделия для склада не помещаются в раскладку — заполните остатки заново",
};

export function lfFillerLayoutErrorBody(error: unknown): {
  status: number;
  body: { error: string; message: string; fillerTitle: string | null };
} | null {
  if (!(error instanceof LfFillerLayoutError)) return null;
  return {
    status: error.status,
    body: {
      error: `filler_${error.code}`,
      message: MESSAGE_RU[error.code]?.(error.title ?? "") ?? "Не удалось добавить изделия для склада",
      fillerTitle: error.title,
    },
  };
}

interface FillerRow {
  id: string;
  title: string;
  materialKind: string;
  storageKey: string;
  fileName: string;
  widthCm: number;
  heightCm: number;
  archivedAt: Date | null;
}

/**
 * Filler tiles of a layout request checked against the designs in the
 * database: the right material, the size it has now, on the page and clear of
 * the client pieces. The browser only says which design lies where.
 */
export function checkLayoutFillers(input: {
  materialLabel: string;
  page: { widthCm: number; heightCm: number };
  placements: readonly GroupTilePackPlacement[];
  fillers: ReadonlyArray<{ tileId: string; designId: string }>;
  designs: readonly FillerRow[];
}): Map<string, FillerRow> {
  const kind = lfFillerKindOfMaterial(input.materialLabel);
  if (!kind) throw new LfFillerLayoutError("material_not_supported", 409);
  const byId = new Map(input.designs.map((d) => [d.id, d]));
  const designByTile = new Map<string, FillerRow>();
  for (const f of input.fillers) {
    const design = byId.get(f.designId);
    if (!design) throw new LfFillerLayoutError("design_not_found", 404);
    if (design.archivedAt) throw new LfFillerLayoutError("design_archived", 409, design.title);
    if (design.materialKind !== kind) throw new LfFillerLayoutError("design_wrong_material", 409, design.title);
    const matches = input.placements.filter((p) => p.tileId === f.tileId);
    if (matches.length !== 1 || designByTile.has(f.tileId)) throw new LfFillerLayoutError("layout_invalid", 400);
    const size = lfFillerFootprint({ ...design, materialKind: kind });
    const [w, h] = matches[0]!.rotated ? [size.heightCm, size.widthCm] : [size.widthCm, size.heightCm];
    if (Math.abs(matches[0]!.widthCm - w) > 0.05 || Math.abs(matches[0]!.heightCm - h) > 0.05) {
      throw new LfFillerLayoutError("design_size_changed", 409, design.title);
    }
    designByTile.set(f.tileId, design);
  }
  const problem = fillerPlacementProblem(
    input.page,
    input.placements.filter((p) => !designByTile.has(p.tileId)),
    input.placements.filter((p) => designByTile.has(p.tileId)),
  );
  if (problem) throw new LfFillerLayoutError("layout_invalid", 400);
  return designByTile;
}

/** A PDF cannot be mirrored over the canvas edges, so it is rendered first (300 dpi, at most this side). */
const CANVAS_PDF_MAX_SIDE_PX = 8000;

async function canvasArtwork(bytes: Buffer, design: FillerRow): Promise<{ fileName: string; buffer: Buffer }> {
  if (!isPdfArtwork(bytes)) return { fileName: design.fileName, buffer: bytes };
  const side = Math.min(CANVAS_PDF_MAX_SIDE_PX, cmToPx(Math.max(design.widthCm, design.heightCm), 300));
  return { fileName: design.fileName.replace(/\.[^.]*$/, "") + ".png", buffer: await pdfFirstPageToPng(bytes, side) };
}

export interface LayoutFillerAssets {
  has(tileId: string): boolean;
  load(tileId: string): Promise<{ fileName: string; buffer: Uint8Array }>;
  release(): void;
}

/** Files of the filler tiles, read by the key stored with the design; every design is loaded once. */
export async function loadLayoutFillers(
  prisma: Pick<PrismaClient, "lfFillerDesign">,
  input: Omit<Parameters<typeof checkLayoutFillers>[0], "designs">,
): Promise<LayoutFillerAssets> {
  const designs = await prisma.lfFillerDesign.findMany({
    where: { id: { in: [...new Set(input.fillers.map((f) => f.designId))] } },
    select: { id: true, title: true, materialKind: true, storageKey: true, fileName: true, widthCm: true, heightCm: true, archivedAt: true },
  });
  const designByTile = checkLayoutFillers({ ...input, designs });
  const kind = lfFillerKindOfMaterial(input.materialLabel) as LfFillerKind;
  const cache = new Map<string, Promise<{ fileName: string; buffer: Uint8Array }>>();

  const read = async (design: FillerRow) => {
    const bytes = await readOrderFileBuffer(design.storageKey).catch(() => null);
    if (!bytes || bytes.byteLength === 0) throw new LfFillerLayoutError("file_missing", 422, design.title);
    if (kind !== "canvas") return { fileName: design.fileName, buffer: bytes };
    return canvasArtwork(bytes, design).catch(() => {
      throw new LfFillerLayoutError("file_unreadable", 422, design.title);
    });
  };
  return {
    has: (tileId) => designByTile.has(tileId),
    load: (tileId) => {
      const design = designByTile.get(tileId)!;
      let job = cache.get(design.id);
      if (!job) cache.set(design.id, (job = read(design)));
      return job;
    },
    release: () => cache.clear(),
  };
}
