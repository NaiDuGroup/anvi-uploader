/**
 * E2E: the walk-in mug (`/mug`) on a phone — the same constructor as thermos
 * and pillow with the choice of a model before it: a photo layout, the
 * run-size price, the stored order and its print file. Makes its own mug in
 * the LOCAL database and removes it after.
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
const SKU = `E2E-MUG-${Date.now()}`;
const orderPhone = `+3736${Date.now().toString().slice(-7)}`;
let prisma: PrismaClient;
let itemId: string | null = null;
let variantId = "";

test.use({ viewport: { width: 375, height: 780 }, hasTouch: true, isMobile: true });

test.beforeAll(async () => {
  test.skip(!isLocalDb, "local database only");
  prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  const category = await prisma.stockCategory.findUniqueOrThrow({ where: { code: "mugs" } });
  const item = await prisma.stockItem.create({
    data: {
      categoryId: category.id,
      sku: SKU,
      nameRo: "Cană e2e",
      nameRu: "Кружка e2e",
      nameEn: "E2E mug",
      attributes: { printWidthCm: 18, printHeightCm: 7, printDpi: 300, bodyColorHex: "#ffffff" },
      variants: { create: { sku: SKU, sellPrice: 120, stockQuantity: 5, priceTiers: [{ minQty: 1, priceMdl: 120 }, { minQty: 2, priceMdl: 90 }] } },
    },
    include: { variants: true },
  });
  itemId = item.id;
  variantId = item.variants[0]!.id;
});

test.afterAll(async () => {
  if (!prisma) return;
  const orders = (await prisma.order.findMany({ where: { phone: orderPhone }, select: { id: true } })).map((o) => o.id);
  await prisma.stockMovement.deleteMany({ where: { OR: [{ orderId: { in: orders } }, { variantId }] } });
  await prisma.order.deleteMany({ where: { id: { in: orders } } });
  if (itemId) await prisma.stockItem.deleteMany({ where: { id: itemId } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

const picture = async (color: string) => ({ name: `${color.slice(1)}.png`, mimeType: "image/png", buffer: await sharp({ create: { width: 1800, height: 1800, channels: 3, background: color } }).png().toBuffer() });
const next = (page: Page) => page.locator("[data-constructor-next]");
const step = (page: Page) => page.locator('[data-constructor-steps] [aria-current="step"]');

test("model → two photos → check → order: the old page's order and print file", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/mug");
  await expect(page.locator("[data-constructor-steps] li")).toHaveText(["Модель", "Дизайн", "Оформление", "Проверка", "Заказ"]);
  await page.locator(`[data-walkin-model="sku-${SKU.toLowerCase()}"]`).tap();
  await expect(next(page)).toHaveText(/120/);
  await next(page).tap();
  // The caption and the photo given first are in every layout.
  await page.locator("[data-studio-start-name]").fill("Мама");
  await page.locator("[data-studio-photos]").setInputFiles(await picture("#2f6fb5"));
  await page.locator('[data-studio-template="foto-classic"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await expect(page.locator("[data-studio-slot-text]").first()).toHaveValue("Мама");
  // The second spot waits for its photo.
  await expect(next(page)).toBeDisabled();
  await page.locator('[data-studio-slot-photo] input[type="file"]').nth(1).setInputFiles(await picture("#b3202a"));
  await expect(next(page)).toBeEnabled();
  // The advanced editor belongs to this step and comes back to it.
  await page.locator("[data-studio-personalise-edit]").tap();
  await expect(step(page)).toHaveText("Оформление");
  await page.locator("[data-studio-continue]").tap();
  await next(page).tap();
  await page.getByLabel("Количество", { exact: true }).fill("2");
  await expect(page.locator("[data-studio-total]")).toHaveText(/180/);
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
  await expect(page.getByTestId("walkin-total")).toHaveText(/180/, { timeout: 45_000 });
  await page.locator("#mug-phone").fill(orderPhone);
  // One look back: the same picture is still approved, the button works at the first tap.
  await page.locator("[data-constructor-back]").tap();
  await expect(page.locator("[data-studio-approve]")).toBeChecked();
  await next(page).tap();
  await expect(page.locator("#mug-phone")).toHaveValue(orderPhone, { timeout: 45_000 });
  await page.getByTestId("upload-gdpr-checkbox").check();
  await next(page).tap();
  await expect(page.locator('a[href^="/track/"]').first()).toBeVisible({ timeout: 30_000 });

  const order = await prisma.order.findFirstOrThrow({ where: { phone: orderPhone }, include: { orderLines: { include: { files: true } } } });
  const line = order.orderLines[0]!;
  expect(Number(order.price)).toBe(180);
  expect(order.productType).toBe("mug");
  expect(line).toMatchObject({ productType: "mug", stockVariantId: variantId });
  expect(line.mugProductSnapshot).toMatchObject({ sku: SKU });
  // Both photo originals stay with the order, as the old editor kept them.
  expect(line.mugLayoutData).toMatchObject({ templateId: "studio:foto-classic", text: "Мама" });
  expect((line.mugLayoutData as { photoUrls: string[] }).photoUrls).toHaveLength(2);
  expect(line.files).toHaveLength(1);
  expect(line.files[0]).toMatchObject({ paperType: "mug_layout", copies: 2, color: "color" });
  expect(Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id: variantId } })).stockQuantity)).toBe(3);
  // 18 × 7 cm at 300 dpi, the first photo on the left, the second on the right, nothing printed between the edges and them.
  const bytes = readFileSync(path.resolve(__dirname, "../../.local-uploads", line.files[0]!.fileUrl));
  expect(await sharp(bytes).metadata()).toMatchObject({ format: "png", width: 2126, height: 827, density: 300 });
  const at = async (x: number, y: number) => [...(await sharp(bytes).ensureAlpha().extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer())];
  expect(await at(500, 300)).toEqual([0x2f, 0x6f, 0xb5, 255]);
  expect(await at(1600, 300)).toEqual([0xb3, 0x20, 0x2a, 255]);
  expect((await at(10, 10))[3]).toBe(0);
});

test("«Другое»: no price, one photo of three, back to another model keeps the photo", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/mug");
  await page.locator(`[data-walkin-model="sku-${SKU.toLowerCase()}"]`).tap();
  await next(page).tap();
  await page.locator('[data-studio-template="foto-three-photos"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await page.locator('[data-studio-slot-photo] input[type="file"]').first().setInputFiles(await picture("#1f8a4c"));
  await page.locator("[data-studio-slot-remove]").first().tap();
  await page.locator("[data-studio-slot-remove]").first().tap();
  await page.locator("[data-studio-slot-text]").fill("Анна");
  await expect(next(page)).toBeEnabled();
  // Another model: the photo and the text go with it.
  await page.locator('[data-constructor-step="model"]').tap();
  await page.locator('[data-walkin-model="other"]').tap();
  await next(page).tap();
  await expect(page.locator('[data-studio-template="foto-three-photos"]')).toHaveAttribute("aria-pressed", "true");
  await next(page).tap();
  await expect(page.locator("[data-studio-slot-photo]")).toHaveCount(1);
  await next(page).tap();
  await expect(page.getByText("Цену назовём по телефону")).toBeVisible();
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
  await page.locator("#mug-phone").fill(orderPhone, { timeout: 45_000 });
  await page.locator("#mug-notes").fill("стеклянная, 300 мл");
  await page.getByTestId("upload-gdpr-checkbox").check();
  await next(page).tap();
  await expect(page.locator('a[href^="/track/"]').first()).toBeVisible({ timeout: 30_000 });
  const order = await prisma.order.findFirstOrThrow({ where: { phone: orderPhone }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true } } } });
  expect(order).toMatchObject({ price: null, notes: "стеклянная, 300 мл", productType: "mug" });
  expect(order.orderLines[0]!.stockVariantId).toBeNull();
  const bytes = readFileSync(path.resolve(__dirname, "../../.local-uploads", order.orderLines[0]!.files[0]!.fileUrl));
  expect(await sharp(bytes).metadata()).toMatchObject({ width: 2480, height: 1134, density: 300 });
});
