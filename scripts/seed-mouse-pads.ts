/**
 * Mouse pads on the stock: one card in «Коврики для мыши» (category
 * `mouse_pads` of the migrations, sublimation). The pad is 23,5 × 19,5 cm, its
 * print file 24 × 20 cm (2,5 mm bleed on every side), kept as the item's print
 * size; the pad size, the bleed and the sheet (A4, changed on the card) are in
 * the attributes (`src/lib/sublimation/flatSheet.ts`).
 *
 *   npx tsx scripts/seed-mouse-pads.ts                                   # dry run: says what would be done
 *   npx tsx scripts/seed-mouse-pads.ts --price <lei> --count <pcs> [--dealer-price <lei>] --apply
 *
 * The sale price and the count on the shelf are the owner's: `--apply` refuses
 * to run without them. Without `--dealer-price` the dealer price stays empty
 * and a dealer's pad waits for the studio's price.
 *
 * Safe to run again: a card whose SKU already exists is left exactly as it is
 * (its prices, sheet and stock too, whatever the arguments say). A new card
 * gets the count as one opening stocktake movement («Инвентаризация»), dated
 * today with the note «Начальный остаток <date>». `purchaseCost` is the
 * supplier price with VAT, only a cost hint until the first receipt. The card
 * is not shown on anvi.md.
 */
import { Prisma, PrismaClient } from "@prisma/client";
import { UV_PRINT_HEIGHT_KEY, UV_PRINT_WIDTH_KEY } from "../src/lib/uv/uvConstants";
import { MOUSE_PADS_CATEGORY_CODE, SUBLIMATION_PRINT_METHOD } from "../src/lib/sublimation/sublimationConstants";
import { FLAT_SHEET_ATTR, FLAT_SHEET_SIZES, printFileSizeCm, type FlatSheetFormat } from "../src/lib/sublimation/flatSheet";
import { puzzleSheetCapacity } from "../src/lib/puzzle/puzzleSheet";
import { adjustToActual } from "../src/lib/stock/unified/ledger";

export const MOUSE_PAD = {
  sku: "MOUSEPAD-235X195",
  /** PROMO STOCK article, matched by imports. */
  supplierCode: "SB-MP23-195-05",
  padCm: { widthCm: 23.5, heightCm: 19.5 },
  bleedMm: 2.5,
  /** Not confirmed by the owner yet: one pad on A4; A3 (two) is chosen on the card. */
  sheet: "a4" as FlatSheetFormat,
  /** With VAT. */
  purchaseCost: 17,
  nameRo: "Mousepad 23,5 × 19,5 cm",
  nameRu: "Коврик для мыши 23,5 × 19,5 см",
  nameEn: "Mouse pad 23.5 × 19.5 cm",
  note: "PROMO STOCK «SB-MP23-195-05», 17 лей с НДС. Раньше такой же размер: INPRINT SBL002873. Файл для печати 24 × 20 см.",
} as const;

export function mousePadAttributes(): Prisma.InputJsonObject {
  const file = printFileSizeCm(MOUSE_PAD.padCm, MOUSE_PAD.bleedMm);
  return {
    [UV_PRINT_WIDTH_KEY]: file.widthCm,
    [UV_PRINT_HEIGHT_KEY]: file.heightCm,
    [FLAT_SHEET_ATTR.blankWidth]: MOUSE_PAD.padCm.widthCm,
    [FLAT_SHEET_ATTR.blankHeight]: MOUSE_PAD.padCm.heightCm,
    [FLAT_SHEET_ATTR.bleedMm]: MOUSE_PAD.bleedMm,
    [FLAT_SHEET_ATTR.sheet]: MOUSE_PAD.sheet,
  };
}

/** What only the owner knows; null = not given. */
export interface MousePadSeedInput {
  sellPrice: number | null;
  dealerPrice: number | null;
  onShelf: number | null;
}

const VALUE_FLAGS = { "--price": "sellPrice", "--dealer-price": "dealerPrice", "--count": "onShelf" } as const;

/** Reads the command line; an unknown or unreadable argument is an error, never skipped. */
export function parseMousePadArgs(argv: readonly string[]): MousePadSeedInput & { apply: boolean } {
  const out: MousePadSeedInput & { apply: boolean } = { sellPrice: null, dealerPrice: null, onShelf: null, apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg: string = argv[i]!;
    if (arg === "--apply") {
      out.apply = true;
      continue;
    }
    if (!(arg in VALUE_FLAGS)) throw new Error(`Unknown argument «${arg}»`);
    const flag = arg as keyof typeof VALUE_FLAGS;
    const raw: string = argv[(i += 1)] ?? "";
    const n: number = /^\d+([.,]\d{1,2})?$/.test(raw) ? Number(raw.replace(",", ".")) : NaN;
    const ok: boolean = flag === "--count" ? Number.isInteger(n) : n > 0;
    if (!ok) throw new Error(`${flag} needs ${flag === "--count" ? "a whole number of pieces" : "a price in lei above 0"}, got «${raw}»`);
    out[VALUE_FLAGS[flag]] = n;
  }
  return out;
}

/** «15.12.2026» in Chișinău. */
function chisinauDateLabel(now: Date): string {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Chisinau", day: "2-digit", month: "2-digit", year: "numeric" }).format(now);
}

class DryRun extends Error {}

/** Creates the card when it is missing; returns the lines it printed. A dry run rolls everything back. */
export async function seedMousePads(
  prisma: PrismaClient,
  apply: boolean,
  input: MousePadSeedInput,
  now: Date = new Date(),
): Promise<string[]> {
  const { sellPrice, dealerPrice, onShelf } = input;
  if (apply && (sellPrice == null || onShelf == null)) {
    throw new Error("--apply needs the sale price and the count on the shelf: --price <lei> --count <pcs>");
  }
  const log: string[] = [];
  const note = `Начальный остаток ${chisinauDateLabel(now)}`;
  try {
    await prisma.$transaction(
      async (tx) => {
        const category = await tx.stockCategory.findUnique({ where: { code: MOUSE_PADS_CATEGORY_CODE } });
        if (!category) throw new Error(`Category «${MOUSE_PADS_CATEGORY_CODE}» is missing: it comes with the migrations`);
        if (category.unit !== "pcs" || !category.printMethods.includes(SUBLIMATION_PRINT_METHOD)) {
          throw new Error(`Category «${MOUSE_PADS_CATEGORY_CODE}» exists with other settings (unit / print methods): fix it first`);
        }
        log.push(`= exists  category ${category.code} «${category.nameRu}»`);

        const others = await tx.stockItem.findMany({
          where: { categoryId: category.id, isActive: true, sku: { not: MOUSE_PAD.sku } },
          select: { sku: true, nameRu: true },
        });
        for (const o of others) log.push(`! warning  «${o.nameRu}» (${o.sku}) is also active in the category: check it is not a duplicate`);

        const existing = await tx.stockVariant.findUnique({ where: { sku: MOUSE_PAD.sku }, select: { id: true } });
        if (existing) {
          log.push(`= exists  ${MOUSE_PAD.sku} — left as it is (prices and stock untouched)`);
        } else {
          const attrs = mousePadAttributes();
          const item = await tx.stockItem.create({
            data: {
              categoryId: category.id,
              sku: MOUSE_PAD.sku,
              nameRo: MOUSE_PAD.nameRo,
              nameRu: MOUSE_PAD.nameRu,
              nameEn: MOUSE_PAD.nameEn,
              attributes: attrs,
              isSellable: false,
              internalNotes: MOUSE_PAD.note,
              variants: {
                create: {
                  sku: MOUSE_PAD.sku,
                  ...(sellPrice != null ? { sellPrice } : {}),
                  ...(dealerPrice != null ? { dealerPrice } : {}),
                  purchaseCost: MOUSE_PAD.purchaseCost,
                  supplierCode: MOUSE_PAD.supplierCode,
                },
              },
            },
            select: { variants: { select: { id: true } } },
          });
          const file = printFileSizeCm(MOUSE_PAD.padCm, MOUSE_PAD.bleedMm);
          log.push(
            `+ create  ${MOUSE_PAD.sku} «${MOUSE_PAD.nameRu}», ${sellPrice != null ? `${sellPrice} lei` : "sale price NOT GIVEN (--price)"}, dealer ${dealerPrice != null ? `${dealerPrice} lei` : "price empty"}, cost hint ${MOUSE_PAD.purchaseCost}, file ${file.widthCm} × ${file.heightCm} cm (bleed ${MOUSE_PAD.bleedMm} mm), ${puzzleSheetCapacity(file, MOUSE_PAD.sheet)} per ${FLAT_SHEET_SIZES[MOUSE_PAD.sheet].label}, not on the site`,
          );
          if (onShelf == null) log.push(`! stock   ${MOUSE_PAD.sku}: count NOT GIVEN (--count)`);
          else {
            await adjustToActual(tx, { variantId: item.variants[0]!.id, actualQuantity: onShelf, note, createdById: null });
            log.push(`+ stock   ${MOUSE_PAD.sku}: ${onShelf} pcs («${note}»)`);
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
  const { apply, ...input } = parseMousePadArgs(process.argv.slice(2));
  // PrismaClient reads `.env`; print where it points before anything else.
  const prisma = new PrismaClient();
  const url = new URL(process.env.DATABASE_URL ?? "");
  console.log(`Database: ${url.host}${url.pathname}`);
  try {
    const log = await seedMousePads(prisma, apply, input);
    console.log(log.join("\n"));
    console.log(apply ? "Done." : "Dry run: nothing was written. Add --apply to write.");
  } finally {
    await prisma.$disconnect();
  }
}

// Run only as a script (the integration test imports `seedMousePads`).
if (process.argv[1] && /seed-mouse-pads\.ts$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
