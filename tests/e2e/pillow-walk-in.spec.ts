/**
 * E2E: the walk-in pillow (`/pillow`) on a phone — cover, both sides, the
 * design in the Studio with a photo on each side, the order; and own files.
 * Needs the covers of `scripts/seed-pillows.ts`; makes them in the LOCAL
 * database when it has none and removes them after.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const env = readFileSync(path.resolve(__dirname, "../../.env"), "utf8");
    return /^DATABASE_URL="?([^"\n]+)"?/m.exec(env)?.[1] ?? "";
  } catch {
    return "";
  }
}
const DB_URL = databaseUrl();
const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(DB_URL);
const SKU = "PILLOW-LINEN-43";
const orderPhone = `+3736${Date.now().toString().slice(-7)}`;
let prisma: PrismaClient;
let itemId: string | null = null;

test.use({ viewport: { width: 375, height: 780 }, hasTouch: true, isMobile: true });

test.beforeAll(async () => {
  test.skip(!isLocalDb, "local database only");
  prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  if (await prisma.stockItem.findUnique({ where: { sku: SKU } })) return;
  const category = await prisma.stockCategory.findUniqueOrThrow({ where: { code: "pillows" } });
  const item = await prisma.stockItem.create({
    data: {
      categoryId: category.id,
      sku: SKU,
      nameRo: "Pernă in",
      nameRu: "Подушка лён",
      nameEn: "Linen pillow",
      attributes: { printWidthCm: 29, printHeightCm: 29 },
      variants: { create: { sku: SKU, sellPrice: 320, secondSidePrice: 50, stockQuantity: 10 } },
    },
  });
  itemId = item.id;
});

test.afterAll(async () => {
  if (!prisma) return;
  const orders = (await prisma.order.findMany({ where: { phone: orderPhone }, select: { id: true } })).map((o) => o.id);
  const sold = await prisma.stockMovement.findMany({ where: { orderId: { in: orders } }, select: { variantId: true, delta: true } });
  for (const m of sold) await prisma.stockVariant.update({ where: { id: m.variantId }, data: { stockQuantity: { decrement: m.delta } } });
  await prisma.stockMovement.deleteMany({ where: { orderId: { in: orders } } });
  await prisma.order.deleteMany({ where: { id: { in: orders } } });
  if (itemId) await prisma.stockItem.deleteMany({ where: { id: itemId } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

const picture = async (color: string) => ({
  name: `${color.slice(1)}.png`,
  mimeType: "image/png",
  buffer: await sharp({ create: { width: 1800, height: 1800, channels: 3, background: color } }).png().toBuffer(),
});

async function openLinenBothSides(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Подушка" }).tap();
  await page.locator('[data-pillow-fabric="linen"]').tap({ timeout: 30_000 });
  await page.locator('[data-pillow-sides="2"]').tap();
  await expect(page.getByTestId("pillow-price")).toHaveText(/370/);
}

async function send(page: Page) {
  await page.locator("#pillow-phone").fill(orderPhone);
  await page.getByRole("button", { name: "Далее" }).tap();
  await expect(page.getByRole("definition").filter({ hasText: "370" })).toBeVisible();
  await page.getByRole("checkbox").last().check();
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/orders") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Отправить заказ" }).tap();
  expect((await answer).status()).toBe(201);
  await expect(page.getByText("Заказ отправлен")).toBeVisible({ timeout: 15_000 });
  return prisma.order.findFirstOrThrow({ where: { phone: orderPhone }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true } } } });
}

test("design on both sides of a linen pillow → an order with a file per side", async ({ page }) => {
  test.setTimeout(120_000);
  await openLinenBothSides(page);
  await page.getByTestId("pillow-design").tap();
  await page.locator("[data-studio-photos]").setInputFiles(await picture("#2f6fb5"));
  await page.locator('[data-studio-template="sq-photo"]').tap({ timeout: 30_000 });
  // The back was asked for on the page before: it waits for its photo.
  await expect(page.locator("[data-studio-personalise-continue]")).toBeDisabled();
  await page.locator('[data-studio-side="back"]').tap();
  await page.locator('[data-studio-slot-photo] input[type="file"]').setInputFiles(await picture("#b3202a"));
  await page.locator("[data-studio-personalise-continue]").tap();
  await expect(page.locator("[data-studio-verify-sides='2']")).toBeVisible();
  await page.locator("[data-studio-approve]").check();

  await page.locator("[data-studio-add]").tap();
  await expect(page.locator("#pillow-phone")).toBeVisible({ timeout: 45_000 });
  const order = await send(page);
  expect(Number(order.price)).toBe(370);
  expect(order.orderLines[0]!.productType).toBe("sublimation_print");
  expect(order.orderLines[0]!.files.map((f) => f.paperType).sort()).toEqual(["sublimation:back", "sublimation:front"]);
  // The print files as the workshop gets them: 29 × 29 cm at 300 dpi, the blue photo on the front, the red one on the back.
  for (const [side, rgb] of [["front", [0x2f, 0x6f, 0xb5]], ["back", [0xb3, 0x20, 0x2a]]] as const) {
    const file = order.orderLines[0]!.files.find((f) => f.paperType === `sublimation:${side}`)!;
    const bytes = readFileSync(path.resolve(__dirname, "../../.local-uploads", file.fileUrl));
    expect(await sharp(bytes).metadata()).toMatchObject({ format: "png", width: 3425, height: 3425, density: 300 });
    const middle = await sharp(bytes).extract({ left: 1700, top: 1700, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    rgb.forEach((c, i) => expect(Math.abs(middle[i]! - c), side).toBeLessThan(4));
  }
});

test("a back added in the Studio counts on the first step and for own files", async ({ page }) => {
  await page.goto("/pillow");
  await page.locator('[data-pillow-fabric="linen"]').tap({ timeout: 30_000 });
  await expect(page.getByTestId("pillow-price")).toHaveText(/320/);
  await page.getByTestId("pillow-design").tap();
  await page.locator('[data-studio-template="sq-text"]').tap({ timeout: 30_000 });
  await page.locator("[data-studio-add-back]").tap();
  await page.locator('[data-studio-back-option="copy"]').tap();
  await expect(page.locator("[data-studio-personalise-continue]")).toContainText("370");
  // The browser's «back»: the templates, then the page's first step.
  await page.goBack();
  await page.goBack();
  await expect(page.getByTestId("pillow-price")).toHaveText(/370/);
  await page.getByTestId("pillow-own-file").tap();
  await expect(page.locator('[data-pillow-sides="2"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('label:has(input[type="file"])')).toHaveCount(2);
});

test("own files: a picture for each side, a PDF is turned down", async ({ page }) => {
  await openLinenBothSides(page);
  await page.getByTestId("pillow-own-file").tap();
  const inputs = page.locator('input[type="file"]');
  await inputs.nth(0).setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await expect(page.getByText("нужна картинка")).toBeVisible();
  const next = page.getByRole("button", { name: "Далее" });
  await inputs.nth(0).setInputFiles(await picture("#1f8a4c"));
  await expect(page.getByText("✓ 1f8a4c.png")).toBeVisible();
  await expect(next).toBeDisabled();
  await inputs.nth(1).setInputFiles(await picture("#e0932a"));
  await expect(next).toBeEnabled();
  await next.tap();
  const order = await send(page);
  expect(order.orderLines[0]!.files.map((f) => `${f.paperType} ${f.fileName}`).sort()).toEqual(["sublimation:back e0932a.png", "sublimation:front 1f8a4c.png"]);
});
