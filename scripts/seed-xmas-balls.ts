/**
 * Photo Christmas balls on the stock: category «Ёлочные шары» (`xmas_balls`,
 * sublimation) and four INPRINT-COM balls (plastic 8 cm, round white insert
 * Ø 50 mm). The print file is the insert plus 2 mm bleed on every side
 * (54 × 54 mm) and is kept as the item's print size; insert, bleed and sheet
 * (A4) are in the attributes, as on the puzzle cards
 * (`src/lib/sublimation/flatSheet.ts`). Not the `christmas` category: that one
 * is UV (Stamina).
 *
 *   npx tsx scripts/seed-xmas-balls.ts                         # dry run: says what would be done
 *   npx tsx scripts/seed-xmas-balls.ts --apply                 # writes category + cards
 *   npx tsx scripts/seed-xmas-balls.ts --apply --photos <dir>  # also uploads the card photos from <dir>
 *
 * Safe to run again: a card whose SKU already exists is left as it is (prices,
 * names and sizes changed on the card are kept); photos are only put on a card
 * that has none. Stock is 0 (the owner counts later; no movement is written).
 * Prices until the owner decides (2026-12-16): retail = dealer = purchase
 * cost × 3. Platform only (staff, dealers): no shop listing, never on anvi.md.
 * Photos go to the catalog bucket under `catalog/stock/` like every card
 * photo (local storage when R2 is the local mock).
 */
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { UV_PRINT_HEIGHT_KEY, UV_PRINT_WIDTH_KEY } from "../src/lib/uv/uvConstants";
import { SUBLIMATION_PRINT_METHOD, XMAS_BALLS_CATEGORY_CODE } from "../src/lib/sublimation/sublimationConstants";
import { FLAT_SHEET_ATTR, FLAT_SHEET_SIZES, printFileSizeCm, type FlatSheetFormat } from "../src/lib/sublimation/flatSheet";
import { puzzleSheetCapacity } from "../src/lib/puzzle/puzzleSheet";
import { stockItemPrintArea } from "../src/lib/uv/stockItems";

type Names = { nameRo: string; nameRu: string; nameEn: string };

export const XMAS_BALLS_CATEGORY: Names & { code: string; sortOrder: number } = {
  code: XMAS_BALLS_CATEGORY_CODE,
  nameRo: "Globuri de Crăciun",
  nameRu: "Ёлочные шары",
  nameEn: "Christmas balls",
  // Next to the other sublimation blanks (puzzles 31 … mouse pads 34).
  sortOrder: 35,
};

/** Price = cost × 3 for retail and dealers until the owner decides (2026-12-16). */
export const XMAS_BALL_PRICE_FACTOR = 3;

/** Press settings for the workshop, on every card. */
export const XMAS_BALL_PRESS_NOTE = "Пресс: 180 °C, 45–60 с.";

export interface XmasBallSeedRow extends Names {
  sku: string;
  /** INPRINT-COM article, matched by imports. */
  supplierCode: string;
  /** Price per piece with VAT (INPRINT invoice). */
  purchaseCost: number;
  /** Photo files (in the `--photos` folder), main first. */
  photos: readonly string[];
  note: string;
}

const INSERT_CM = 5;
const BLEED_MM = 2;
const SHEET: FlatSheetFormat = "a4";

export const XMAS_BALLS: readonly XmasBallSeedRow[] = [
  {
    sku: "XMAS-BALL-ANGEL-ROSE",
    supplierCode: "SBL005934",
    purchaseCost: 31,
    photos: ["XMB8PR.jpg", "XMB8PR_1.jpg", "XMB8PR_2.jpg"],
    note: "INPRINT-COM SBL005934 «Christmas Ball Ornament Round 8cm ANGEL ROSE RED».",
    nameRo: "Glob de Crăciun cu foto 8 cm, zmeuriu cu îngeri",
    nameRu: "Ёлочный шар с фото 8 см, малиновый с ангелами",
    nameEn: "Photo Christmas ball 8 cm, rose red with angels",
  },
  {
    sku: "XMAS-BALL-FLOWER-RED",
    supplierCode: "SBL005933",
    purchaseCost: 31,
    photos: ["XMB8RD.jpg", "XMB8RD_1.jpg", "XMB8RD_2.jpg"],
    note: "INPRINT-COM SBL005933, красный с золотым цветком.",
    nameRo: "Glob de Crăciun cu foto 8 cm, roșu cu floare aurie",
    nameRu: "Ёлочный шар с фото 8 см, красный с золотым цветком",
    nameEn: "Photo Christmas ball 8 cm, red with a gold flower",
  },
  {
    sku: "XMAS-BALL-FLOWER-GREEN",
    supplierCode: "SBL005935",
    purchaseCost: 31,
    photos: ["XMB8GN.jpg", "XMB8GN_1.jpg", "XMB8GN_2.jpg"],
    note: "INPRINT-COM SBL005935, зелёный с золотым цветком.",
    nameRo: "Glob de Crăciun cu foto 8 cm, verde cu floare aurie",
    nameRu: "Ёлочный шар с фото 8 см, зелёный с золотым цветком",
    nameEn: "Photo Christmas ball 8 cm, green with a gold flower",
  },
  {
    sku: "XMAS-BALL-GOLD",
    supplierCode: "SBL005215",
    purchaseCost: 28,
    photos: ["SBL005215-00.jpg", "SBL005215-01.jpg"],
    note: "INPRINT-COM SBL005215, золотой без рисунка.",
    nameRo: "Glob de Crăciun cu foto 8 cm, auriu",
    nameRu: "Ёлочный шар с фото 8 см, золотой",
    nameEn: "Photo Christmas ball 8 cm, gold",
  },
];

export function xmasBallPrice(row: Pick<XmasBallSeedRow, "purchaseCost">): number {
  return Math.round(row.purchaseCost * XMAS_BALL_PRICE_FACTOR * 100) / 100;
}

export function xmasBallAttributes(row: XmasBallSeedRow): Prisma.InputJsonObject {
  const file = printFileSizeCm({ widthCm: INSERT_CM, heightCm: INSERT_CM }, BLEED_MM);
  return {
    [UV_PRINT_WIDTH_KEY]: file.widthCm,
    [UV_PRINT_HEIGHT_KEY]: file.heightCm,
    [FLAT_SHEET_ATTR.blankWidth]: INSERT_CM,
    [FLAT_SHEET_ATTR.blankHeight]: INSERT_CM,
    [FLAT_SHEET_ATTR.bleedMm]: BLEED_MM,
    [FLAT_SHEET_ATTR.sheet]: SHEET,
    supplierSku: row.supplierCode,
  };
}

/** Puts one photo where card photos live; returns its storage key. */
export type PhotoUploader = (fileName: string, bytes: Buffer) => Promise<string>;

/** `catalog/stock/<ms>-<8 chars>-<file>` in the catalog bucket (local folder when R2 is mocked). */
export async function catalogPhotoUploader(): Promise<PhotoUploader> {
  const { isLocalObjectStorage, putObjectBuffer } = await import("../src/lib/r2");
  const { saveLocalFile } = await import("../src/lib/local-storage");
  return async (fileName, bytes) => {
    const safe: string = fileName.toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
    const key = `catalog/stock/${Date.now()}-${randomBytes(6).toString("base64url").slice(0, 8)}-${safe}`;
    if (isLocalObjectStorage()) await saveLocalFile(key, bytes);
    else await putObjectBuffer(key, bytes, "image/jpeg", { kind: "catalog" });
    return key;
  };
}

class DryRun extends Error {}

/**
 * Creates what is missing; returns the lines it printed. Throws `DryRun`
 * inside at the end of a dry run (rolls back). Photos (with `photosDir` and an
 * uploader) are put on the cards after the transaction, only on cards without
 * a photo.
 */
export async function seedXmasBalls(
  prisma: PrismaClient,
  apply: boolean,
  opts: { photosDir?: string; upload?: PhotoUploader } = {},
): Promise<string[]> {
  const log: string[] = [];
  try {
    await prisma.$transaction(
      async (tx) => {
        let category = await tx.stockCategory.findUnique({ where: { code: XMAS_BALLS_CATEGORY.code } });
        if (category) {
          if (category.unit !== "pcs" || !category.printMethods.includes(SUBLIMATION_PRINT_METHOD)) {
            throw new Error(`Category «${category.code}» exists with other settings (unit / print methods): fix it first`);
          }
          log.push(`= exists  category ${category.code} «${category.nameRu}»`);
        } else {
          category = await tx.stockCategory.create({
            data: {
              code: XMAS_BALLS_CATEGORY.code,
              kind: "product",
              nameRo: XMAS_BALLS_CATEGORY.nameRo,
              nameRu: XMAS_BALLS_CATEGORY.nameRu,
              nameEn: XMAS_BALLS_CATEGORY.nameEn,
              unit: "pcs",
              printMethods: [SUBLIMATION_PRINT_METHOD],
              sortOrder: XMAS_BALLS_CATEGORY.sortOrder,
            },
          });
          log.push(`+ create  category ${category.code} «${category.nameRu}» (sublimation, pcs)`);
        }

        for (const [i, row] of XMAS_BALLS.entries()) {
          const existing = await tx.stockVariant.findUnique({ where: { sku: row.sku }, select: { id: true } });
          if (existing) {
            log.push(`= exists  ${row.sku} — left as it is`);
            continue;
          }
          const attrs = xmasBallAttributes(row);
          const price = xmasBallPrice(row);
          await tx.stockItem.create({
            data: {
              categoryId: category.id,
              sku: row.sku,
              nameRo: row.nameRo,
              nameRu: row.nameRu,
              nameEn: row.nameEn,
              attributes: attrs,
              isSellable: false,
              sortOrder: i,
              internalNotes: `${row.note} ${XMAS_BALL_PRESS_NOTE} Цена = себестоимость × ${XMAS_BALL_PRICE_FACTOR} (и для дилеров), пока владелец не решит.`,
              variants: {
                create: {
                  sku: row.sku,
                  sellPrice: price,
                  dealerPrice: price,
                  purchaseCost: row.purchaseCost,
                  supplierCode: row.supplierCode,
                },
              },
            },
          });
          const fits: number = puzzleSheetCapacity(stockItemPrintArea(attrs)!, SHEET);
          log.push(
            `+ create  ${row.sku} «${row.nameRu}», ${price} lei (dealer ${price}), cost ${row.purchaseCost}, file ${String(attrs[UV_PRINT_WIDTH_KEY])} × ${String(attrs[UV_PRINT_HEIGHT_KEY])} cm, ${fits} per ${FLAT_SHEET_SIZES[SHEET].label}, stock 0`,
          );
        }
        if (!apply) throw new DryRun();
      },
      { timeout: 60_000 },
    );
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
  }

  if (opts.photosDir) {
    for (const row of XMAS_BALLS) {
      const item = apply
        ? await prisma.stockItem.findUnique({ where: { sku: row.sku }, select: { id: true, imageUrl: true } })
        : null;
      if (apply && !item) continue;
      if (item?.imageUrl) {
        log.push(`= photo   ${row.sku} already has a photo — left as it is`);
        continue;
      }
      const files = await Promise.all(row.photos.map(async (f) => ({ f, bytes: await readFile(path.join(opts.photosDir!, f)) })));
      if (!apply || !opts.upload) {
        log.push(`~ photo   ${row.sku}: would upload ${files.map((x) => `${x.f} (${Math.round(x.bytes.length / 1024)} KB)`).join(", ")}`);
        continue;
      }
      const keys: string[] = [];
      for (const { f, bytes } of files) keys.push(await opts.upload(f, bytes));
      await prisma.stockItem.update({
        where: { id: item!.id },
        data: { imageUrl: keys[0]!, galleryImages: keys.slice(1) },
      });
      log.push(`+ photo   ${row.sku}: ${keys.join(", ")}`);
    }
  }
  return log;
}

async function main(): Promise<void> {
  const apply: boolean = process.argv.includes("--apply");
  const at: number = process.argv.indexOf("--photos");
  const photosDir: string | undefined = at > 0 ? process.argv[at + 1] : undefined;
  if (at > 0 && !photosDir) throw new Error("--photos needs a folder");
  // PrismaClient reads `.env`; print where it points before anything else.
  const prisma = new PrismaClient();
  const url = new URL(process.env.DATABASE_URL ?? "");
  console.log(`Database: ${url.host}${url.pathname}`);
  try {
    const upload = apply && photosDir ? await catalogPhotoUploader() : undefined;
    const log = await seedXmasBalls(prisma, apply, { photosDir, upload });
    console.log(log.join("\n"));
    console.log(apply ? "Done." : "Dry run: nothing was written. Add --apply to write.");
  } finally {
    await prisma.$disconnect();
  }
}

// Run only as a script (the integration test imports `seedXmasBalls`).
if (process.argv[1] && /seed-xmas-balls\.ts$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
