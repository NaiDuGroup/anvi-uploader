/**
 * «Термосы» as a stock category and the VALRIDI thermoses on stock
 * (owner 2026-12-12: 220 lei retail, 170 dealer, print included; only white ones
 * were bought; the usual layout is 17 × 2.5 cm; LUNPRIM thermoses are finished).
 *
 * Steps (none named = category + item + lines):
 *   --category            category `thermoses` (pcs, UV)
 *   --item                the white VALRIDI thermos, 17 × 2.5 cm (changeable per order), 1 white layer
 *   --lines[=EBO…,EBP…]   posts the e-Factura lines (45 pcs at 100 lei incl. VAT each), all or the named invoices
 * Off unless named, never part of the default:
 *   --count=<n>           sets the VALRIDI balance to the counted quantity
 *   --lunprim=<n>         LP-TERMOS-500: balance n (0 = finished), category `thermoses`, 17 × 2.5 cm, 220 / 170
 * Rollback (each alone; also a dry run without --apply):
 *   --undo                takes back --count and the posted lines, hides the item and the category
 *   --undo-lunprim        puts LP-TERMOS-500 back as it was on prod on 2026-12-12
 *
 * Dry run by default: the connection itself is opened read-only. --apply writes
 * through the app's own functions (`postPurchaseLine`, the stock ledger). Safe to
 * run again: finished steps are skipped, a count is applied once. Anything that
 * differs from the invoices as read on 2026-12-12 stops the run before a write.
 *
 * Database: DATABASE_URL from .env; --db-env=<file> [--db-key=<NAME>] for
 * another one (not `--env-file`: node takes that flag itself). A host that is not local needs --prod as well to --apply.
 */
import { readFileSync } from "node:fs";
import { config, parse } from "dotenv";
import type { Prisma } from "@prisma/client";

const CATEGORY = {
  code: "thermoses",
  kind: "product",
  nameRu: "Термосы",
  nameRo: "Termosuri",
  nameEn: "Thermoses",
  unit: "pcs",
  printMethods: ["uv"],
} as const;

const PRINT_ATTRIBUTES = {
  printWidthCm: 17,
  printHeightCm: 2.5,
  printSizeEditable: true,
  uvWhiteLayers: 1,
  uvVarnish: false,
  uvPrimer: false,
} as const;
const SELL_PRICE = 220;
const DEALER_PRICE = 170;

const ITEM = {
  sku: "VR-TERMOS-TEMP",
  nameRu: "Термос с индикатором температуры",
  nameRo: "Termos cu indicator de temperatură",
  nameEn: "Thermos with temperature indicator",
  internalNotes: "Поставщик VALRIDI-COM, в простой белой коробке. LUNPRIM (CALIPSO) похож, но в синей коробке с рисунками.",
} as const;
const VARIANT_SKU = "VR-TERMOS-TEMP-WHITE";

const VALRIDI_IDNO = "1006600019872";
const LINE_NAME = "Termos cu indicator de temperatura";
const LINES: readonly { invoice: string; lineId: string; quantity: number; totalMdl: number }[] = [
  { invoice: "EBO000883651", lineId: "ddec9827-6541-464b-b94d-708e94a6d9cd", quantity: 45, totalMdl: 4500 },
  { invoice: "EBP000014348", lineId: "70fb4c39-7252-464a-8206-9aef9e5927fc", quantity: 45, totalMdl: 4500 },
];

const LUNPRIM_SKU = "LP-TERMOS-500";
/** Finished thermoses go after the ones in stock in the item picker. */
const LUNPRIM_SORT_ORDER = 10;
/** LP-TERMOS-500 on prod on 2026-12-12, for --undo-lunprim. */
const LUNPRIM_BEFORE = { categoryCode: "bottles", sellPrice: 249, dealerPrice: 155, sortOrder: 0 } as const;

/** Marks this script's adjustments: a count is applied once and can be taken back. */
const COUNT_TAG = "[valridi-thermos count]";
const LUNPRIM_TAG = "[valridi-thermos lunprim]";
const UNDO_TAG = "[undone]";

type Options = {
  apply: boolean;
  prod: boolean;
  envFile: string | null;
  envKey: string;
  category: boolean;
  item: boolean;
  invoices: string[] | null;
  count: number | null;
  lunprim: number | null;
  undo: boolean;
  undoLunprim: boolean;
};

function pieces(flag: string, value: string): number {
  if (!/^\d{1,4}$/.test(value)) throw new Error(`${flag} needs a whole number of pieces, e.g. ${flag}=50`);
  return Number(value);
}

function parseOptions(argv: readonly string[]): Options {
  const o: Options = {
    apply: false, prod: false, envFile: null, envKey: "DATABASE_URL", category: false, item: false,
    invoices: null, count: null, lunprim: null, undo: false, undoLunprim: false,
  };
  for (const arg of argv) {
    const eq: number = arg.indexOf("=");
    const name: string = eq < 0 ? arg : arg.slice(0, eq);
    const value: string | null = eq < 0 ? null : arg.slice(eq + 1);
    if (name === "--count" || name === "--lunprim") {
      o[name === "--count" ? "count" : "lunprim"] = pieces(name, value ?? "");
    } else if (name === "--db-env" && value) o.envFile = value;
    else if (name === "--db-key" && value) o.envKey = value;
    else if (name === "--lines") {
      o.invoices = value === null ? LINES.map((l) => l.invoice) : value.split(",").map((x) => x.trim());
      const unknown: string[] = o.invoices.filter((i) => !LINES.some((l) => l.invoice === i));
      if (unknown.length > 0) throw new Error(`Unknown invoice(s): ${unknown.join(", ")}`);
    } else if (value !== null) throw new Error(`Unknown option: ${arg}`);
    else if (name === "--apply") o.apply = true;
    else if (name === "--prod") o.prod = true;
    else if (name === "--category") o.category = true;
    else if (name === "--item") o.item = true;
    else if (name === "--undo") o.undo = true;
    else if (name === "--undo-lunprim") o.undoLunprim = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  const forward: boolean = o.category || o.item || o.invoices !== null || o.count !== null || o.lunprim !== null;
  if ((o.undo || o.undoLunprim) && forward) throw new Error("--undo / --undo-lunprim cannot be mixed with other steps");
  if (!forward && !o.undo && !o.undoLunprim) {
    o.category = true;
    o.item = true;
    o.invoices = LINES.map((l) => l.invoice);
  }
  return o;
}

/** Sets DATABASE_URL: the direct host (no pooler), read-only unless --apply. */
function connect(o: Options): string {
  config({ path: ".env", quiet: true });
  const raw: string | undefined = o.envFile ? parse(readFileSync(o.envFile))[o.envKey] : process.env[o.envKey];
  if (!raw) throw new Error(`${o.envKey} is not set`);
  const url = new URL(raw);
  url.hostname = url.hostname.replace("-pooler", "");
  url.searchParams.delete("pgbouncer");
  if (!o.apply) url.searchParams.set("options", "-c default_transaction_read_only=on");
  const local: boolean = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (o.apply && !local && !o.prod) throw new Error(`${url.hostname} is not local: add --prod to write to it`);
  process.env.DATABASE_URL = url.toString();
  process.env.DIRECT_DATABASE_URL = url.toString();
  return `${url.hostname}${url.pathname}`;
}

async function main(): Promise<void> {
  const o: Options = parseOptions(process.argv.slice(2));
  const host: string = connect(o);
  const { prisma } = await import("../src/lib/prisma");
  const { postPurchaseLine, unpostPurchaseLine } = await import("../src/lib/purchasing/postPurchaseLine");
  const { invoiceLineReceiptCost } = await import("../src/lib/purchasing/purchaseCostBasis");
  const { PurchaseLineStatus, StockTargetKind } = await import("../src/lib/purchasing/types");
  const { adjustToActual } = await import("../src/lib/stock/unified/ledger");
  const { stockCategoryCreateSchema, stockItemCreateSchema } = await import("../src/lib/stock/unified/schemas");
  const { variantCreateData, variantUpdateData } = await import("../src/lib/stock/unified/variantWrite");
  const { StockMovementKind, StockUnit } = await import("../src/lib/stock/unified/kinds");

  const say = (mark: string, text: string): void => console.log(`  ${mark} ${text}`);
  /** «+» written, «~» would be written, «=» nothing to do. */
  const todo: string = o.apply ? "+" : "~";

  const [{ ro }] = await prisma.$queryRaw<{ ro: string }[]>`select current_setting('transaction_read_only') as ro`;
  if (!o.apply && ro !== "on") throw new Error("Dry run, but the connection is not read-only — stopped");
  console.log(`Database: ${host} — ${o.apply ? "APPLY" : "dry run (read-only connection); add --apply to write"}`);

  const variantBySku = (sku: string) =>
    prisma.stockVariant.findUnique({
      where: { sku },
      include: { item: { include: { category: { select: { code: true } } } } },
    });
  type Variant = NonNullable<Awaited<ReturnType<typeof variantBySku>>>;
  const describe = (v: Variant | null): string =>
    v
      ? `${v.sku}: ${Number(v.stockQuantity)} pcs, avg cost ${v.avgCost ?? "—"}, ${v.sellPrice ?? "—"} / ${v.dealerPrice ?? "—"} lei, ` +
        `category ${v.item.category.code}${v.item.isActive ? "" : ", hidden"}, attributes ${JSON.stringify(v.item.attributes)}`
      : "—";
  const report = async (title: string): Promise<void> => {
    const cat = await prisma.stockCategory.findUnique({ where: { code: CATEGORY.code } });
    console.log(`\n${title}`);
    say(" ", `category ${CATEGORY.code}: ${cat ? `«${cat.nameRu}», ${cat.isActive ? "active" : "hidden"}` : "—"}`);
    say(" ", `VALRIDI ${describe(await variantBySku(VARIANT_SKU))}`);
    say(" ", `LUNPRIM ${describe(await variantBySku(LUNPRIM_SKU))}`);
    for (const l of LINES) {
      const row = await prisma.purchaseInvoiceLine.findUnique({ where: { id: l.lineId }, include: { invoice: true } });
      say(" ", `${l.invoice}: line ${row?.status ?? "not found"}, invoice ${row?.invoice.status ?? "—"}`);
    }
  };

  /** This script's live adjustment of a variant (by its note tag). */
  const tagged = (variantId: string, tag: string) =>
    prisma.stockMovement.findFirst({
      where: { variantId, kind: StockMovementKind.InventoryAdjustment, note: { startsWith: tag } },
      orderBy: { createdAt: "desc" },
    });

  async function setBalance(v: Variant, quantity: number, tag: string, note: string): Promise<void> {
    const done = await tagged(v.id, tag);
    const now: number = Number(v.stockQuantity);
    if (done) {
      say("=", `count already applied ${done.createdAt.toISOString().slice(0, 16)} (${Number(done.delta)} pcs), balance ${now} — skipped`);
      return;
    }
    if (now === quantity) return say("=", `balance is already ${quantity}`);
    say(todo, `balance ${now} → ${quantity} (${quantity > now ? "+" : ""}${quantity - now}), note «${note}»`);
    if (o.apply) {
      await prisma.$transaction((tx) =>
        adjustToActual(tx, { variantId: v.id, actualQuantity: quantity, note: `${tag} ${note}`, createdById: null }),
      );
    }
  }

  async function undoBalance(v: Variant, tag: string): Promise<void> {
    const m = await tagged(v.id, tag);
    if (!m) return say("=", `${v.sku}: no count to take back`);
    const back: number = Number(v.stockQuantity) - Number(m.delta);
    say(todo, `${v.sku}: balance ${Number(v.stockQuantity)} → ${back} (count of ${-Number(m.delta)} taken back)`);
    if (back < 0) throw new Error(`${v.sku}: the balance would go below zero — correct it in «Инвентаризация»`);
    if (!o.apply) return;
    await prisma.$transaction(async (tx) => {
      await adjustToActual(tx, { variantId: v.id, actualQuantity: back, note: `Отмена: ${m.note ?? ""}`, createdById: null });
      // Free the tag, so the count can be applied again later.
      await tx.stockMovement.update({ where: { id: m.id }, data: { note: `${UNDO_TAG} ${m.note ?? ""}` } });
    });
  }

  async function ensureCategory(): Promise<string | null> {
    const cur = await prisma.stockCategory.findUnique({ where: { code: CATEGORY.code } });
    if (cur) {
      if (cur.unit !== CATEGORY.unit || !cur.printMethods.includes("uv")) {
        throw new Error(`Category ${CATEGORY.code} exists with other settings (unit ${cur.unit}, ${cur.printMethods.join("+") || "no"} print)`);
      }
      if (cur.isActive) say("=", `category ${CATEGORY.code} exists`);
      else {
        say(todo, `category ${CATEGORY.code}: hidden → active`);
        if (o.apply) await prisma.stockCategory.update({ where: { id: cur.id }, data: { isActive: true } });
      }
      return cur.id;
    }
    const bottles = await prisma.stockCategory.findUnique({ where: { code: "bottles" }, select: { sortOrder: true } });
    const body = stockCategoryCreateSchema.parse({ ...CATEGORY, sortOrder: bottles?.sortOrder ?? 4 });
    say(todo, `create category ${body.code} «${body.nameRu} / ${body.nameRo} / ${body.nameEn}», ${body.unit}, print ${body.printMethods?.join("+")}, order ${body.sortOrder}`);
    if (!o.apply) return null;
    return (await prisma.stockCategory.create({ data: { ...body, sortOrder: body.sortOrder ?? 0 } })).id;
  }

  async function ensureItem(): Promise<void> {
    const v = await variantBySku(VARIANT_SKU);
    if (v) {
      if (v.item.sku !== ITEM.sku || v.item.category.code !== CATEGORY.code) throw new Error(`${VARIANT_SKU} belongs to another item`);
      if (v.item.isActive) return say("=", `item ${ITEM.sku} exists`);
      say(todo, `item ${ITEM.sku}: hidden → active`);
      if (o.apply) await prisma.stockItem.update({ where: { id: v.itemId }, data: { isActive: true } });
      return;
    }
    if (await prisma.stockItem.findUnique({ where: { sku: ITEM.sku }, select: { id: true } })) {
      throw new Error(`SKU ${ITEM.sku} is taken by an item without ${VARIANT_SKU}`);
    }
    const category = await prisma.stockCategory.findUnique({ where: { code: CATEGORY.code }, select: { id: true } });
    if (!category && o.apply) throw new Error(`Category ${CATEGORY.code} is missing: run --category first`);
    if (!category && !o.category) throw new Error(`Category ${CATEGORY.code} is missing: add --category`);
    const body = stockItemCreateSchema.parse({
      // The category does not exist yet in a dry run.
      categoryId: category?.id ?? "00000000-0000-4000-8000-000000000000",
      ...ITEM,
      isSellable: false,
      attributes: PRINT_ATTRIBUTES,
      variants: [
        { sku: VARIANT_SKU, options: { color: "белый", colorHex: "#ffffff" }, sellPrice: SELL_PRICE, dealerPrice: DEALER_PRICE },
      ],
    });
    say(todo, `create item ${ITEM.sku} «${ITEM.nameRu} / ${ITEM.nameRo} / ${ITEM.nameEn}»`);
    say(" ", `  variant ${VARIANT_SKU} (белый), ${SELL_PRICE} / ${DEALER_PRICE} lei, print 17 × 2.5 cm (changeable), 1 white layer, no varnish, no primer`);
    if (!o.apply) return;
    const { categoryId, variants, priceTiers: _tiers, attributes, ...fields } = body;
    void _tiers;
    await prisma.stockItem.create({
      data: {
        ...fields,
        description: undefined,
        categoryId,
        attributes: attributes as Prisma.InputJsonObject,
        variants: { create: variants.map((x, i) => variantCreateData(x, StockUnit.Pieces, i)) },
      },
    });
  }

  type CheckedLine = { invoice: string; lineId: string; posted: boolean };

  /** Every named line exactly as on 2026-12-12, or already posted to our item; anything else throws. */
  async function checkLines(invoices: readonly string[], variantId: string | null): Promise<CheckedLine[]> {
    const settings = await prisma.accountingSettings.findFirst({ select: { purchaseCostsIncludeVat: true } });
    if (settings?.purchaseCostsIncludeVat !== true) throw new Error("Purchase costs are not kept with VAT: 100 lei per piece would be wrong");
    const out: CheckedLine[] = [];
    for (const spec of LINES.filter((l) => invoices.includes(l.invoice))) {
      const row = await prisma.purchaseInvoiceLine.findUnique({ where: { id: spec.lineId }, include: { invoice: true, mapping: true } });
      const bad = (why: string): Error => new Error(`${spec.invoice}: ${why} — stopped, nothing written`);
      if (!row) throw bad("line not found");
      if (`${row.invoice.seria}${row.invoice.number}` !== spec.invoice) throw bad(`line belongs to ${row.invoice.seria}${row.invoice.number}`);
      if (row.invoice.supplierIdno !== VALRIDI_IDNO) throw bad(`supplier ${row.invoice.supplierIdno}`);
      if (row.name.trim() !== LINE_NAME) throw bad(`name «${row.name}»`);
      if (Number(row.quantity) !== spec.quantity) throw bad(`quantity ${row.quantity}, expected ${spec.quantity}`);
      const cost: number = invoiceLineReceiptCost({ totalExVat: Number(row.totalExVat), total: Number(row.total) }, true);
      if (cost !== spec.totalMdl) throw bad(`total ${cost}, expected ${spec.totalMdl}`);
      const ours: boolean = variantId !== null && row.postedKind === StockTargetKind.StockVariant && row.postedTargetId === variantId;
      if (row.status === PurchaseLineStatus.Posted && ours) out.push({ ...spec, posted: true });
      else if (row.status === PurchaseLineStatus.Posted || row.status === PurchaseLineStatus.Ignored) throw bad(`line is already «${row.status}»`);
      else if (row.mapping && row.mapping.targetId !== variantId) throw bad("the supplier rule points at another item");
      else out.push({ ...spec, posted: false });
    }
    return out;
  }

  async function postLines(invoices: readonly string[]): Promise<void> {
    const v = await variantBySku(VARIANT_SKU);
    if (!v && (o.apply || !o.item)) throw new Error(`Item ${VARIANT_SKU} is missing: run --item first`);
    for (const l of await checkLines(invoices, v?.id ?? null)) {
      const spec = LINES.find((x) => x.lineId === l.lineId)!;
      const plan = `${spec.invoice} «${LINE_NAME}» ${spec.quantity} pcs, ${spec.totalMdl} lei incl. VAT (${spec.totalMdl / spec.quantity}/pc)`;
      if (l.posted) {
        say("=", `${plan} — already posted`);
        continue;
      }
      say(todo, `post ${plan}`);
      if (!o.apply || !v) continue;
      await postPurchaseLine({
        lineId: l.lineId,
        kind: StockTargetKind.StockVariant,
        targetId: v.id,
        unitsPerInvoiceUnit: 1,
        createdById: null,
        auto: false,
        costsIncludeVat: true,
      });
    }
  }

  async function finishLunprim(quantity: number): Promise<void> {
    const v = await variantBySku(LUNPRIM_SKU);
    if (!v) throw new Error(`${LUNPRIM_SKU} not found`);
    const category = await prisma.stockCategory.findUnique({ where: { code: CATEGORY.code }, select: { id: true } });
    if (!category && (o.apply || !o.category)) throw new Error(`Category ${CATEGORY.code} is missing: run --category first`);
    await setBalance(v, quantity, LUNPRIM_TAG, quantity === 0 ? "Термосы LUNPRIM закончились (владелец 12.12.2026)" : "Пересчёт термосов LUNPRIM");
    const attributes = { ...(v.item.attributes as Record<string, unknown>), ...PRINT_ATTRIBUTES };
    const same: boolean =
      v.item.category.code === CATEGORY.code &&
      v.item.sortOrder === LUNPRIM_SORT_ORDER &&
      Number(v.sellPrice) === SELL_PRICE &&
      Number(v.dealerPrice) === DEALER_PRICE &&
      Object.entries(PRINT_ATTRIBUTES).every(([k, x]) => (v.item.attributes as Record<string, unknown>)[k] === x);
    if (same) return say("=", `${LUNPRIM_SKU}: category, prices and print size are set`);
    say(todo, `${LUNPRIM_SKU}: category ${v.item.category.code} → ${CATEGORY.code}, prices ${v.sellPrice} / ${v.dealerPrice} → ${SELL_PRICE} / ${DEALER_PRICE}, print 17 × 2.5 cm, after the others in the picker`);
    if (!o.apply || !category) return;
    await prisma.$transaction([
      prisma.stockItem.update({ where: { id: v.itemId }, data: { categoryId: category.id, sortOrder: LUNPRIM_SORT_ORDER, attributes: attributes as Prisma.InputJsonObject } }),
      prisma.stockVariant.update({
        where: { id: v.id },
        data: variantUpdateData({ sellPrice: SELL_PRICE, dealerPrice: DEALER_PRICE }, StockUnit.Pieces),
      }),
    ]);
  }

  async function undo(): Promise<void> {
    const v = await variantBySku(VARIANT_SKU);
    if (v) {
      // Pieces already taken by orders: refuse before the first write, not half-way.
      const posted = await prisma.purchaseInvoiceLine.count({
        where: { id: { in: LINES.map((l) => l.lineId) }, status: PurchaseLineStatus.Posted, postedTargetId: v.id },
      });
      const free: number = Number(v.stockQuantity) - Number((await tagged(v.id, COUNT_TAG))?.delta ?? 0);
      if (free < posted * LINES[0]!.quantity) {
        throw new Error(`${VARIANT_SKU}: orders already took ${posted * LINES[0]!.quantity - free} pcs — return those lines first; nothing written`);
      }
      await undoBalance(v, COUNT_TAG);
      for (const spec of LINES) {
        const row = await prisma.purchaseInvoiceLine.findUnique({ where: { id: spec.lineId } });
        if (row?.status !== PurchaseLineStatus.Posted || row.postedTargetId !== v.id) {
          say("=", `${spec.invoice}: not posted to ${VARIANT_SKU}`);
          continue;
        }
        say(todo, `${spec.invoice}: take the receipt of ${spec.quantity} pcs back, re-open the line`);
        if (o.apply) await unpostPurchaseLine({ lineId: spec.lineId, createdById: null });
      }
      // Movements stay in the ledger, so the item is hidden, not deleted.
      say(todo, `hide item ${ITEM.sku}`);
      if (o.apply) await prisma.stockItem.update({ where: { id: v.itemId }, data: { isActive: false } });
    }
    const category = await prisma.stockCategory.findUnique({
      where: { code: CATEGORY.code },
      include: { items: { where: { isActive: true, sku: { not: ITEM.sku } }, select: { sku: true } } },
    });
    if (!category) return;
    if (category.items.length > 0) return say("=", `category stays active: it holds ${category.items.map((i) => i.sku).join(", ")}`);
    say(todo, `hide category ${CATEGORY.code}`);
    if (o.apply) await prisma.stockCategory.update({ where: { id: category.id }, data: { isActive: false } });
  }

  async function undoLunprim(): Promise<void> {
    const v = await variantBySku(LUNPRIM_SKU);
    const category = await prisma.stockCategory.findUnique({ where: { code: LUNPRIM_BEFORE.categoryCode }, select: { id: true } });
    if (!v || !category) throw new Error(`${LUNPRIM_SKU} or its old category not found`);
    await undoBalance(v, LUNPRIM_TAG);
    const attributes = Object.fromEntries(Object.entries(v.item.attributes as Record<string, unknown>).filter(([k]) => !(k in PRINT_ATTRIBUTES)));
    say(todo, `${LUNPRIM_SKU}: category ${LUNPRIM_BEFORE.categoryCode}, ${LUNPRIM_BEFORE.sellPrice} / ${LUNPRIM_BEFORE.dealerPrice} lei, no print size`);
    if (!o.apply) return;
    await prisma.$transaction([
      prisma.stockItem.update({ where: { id: v.itemId }, data: { categoryId: category.id, sortOrder: LUNPRIM_BEFORE.sortOrder, attributes: attributes as Prisma.InputJsonObject } }),
      prisma.stockVariant.update({
        where: { id: v.id },
        data: variantUpdateData({ sellPrice: LUNPRIM_BEFORE.sellPrice, dealerPrice: LUNPRIM_BEFORE.dealerPrice }, StockUnit.Pieces),
      }),
    ]);
  }

  await report("Before:");
  // Every check on the invoices runs before the first write.
  if (o.invoices) await checkLines(o.invoices, (await variantBySku(VARIANT_SKU))?.id ?? null);
  console.log("\nSteps:");
  if (o.undoLunprim) await undoLunprim();
  if (o.undo) await undo();
  if (o.category) await ensureCategory();
  if (o.item) await ensureItem();
  if (o.invoices) await postLines(o.invoices);
  if (o.count !== null) {
    const v = await variantBySku(VARIANT_SKU);
    if (v) await setBalance(v, o.count, COUNT_TAG, `Пересчёт термосов VALRIDI: ${o.count} шт.`);
    else if (o.apply || !o.item) throw new Error(`Item ${VARIANT_SKU} is missing: run --item first`);
    else say(todo, `balance → ${o.count} after the steps above`);
  }
  if (o.lunprim !== null) await finishLunprim(o.lunprim);
  if (o.apply) await report("After:");
  await prisma.$disconnect();
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? `STOPPED: ${err.message}` : err);
  process.exit(1);
});
