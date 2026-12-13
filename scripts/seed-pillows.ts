/**
 * Pillows on the stock: three covers («Подушки») linked to two inserts
 * («Наполнители для подушек»). A pillow in an order takes one cover and one insert.
 *
 *   npx tsx scripts/seed-pillows.ts            # dry run: says what would be created
 *   npx tsx scripts/seed-pillows.ts --apply    # writes
 *
 * Safe to run again: a row whose SKU already exists is left exactly as it is
 * (prices, names and links changed on the card are kept). Stock stays 0 — it
 * comes with the supplier invoices. `purchaseCost` is the supplier price with
 * VAT, only a cost hint until the first receipt. Dealer prices stay empty:
 * dealers' pillows wait for the studio's price («Ждёт цены»).
 */
import { Prisma, PrismaClient } from "@prisma/client";
import { UV_PRINT_HEIGHT_KEY, UV_PRINT_WIDTH_KEY } from "../src/lib/uv/uvConstants";
import { PILLOWS_CATEGORY_CODE, SUBLIMATION_PRINT_METHOD } from "../src/lib/sublimation/sublimationConstants";

const INSERTS_CATEGORY_CODE = "pillow_inserts";

type Names = { nameRo: string; nameRu: string; nameEn: string };

const CATEGORIES: ({ code: string; kind: string; printMethods: string[]; sortOrder: number } & Names)[] = [
  {
    code: PILLOWS_CATEGORY_CODE,
    kind: "product",
    printMethods: [SUBLIMATION_PRINT_METHOD],
    sortOrder: 30,
    nameRo: "Perne",
    nameRu: "Подушки",
    nameEn: "Pillows",
  },
  {
    // Not printed on, so an insert is never offered in orders or on the site.
    code: INSERTS_CATEGORY_CODE,
    kind: "material",
    printMethods: [],
    sortOrder: 35,
    nameRo: "Umpluturi pentru perne",
    nameRu: "Наполнители для подушек",
    nameEn: "Pillow inserts",
  },
];

const INSERTS: ({ sku: string; purchaseCost: number; invoiceName: string } & Names)[] = [
  {
    sku: "PILLOW-INSERT-40",
    purchaseCost: 35,
    invoiceName: "PERNA KARITINDEN fibre 200gr 40x40cm",
    nameRo: "Umplutură pernă 40×40 cm, 200 g",
    nameRu: "Наполнитель подушки 40×40 см, 200 г",
    nameEn: "Pillow insert 40×40 cm, 200 g",
  },
  {
    sku: "PILLOW-INSERT-50",
    purchaseCost: 60,
    invoiceName: "PERNA KARITINDEN fara husa 330g 50x50cm",
    nameRo: "Umplutură pernă 50×50 cm, 330 g",
    nameRu: "Наполнитель подушки 50×50 см, 330 г",
    nameEn: "Pillow insert 50×50 cm, 330 g",
  },
];

const SECOND_SIDE_PRICE = 50;

const COVERS: ({
  sku: string;
  insertSku: string;
  sellPrice: number;
  purchaseCost: number;
  printCm: number;
  invoiceName: string;
} & Names)[] = [
  {
    sku: "PILLOW-SATIN-40",
    insertSku: "PILLOW-INSERT-40",
    sellPrice: 280,
    purchaseCost: 50,
    printCm: 27,
    invoiceName: "Fata de perna alba pentru sublimare 40*40cm",
    nameRo: "Pernă satin 40×40 cm",
    nameRu: "Подушка сатин 40×40 см",
    nameEn: "Satin pillow 40×40 cm",
  },
  {
    sku: "PILLOW-LINEN-43",
    insertSku: "PILLOW-INSERT-50",
    sellPrice: 320,
    purchaseCost: 67,
    printCm: 29,
    invoiceName: "SB-PC40-40LN/Fata de Pernă Decorativă p.u Sublimare din In/ 43 cm x 43 cm",
    nameRo: "Pernă in 43×43 cm",
    nameRu: "Подушка лён 43×43 см",
    nameEn: "Linen pillow 43×43 cm",
  },
  {
    sku: "PILLOW-SEQUIN-40",
    insertSku: "PILLOW-INSERT-40",
    sellPrice: 380,
    purchaseCost: 95,
    printCm: 27,
    invoiceName: 'Fata de perna cu paiete "Reversible Magic" pentru sublimare 40*40cm',
    nameRo: "Pernă cu paiete 40×40 cm",
    nameRu: "Подушка с пайетками 40×40 см",
    nameEn: "Sequin pillow 40×40 cm",
  },
];

class DryRun extends Error {}

async function main(): Promise<void> {
  const apply: boolean = process.argv.includes("--apply");
  // PrismaClient reads `.env`; print where it points before anything else.
  const prisma = new PrismaClient();
  const url = new URL(process.env.DATABASE_URL ?? "");
  console.log(`Database: ${url.host}${url.pathname}`);
  const log: string[] = [];
  const say = (what: "create" | "exists", text: string): void => {
    log.push(`${what === "create" ? "+ create" : "= exists"}  ${text}`);
  };
  try {
    await prisma.$transaction(async (tx) => {
      const categoryId = new Map<string, string>();
      for (const c of CATEGORIES) {
        const found = await tx.stockCategory.findUnique({ where: { code: c.code } });
        if (found) {
          const printable: boolean = found.printMethods.includes(SUBLIMATION_PRINT_METHOD);
          if (found.unit !== "pcs" || printable !== c.printMethods.length > 0) {
            throw new Error(`Category «${c.code}» exists with other settings (unit / print methods): fix it first`);
          }
          categoryId.set(c.code, found.id);
          say("exists", `category ${c.code} «${found.nameRu}»`);
        } else {
          categoryId.set(c.code, (await tx.stockCategory.create({ data: { ...c, unit: "pcs" } })).id);
          say("create", `category ${c.code} «${c.nameRu}»`);
        }
      }

      const create = async (
        category: string,
        row: { sku: string; invoiceName: string; purchaseCost: number } & Names,
        sortOrder: number,
        attributes: Prisma.InputJsonObject,
        variant: Partial<Prisma.StockVariantUncheckedCreateWithoutItemInput>,
      ): Promise<string> => {
        const existing = await tx.stockVariant.findUnique({ where: { sku: row.sku }, select: { id: true } });
        if (existing) {
          say("exists", `${row.sku} — left as it is`);
          return existing.id;
        }
        const item = await tx.stockItem.create({
          data: {
            categoryId: categoryId.get(category)!,
            sku: row.sku,
            nameRo: row.nameRo,
            nameRu: row.nameRu,
            nameEn: row.nameEn,
            attributes,
            sortOrder,
            internalNotes: `В накладной: ${row.invoiceName}`,
            variants: { create: { sku: row.sku, purchaseCost: row.purchaseCost, ...variant } },
          },
          select: { variants: { select: { id: true } } },
        });
        return item.variants[0]!.id;
      };

      const insertId = new Map<string, string>();
      for (const [i, row] of INSERTS.entries()) {
        const before: number = log.length;
        insertId.set(row.sku, await create(INSERTS_CATEGORY_CODE, row, i, {}, {}));
        if (log.length === before) say("create", `${row.sku} «${row.nameRu}», cost hint ${row.purchaseCost}`);
      }
      for (const [i, row] of COVERS.entries()) {
        const before: number = log.length;
        await create(
          PILLOWS_CATEGORY_CODE,
          row,
          i,
          { [UV_PRINT_WIDTH_KEY]: row.printCm, [UV_PRINT_HEIGHT_KEY]: row.printCm },
          {
            sellPrice: row.sellPrice,
            componentVariantId: insertId.get(row.insertSku)!,
            componentQuantity: 1,
            secondSidePrice: SECOND_SIDE_PRICE,
          },
        );
        if (log.length === before) {
          say(
            "create",
            `${row.sku} «${row.nameRu}», ${row.sellPrice} lei, second side +${SECOND_SIDE_PRICE}, print ${row.printCm}×${row.printCm} cm, cost hint ${row.purchaseCost}, takes 1 × ${row.insertSku}`,
          );
        }
      }
      const own: string[] = COVERS.map((c) => c.sku);
      const others = await tx.stockItem.findMany({
        where: { categoryId: categoryId.get(PILLOWS_CATEGORY_CODE)!, isActive: true, sku: { notIn: own } },
        select: { sku: true, nameRu: true },
      });
      for (const o of others) {
        log.push(`! warning  «${o.nameRu}» (${o.sku}) is also active in «Подушки»: it has no insert, disable it if it is the old card`);
      }
      if (!apply) throw new DryRun();
    });
  } catch (e) {
    if (!(e instanceof DryRun)) throw e;
  } finally {
    await prisma.$disconnect();
  }
  console.log(log.join("\n"));
  console.log(apply ? "Done." : "Dry run: nothing was written. Add --apply to write.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
