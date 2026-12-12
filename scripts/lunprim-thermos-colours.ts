/**
 * «Термос Smart» (LUNPRIM, LP-TERMOS-500) split into colours (owner 2026-12-12: 10 red, 10 gold, 10 black on the shelf).
 * 1. posts the two e-Factura lines that were left (41 + 3 pcs at 70 lei incl. VAT);
 * 2. sets the colourless variant to 0 (pieces used earlier were never written off) and hides it;
 * 3. creates the three colour variants, 220 / 130 lei, cost = the average after step 1, balance 10 each;
 * 4. removes the supplier rules of these thermoses: the invoices name no colour, so a person must choose it.
 * Dry run (read-only connection) by default; --prod --apply writes. Runs once: stops if the colours exist.
 */
import { readFileSync } from "node:fs";
import { parse } from "dotenv";

const SKU = "LP-TERMOS-500";
const IDNO_LINES = [
  { invoice: "EBN000808329", quantity: 41, total: 2870 },
  { invoice: "EBN000830767", quantity: 3, total: 210 },
] as const;
const EXPECTED_BALANCE = 134;
const COUNT = 10;
const COLOURS = [
  { sku: `${SKU}-RED`, color: "красный", colorHex: "#b3161b" },
  { sku: `${SKU}-GOLD`, color: "золотой", colorHex: "#b8985a" },
  { sku: `${SKU}-BLACK`, color: "чёрный", colorHex: "#1b1b1f" },
] as const;

async function main(): Promise<void> {
  const args = new Map(process.argv.slice(2).map((a) => [a.split("=")[0], a.split("=").slice(1).join("=")] as const));
  const apply: boolean = args.has("--apply");
  const raw: string | undefined = parse(readFileSync(args.get("--db-env")!))[args.get("--db-key")!];
  if (!raw) throw new Error("database url not set");
  const url = new URL(raw);
  url.hostname = url.hostname.replace("-pooler", "");
  url.searchParams.delete("pgbouncer");
  if (!apply) url.searchParams.set("options", "-c default_transaction_read_only=on");
  const local: boolean = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (apply && !local && !args.has("--prod")) throw new Error("not local: add --prod");
  process.env.DATABASE_URL = url.toString();
  process.env.DIRECT_DATABASE_URL = url.toString();
  console.log(`${local ? "LOCAL" : "PROD"} ${url.pathname} — ${apply ? "APPLY" : "dry run"}`);

  const { prisma } = await import("../src/lib/prisma");
  const { postPurchaseLine } = await import("../src/lib/purchasing/postPurchaseLine");
  const { PurchaseLineStatus, StockTargetKind } = await import("../src/lib/purchasing/types");
  const { adjustToActual, balanceFromMovements } = await import("../src/lib/stock/unified/ledger");
  const { variantCreateData } = await import("../src/lib/stock/unified/variantWrite");
  const { StockUnit } = await import("../src/lib/stock/unified/kinds");

  const v = await prisma.stockVariant.findUniqueOrThrow({ where: { sku: SKU }, include: { item: { include: { category: true, variants: true } } } });
  if (v.item.category.code !== "thermoses" || v.item.nameRu !== "Термос Smart") throw new Error("item is not as expected");
  if (v.item.variants.length !== 1) throw new Error("the colours already exist");
  if (Number(v.stockQuantity) !== EXPECTED_BALANCE) throw new Error(`balance ${v.stockQuantity}, expected ${EXPECTED_BALANCE}`);
  const settings = await prisma.accountingSettings.findFirst({ select: { purchaseCostsIncludeVat: true } });
  if (settings?.purchaseCostsIncludeVat !== true) throw new Error("costs are not kept with VAT");

  const lines = [];
  for (const spec of IDNO_LINES) {
    const found = await prisma.purchaseInvoiceLine.findMany({
      where: { name: { contains: "Termos" }, invoice: { seria: spec.invoice.slice(0, 3), number: spec.invoice.slice(3) } },
      include: { invoice: true },
    });
    const row = found[0];
    if (found.length !== 1 || !row.invoice.supplierName?.toUpperCase().includes("LUNPRIM")) throw new Error(`${spec.invoice}: line not found`);
    if (Number(row.quantity) !== spec.quantity || Number(row.total) !== spec.total) throw new Error(`${spec.invoice}: other quantity or total`);
    if (row.status === PurchaseLineStatus.Posted || row.status === PurchaseLineStatus.Ignored) throw new Error(`${spec.invoice}: already ${row.status}`);
    console.log(`post ${spec.invoice}: ${spec.quantity} pcs, ${spec.total} lei`);
    lines.push(row);
  }
  console.log(`colourless: ${EXPECTED_BALANCE + 44} → 0, hidden; colours: ${COLOURS.map((c) => `${c.color} ${COUNT}`).join(", ")}`);
  if (!apply) return void (await prisma.$disconnect());

  for (const row of lines) {
    await postPurchaseLine({
      lineId: row.id, kind: StockTargetKind.StockVariant, targetId: v.id, unitsPerInvoiceUnit: 1,
      createdById: null, auto: false, costsIncludeVat: true,
    });
  }
  await prisma.$transaction(async (tx) => {
    const cur = await tx.stockVariant.findUniqueOrThrow({ where: { id: v.id } });
    if (Number(cur.stockQuantity) !== EXPECTED_BALANCE + 44 || cur.avgCost === null) throw new Error(`balance ${cur.stockQuantity} after posting`);
    const cost: number = Math.round(Number(cur.avgCost) * 100) / 100;
    await adjustToActual(tx, {
      variantId: v.id, actualQuantity: 0, createdById: null,
      note: "Пересчёт 12.12.2026: разделено по цветам (красный, золотой, чёрный по 10), остальное использовано раньше",
    });
    await tx.stockVariant.update({ where: { id: v.id }, data: { isActive: false, label: "без цвета (старая строка)", sortOrder: 99 } });
    for (const [i, c] of COLOURS.entries()) {
      const made = await tx.stockVariant.create({
        data: {
          ...variantCreateData({ sku: c.sku, options: { color: c.color, colorHex: c.colorHex }, sellPrice: 220, dealerPrice: 130, purchaseCost: cost }, StockUnit.Pieces, i),
          itemId: v.itemId,
        },
      });
      await adjustToActual(tx, { variantId: made.id, actualQuantity: COUNT, createdById: null, note: "Пересчёт 12.12.2026 (владелец): на полке 10 шт." });
      if ((await balanceFromMovements(tx, made.id)) !== COUNT) throw new Error("ledger mismatch");
    }
    const rules = await tx.supplierItemMapping.deleteMany({ where: { targetId: v.id, targetKind: StockTargetKind.StockVariant } });
    console.log(`cost ${cost}; supplier rules removed: ${rules.count}`);
  });
  await prisma.$disconnect();
  console.log("done");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
