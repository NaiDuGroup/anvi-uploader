/**
 * Ricoh PDF of a postcard «Пакет файлов»: every distinct sheet of the plan
 * (`planPostcardPack`) as its own rasters, printed `count` times as real pages
 * (front, back, front, back… for duplex), each back behind its own front
 * (`postcardPackSheets.ts`). Cards, bleed, grid, frame and page are the
 * one-design ones (`mixedSheetBuilder`).
 *
 * A big pack does not fit one request (a 300 DPI A4 / A3 side is 3–16 MB and
 * 1–3 s), so the file is built in PARTS: whole distinct sheets in print order
 * until the bytes or the time of one request run out; the answer says from
 * which sheet the next part goes on. A part always holds at least one sheet.
 */

import { businessCardTrimSize } from "@/lib/businessCard/parseBusinessCardLineData";
import { mixedSheetBuilder, type SheetCardRaster } from "@/lib/businessCard/businessCardSheetPng";
import type { SheetPdfPage } from "@/lib/businessCard/businessCardSheetPdf";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import { postcardPackSheetsOfLine } from "@/lib/postcard/postcard";
import { guillotineSlugPlacement, postcardSizeSlug } from "@/lib/postcard/postcardGang";
import type { PostcardPackData } from "@/lib/postcard/postcardPack";
import { POSTCARD_DUPLEX_FLIP, backSlotsBehindFronts, postcardPackSheetFiles, postcardPackSlugText } from "@/lib/postcard/postcardPackSheets";
import { SheetPrintError, cardBlockRectMm, helveticaWidthMm, type SheetLineGeometry, type SheetPrintLine } from "./lineSheetPrint";
import { sheetProductConfig } from "./sheetProductConfig";

/** Compressed raster bytes of one part: held three times over while the PDF is saved (measured: 0.9 GB peak in a fresh process, 1.6 GB after several parts). */
export const PACK_PART_MAX_BYTES = 140 * 1024 * 1024;
/** No new sheet is started after this: rendering one, saving and uploading fit the rest of the 300 s. */
export const PACK_PART_MAX_MS = 130_000;
/** Artworks decoded at once (a 300 DPI A3 is ~53 MB raw). */
const CARDS_AT_ONCE = 3;

export interface PackPart {
  rasters: Buffer[];
  pages: SheetPdfPage[];
  /** Distinct sheets of the plan in this part: [from, to). */
  fromSheet: number;
  toSheet: number;
  distinctSheets: number;
  /** Printed sheets in this part, and 1-based number of its first one. */
  printedSheets: number;
  firstPrintedSheet: number;
}

/** The pack of a line, checked against its files; null for a line without a pack. */
export function sheetLinePack(line: Pick<SheetPrintLine, "data" | "files">): PostcardPackData | null {
  const pack = line.data.postcard?.pack;
  if (!pack) return null;
  const urls = new Set(line.files.map((f) => f.fileUrl));
  const missing = pack.cards.flatMap((c) => [c.front, ...(c.back != null ? [c.back] : [])]).filter((u) => !urls.has(u));
  if (missing.length > 0) {
    throw new SheetPrintError(
      "postcard_pack_file_missing",
      `В пакете нет ${new Set(missing).size} файл(ов) из раскладки — откройте заказ и сохраните позицию заново`,
    );
  }
  return pack;
}

/** `tasks` run `limit` at a time, results in order. */
async function inTurns<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await run(items[i]!);
      }
    }),
  );
  return out;
}

export async function renderPackPart(input: {
  line: SheetPrintLine;
  pack: PostcardPackData;
  geometry: SheetLineGeometry;
  /** Index of the first distinct sheet of the part. */
  fromSheet: number;
  maxBytes?: number;
  maxMs?: number;
  now?: () => number;
}): Promise<PackPart> {
  const { line, pack, geometry } = input;
  const now = input.now ?? Date.now;
  const startedAt = now();
  const { layout } = geometry;
  const data = line.data;
  const config = sheetProductConfig(line.productType);
  const trim = businessCardTrimSize(data);
  const bleedCm = data.bleedCm ?? config.bleedCm;
  const plan = postcardPackSheetsOfLine(data);
  if (input.fromSheet < 0 || input.fromSheet >= plan.length) {
    throw new SheetPrintError("postcard_pack_part_not_found", "Такой части макета нет — скачайте макет заново", 404);
  }
  const backRotateDeg = config.layoutBackRotateDeg;
  const behind = geometry.sides === "two" ? backSlotsBehindFronts(layout, backRotateDeg) : null;
  const otherFlip = behind ? backSlotsBehindFronts(layout, backRotateDeg, POSTCARD_DUPLEX_FLIP === "long" ? "short" : "long") : null;
  const sheets = plan.map((s) => ({ ...s, files: postcardPackSheetFiles(s, pack, behind, otherFlip) }));

  const one = new Set(pack.cards.map((c) => c.front)).size === 1 && new Set(pack.cards.map((c) => c.back)).size === 1;
  const builder = mixedSheetBuilder({
    layout,
    artworkFit: data.artworkFit ?? "fill",
    // One design: exactly the ordinary line. Many: a missing bleed is the edge
    // carried outwards, not the content-aware fill (15–60 s a file).
    generateMissingBleed: config.generatesMissingBleed && bleedCm > 0 ? { trim, bleedCm, contentAware: one } : undefined,
    bleedCm,
  });

  // A file is read and prepared once, kept while a later sheet of the part still needs it.
  const nameOf = new Map(line.files.map((f) => [f.fileUrl, f.fileName]));
  const lastUse = new Map<string, number>();
  sheets.forEach((s, i) => {
    for (const url of [...s.files.front, ...(s.files.back ?? [])]) if (url != null) lastUse.set(url, i);
  });
  const cards = new Map<string, SheetCardRaster>();
  const loadCard = async (url: string): Promise<void> => {
    const fileName = nameOf.get(url) ?? "";
    const buffer = await readOrderFileBuffer(url).catch(() => null);
    if (!buffer || buffer.byteLength === 0) {
      throw new SheetPrintError("file_load_failed", `Не удалось загрузить файл «${fileName}» заказа №${line.orderNumber} — перезагрузите файл`, 422);
    }
    try {
      cards.set(url, await builder.card({ fileName, buffer }));
    } catch (error) {
      // One bad file among many: say which.
      console.error("[pack-print] file cannot be prepared", { orderNumber: line.orderNumber, fileName }, error);
      throw new SheetPrintError("postcard_pack_file_unreadable", `Файл «${fileName}» не картинка и не читаемый PDF — замените его`);
    }
  };

  const rasters: Buffer[] = [];
  const rasterIndex = new Map<string, number>();
  let bytes = 0;
  const side = async (cells: ReadonlyArray<string | null>, rotateDeg: 0 | 180): Promise<number> => {
    const key = JSON.stringify([rotateDeg, cells]);
    const known = rasterIndex.get(key);
    if (known != null) return known;
    await inTurns([...new Set(cells.filter((u): u is string => u != null))].filter((u) => !cards.has(u)), CARDS_AT_ONCE, loadCard);
    const png = await builder.sheet(
      cells.map((u) => (u == null ? null : cards.get(u)!)),
      rotateDeg,
    );
    rasters.push(png);
    bytes += png.byteLength;
    rasterIndex.set(key, rasters.length - 1);
    return rasters.length - 1;
  };

  const W = layout.sheetWidthCm;
  const H = layout.sheetHeightCm;
  const sizeSlug = postcardSizeSlug(data.presetId, trim.widthCm, trim.heightCm, false, geometry.format ?? "A4+");
  const blockMm = cardBlockRectMm(layout);
  const firstPrintedSheet = 1 + plan.slice(0, input.fromSheet).reduce((n, s) => n + s.count, 0);
  const pages: SheetPdfPage[] = [];
  let printed = firstPrintedSheet - 1;
  let i = input.fromSheet;
  for (; i < sheets.length; i++) {
    if (i > input.fromSheet && (bytes >= (input.maxBytes ?? PACK_PART_MAX_BYTES) || now() - startedAt >= (input.maxMs ?? PACK_PART_MAX_MS))) break;
    const s = sheets[i]!;
    const front = await side(s.files.front, 0);
    const back = s.files.back ? await side(s.files.back, backRotateDeg) : null;
    for (const [url, last] of lastUse) if (last <= i) cards.delete(url);
    for (let copy = 0; copy < s.count; copy++) {
      printed += 1;
      const text = postcardPackSlugText({
        orderNumber: line.orderNumber,
        lineNumber: line.lineNumber,
        group: s.group,
        sizeSlug,
        quantity: data.quantity,
        sheet: printed,
        sheets: geometry.sheets,
      });
      const at = guillotineSlugPlacement({ sheetWidthMm: W * 10, sheetHeightMm: H * 10, blockMm, text, measure: helveticaWidthMm });
      pages.push({ image: front, widthCm: W, heightCm: H, slug: at ? { text, ...at } : null });
      if (back != null) pages.push({ image: back, widthCm: W, heightCm: H });
    }
  }
  return {
    rasters,
    pages,
    fromSheet: input.fromSheet,
    toSheet: i,
    distinctSheets: sheets.length,
    printedSheets: printed - firstPrintedSheet + 1,
    firstPrintedSheet,
  };
}
