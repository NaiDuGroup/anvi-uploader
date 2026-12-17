/**
 * Puzzles on the stock: six formats in «Пазлы» (category `puzzles`, sublimation).
 * The print file is the blank plus its bleed on every side and is kept as the
 * item's print size; the blank, the bleed and the sheet (A3) are in the
 * attributes (`src/lib/sublimation/flatSheet.ts`).
 *
 *   npx tsx scripts/seed-puzzles.ts            # dry run: says what would be done
 *   npx tsx scripts/seed-puzzles.ts --apply    # writes
 *
 * Safe to run again: a row whose SKU already exists is left exactly as it is
 * (prices, names, sizes and the sheet changed on the card are kept), and its
 * stock is not touched. A new row gets the count on the shelf as an opening
 * stocktake movement («Инвентаризация», the same kind the stocktake page
 * writes), dated today with the note «Начальный остаток <date>» — never twice:
 * a variant that already has such a movement is skipped. `purchaseCost` is the
 * supplier price with VAT, only a cost hint until the first receipt. Dealer
 * prices stay empty: a dealer's puzzle waits for the studio's price. The old
 * formats are sold by staff and dealers only (never on the shop); switch
 * their card off when they run out. The 42 × 30 one prints on A3+ (its file
 * does not fit A3). Other active cards of «Пазлы» without a print size (the
 * «Пазл» / «Пазл магнитный» of the first migration) are switched off.
 */
import { Prisma, PrismaClient } from "@prisma/client";
import { UV_PRINT_HEIGHT_KEY, UV_PRINT_WIDTH_KEY } from "../src/lib/uv/uvConstants";
import { PUZZLES_CATEGORY_CODE, SUBLIMATION_PRINT_METHOD } from "../src/lib/sublimation/sublimationConstants";
import { FLAT_SHEET_ATTR, FLAT_SHEET_SIZES, printFileSizeCm, type FlatSheetFormat } from "../src/lib/sublimation/flatSheet";
import { puzzleSheetCapacity } from "../src/lib/puzzle/puzzleSheet";
import { stockItemPrintArea } from "../src/lib/uv/stockItems";
import { adjustToActual } from "../src/lib/stock/unified/ledger";

type Names = { nameRo: string; nameRu: string; nameEn: string };

export interface PuzzleSeedRow extends Names {
  sku: string;
  /** Supplier article, matched by imports. */
  supplierCode: string | null;
  blankWidthCm: number;
  blankHeightCm: number;
  bleedMm: number;
  sellPrice: number;
  /** With VAT; null = not known. */
  purchaseCost: number | null;
  /** On the shelf on 15.12.2026. */
  onShelf: number;
  /** Will be published on anvi.md later (with a photo, through «Показывать на сайте»). */
  forShop: boolean;
  /** Sublimation paper it prints on (A3 unless its file is larger). */
  sheet: FlatSheetFormat;
  note: string;
}

export const PUZZLES: readonly PuzzleSeedRow[] = [
  {
    sku: "PUZZLE-PROMO-A3-300",
    sheet: "a3",
    supplierCode: "SB-PZ29-40",
    blankWidthCm: 29,
    blankHeightCm: 40.5,
    bleedMm: 3,
    sellPrice: 220,
    purchaseCost: 40,
    onShelf: 7,
    forShop: true,
    note: "PROMO STOCK «SB-PZ29-40», 300 деталей. Покупаем дальше.",
    nameRo: "Puzzle A3 29 × 40,5 cm, 300 piese",
    nameRu: "Пазл A3 29 × 40,5 см, 300 деталей",
    nameEn: "Puzzle A3 29 × 40.5 cm, 300 pieces",
  },
  {
    sku: "PUZZLE-A3-42X30",
    sheet: "a3plus",
    supplierCode: null,
    blankWidthCm: 42,
    blankHeightCm: 30,
    bleedMm: 5,
    sellPrice: 220,
    purchaseCost: null,
    onShelf: 2,
    forShop: false,
    note: "Старый остаток, поставщик неизвестен. Только для студии и дилеров; выключить карточку, когда закончится.",
    nameRo: "Puzzle A3 42 × 30 cm",
    nameRu: "Пазл A3 42 × 30 см",
    nameEn: "Puzzle A3 42 × 30 cm",
  },
  {
    sku: "PUZZLE-INPRINT-A4",
    sheet: "a3",
    supplierCode: null,
    blankWidthCm: 29.7,
    blankHeightCm: 21,
    bleedMm: 5,
    sellPrice: 120,
    purchaseCost: 32,
    onShelf: 10,
    forShop: false,
    note: "Старый остаток INPRINT-COM «A4 Jigsaw Puzzle». Только для студии и дилеров; выключить карточку, когда закончится.",
    nameRo: "Puzzle A4 29,7 × 21 cm",
    nameRu: "Пазл A4 29,7 × 21 см",
    nameEn: "Puzzle A4 29.7 × 21 cm",
  },
  {
    sku: "PUZZLE-MAGNET-185X275",
    sheet: "a3",
    supplierCode: null,
    blankWidthCm: 18.5,
    blankHeightCm: 27.5,
    bleedMm: 5,
    sellPrice: 170,
    purchaseCost: null,
    onShelf: 3,
    forShop: true,
    note: "Магнитный пазл, 126 деталей. Продаётся и на anvi.md (формат товара «Пазл с вашим фото»).",
    nameRo: "Puzzle magnetic 18,5 × 27,5 cm",
    nameRu: "Пазл магнитный 18,5 × 27,5 см",
    nameEn: "Magnetic puzzle 18.5 × 27.5 cm",
  },
  {
    sku: "PUZZLE-MAGNET-A3-277X307",
    sheet: "a3",
    supplierCode: null,
    blankWidthCm: 27.7,
    blankHeightCm: 30.7,
    bleedMm: 5,
    sellPrice: 250,
    purchaseCost: null,
    onShelf: 6,
    forShop: false,
    note: "Старый остаток. Только для студии и дилеров; выключить карточку, когда закончится.",
    nameRo: "Puzzle magnetic A3 27,7 × 30,7 cm",
    nameRu: "Пазл магнитный A3 27,7 × 30,7 см",
    nameEn: "Magnetic puzzle A3 27.7 × 30.7 cm",
  },
  {
    sku: "PUZZLE-HEART-24X20",
    sheet: "a3",
    supplierCode: null,
    blankWidthCm: 24,
    blankHeightCm: 20,
    bleedMm: 3,
    sellPrice: 130,
    purchaseCost: null,
    onShelf: 0,
    forShop: true,
    note: "Пазл-сердце 24 × 20 см, 52 детали (PROMO, проформа 15724). Два на листе A3. Продаётся и на anvi.md.",
    nameRo: "Puzzle inimă 24 × 20 cm, 52 piese",
    nameRu: "Пазл сердце 24 × 20 см, 52 детали",
    nameEn: "Heart puzzle 24 × 20 cm, 52 pieces",
  },
];

/** «15.12.2026» in Chișinău. */
export function chisinauDateLabel(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Chisinau", day: "2-digit", month: "2-digit", year: "numeric" }).format(now);
}

export const OPENING_NOTE_PREFIX = "Начальный остаток";

export function puzzleAttributes(row: PuzzleSeedRow): Prisma.InputJsonObject {
  const file = printFileSizeCm({ widthCm: row.blankWidthCm, heightCm: row.blankHeightCm }, row.bleedMm);
  return {
    [UV_PRINT_WIDTH_KEY]: file.widthCm,
    [UV_PRINT_HEIGHT_KEY]: file.heightCm,
    [FLAT_SHEET_ATTR.blankWidth]: row.blankWidthCm,
    [FLAT_SHEET_ATTR.blankHeight]: row.blankHeightCm,
    [FLAT_SHEET_ATTR.bleedMm]: row.bleedMm,
    [FLAT_SHEET_ATTR.sheet]: row.sheet,
  };
}

class DryRun extends Error {}

/** Creates what is missing; returns the lines it printed. Throws `DryRun` at the end of a dry run (rolls back). */
export async function seedPuzzles(prisma: PrismaClient, apply: boolean, now: Date = new Date()): Promise<string[]> {
  const log: string[] = [];
  const note = `${OPENING_NOTE_PREFIX} ${chisinauDateLabel(now)}`;
  try {
    await prisma.$transaction(
      async (tx) => {
        const category = await tx.stockCategory.findUnique({ where: { code: PUZZLES_CATEGORY_CODE } });
        if (!category) throw new Error(`Category «${PUZZLES_CATEGORY_CODE}» is missing: it comes with the migrations`);
        if (category.unit !== "pcs" || !category.printMethods.includes(SUBLIMATION_PRINT_METHOD)) {
          throw new Error(`Category «${PUZZLES_CATEGORY_CODE}» exists with other settings (unit / print methods): fix it first`);
        }
        log.push(`= exists  category ${category.code} «${category.nameRu}»`);

        for (const [i, row] of PUZZLES.entries()) {
          const existing = await tx.stockVariant.findUnique({ where: { sku: row.sku }, select: { id: true } });
          if (existing) {
            log.push(`= exists  ${row.sku} — left as it is (stock untouched)`);
            continue;
          }
          const attrs = puzzleAttributes(row);
          const item = await tx.stockItem.create({
            data: {
              categoryId: category.id,
              sku: row.sku,
              nameRo: row.nameRo,
              nameRu: row.nameRu,
              nameEn: row.nameEn,
              attributes: attrs,
              isSellable: row.forShop,
              sortOrder: i,
              internalNotes: row.note,
              variants: {
                create: {
                  sku: row.sku,
                  sellPrice: row.sellPrice,
                  ...(row.purchaseCost != null ? { purchaseCost: row.purchaseCost } : {}),
                  ...(row.supplierCode ? { supplierCode: row.supplierCode } : {}),
                },
              },
            },
            select: { variants: { select: { id: true } } },
          });
          const variantId: string = item.variants[0]!.id;
          const fits: number = puzzleSheetCapacity(stockItemPrintArea(attrs)!, row.sheet);
          if (fits < 1) log.push(`! warning  ${row.sku}: its file does not fit a ${FLAT_SHEET_SIZES[row.sheet].label} sheet even once`);
          log.push(
            `+ create  ${row.sku} «${row.nameRu}», ${row.sellPrice} lei, file ${String(attrs[UV_PRINT_WIDTH_KEY])} × ${String(attrs[UV_PRINT_HEIGHT_KEY])} cm (bleed ${row.bleedMm} mm), sheet ${FLAT_SHEET_SIZES[row.sheet].label}, cost hint ${row.purchaseCost ?? "—"}, dealer price empty${row.forShop ? "" : ", staff and dealers only"}`,
          );
          const already = await tx.stockMovement.count({
            where: { variantId, note: { startsWith: OPENING_NOTE_PREFIX } },
          });
          if (already > 0) {
            log.push(`= exists  opening stock of ${row.sku}`);
            continue;
          }
          await adjustToActual(tx, { variantId, actualQuantity: row.onShelf, note, createdById: null });
          log.push(`+ stock   ${row.sku}: ${row.onShelf} pcs («${note}»)`);
        }

        const own: string[] = PUZZLES.map((p) => p.sku);
        const others = await tx.stockItem.findMany({
          where: { categoryId: category.id, isActive: true, sku: { notIn: own } },
          select: { id: true, sku: true, nameRu: true, attributes: true },
        });
        for (const o of others) {
          if (stockItemPrintArea(o.attributes) == null) {
            // An old card without a print size cannot be printed as a puzzle: off (its rows and history stay).
            await tx.stockItem.update({ where: { id: o.id }, data: { isActive: false } });
            log.push(`- switch off  «${o.nameRu}» (${o.sku}): old card without a print size`);
          } else {
            log.push(`! warning  «${o.nameRu}» (${o.sku}) is also active in «Пазлы»: check it is not a duplicate`);
          }
        }
        if (!apply) throw new DryRun();
      },
      { timeout: 60_000 },
    );
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
  }
  return log;
}

async function main(): Promise<void> {
  const apply: boolean = process.argv.includes("--apply");
  // PrismaClient reads `.env`; print where it points before anything else.
  const prisma = new PrismaClient();
  const url = new URL(process.env.DATABASE_URL ?? "");
  console.log(`Database: ${url.host}${url.pathname}`);
  try {
    const log = await seedPuzzles(prisma, apply);
    console.log(log.join("\n"));
    console.log(apply ? "Done." : "Dry run: nothing was written. Add --apply to write.");
  } finally {
    await prisma.$disconnect();
  }
}

// Run only as a script (the integration test imports `seedPuzzles`).
if (process.argv[1] && /seed-puzzles\.ts$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
