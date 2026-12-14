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

const next = (page: Page) => page.locator("[data-constructor-next]");

async function openLinen(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Подушка" }).tap();
  // Asked only where there are several covers (CI has this one).
  await expect(next(page)).toBeVisible({ timeout: 30_000 });
  const linen = page.locator('[data-constructor-variant="linen"]');
  if (await linen.count()) await linen.tap();
  await expect(next(page)).toHaveText(/320/);
}

/** «Проверка» is ticked already: phone, consent, send. */
async function send(page: Page, total = /370/) {
  await expect(page.getByTestId("walkin-total")).toHaveText(total, { timeout: 45_000 });
  await page.locator("#pillow-phone").fill(orderPhone);
  await page.getByTestId("upload-gdpr-checkbox").check();
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/orders") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Отправить заказ" }).tap();
  expect((await answer).status()).toBe(201);
  await expect(page.getByText("Заказ отправлен")).toBeVisible({ timeout: 15_000 });
  return prisma.order.findFirstOrThrow({ where: { phone: orderPhone }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true } } } });
}

test("design on both sides of a linen pillow → an order with a file per side", async ({ page }) => {
  test.setTimeout(120_000);
  await openLinen(page);
  await page.locator("[data-studio-photos]").setInputFiles(await picture("#2f6fb5"));
  await page.locator('[data-studio-template="sq-photo"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await page.locator("[data-studio-add-back]").tap();
  await page.locator('[data-studio-back-option="blank"]').tap();
  // The new back waits for its photo.
  await expect(next(page)).toBeDisabled();
  await page.locator('[data-studio-slot-photo] input[type="file"]').setInputFiles(await picture("#b3202a"));
  await expect(next(page)).toHaveText(/370/);
  await next(page).tap();
  await expect(page.locator("[data-constructor-choice]")).toContainText("2 стороны");
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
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

for (const [format, size, width, height] of [["tall", "29×36 см", 3425, 4252], ["wide", "36×29 см", 4252, 3425]] as const) test(`the ${format} format says it is the largest, keeps the photo and makes a ${size} file`, async ({ page }) => {
  test.setTimeout(120_000);
  await openLinen(page);
  const formats = page.locator("[data-studio-pillow-formats]:visible");
  await expect(formats).toContainText(`${size}максимум`);
  await page.locator("[data-studio-photos]").setInputFiles(await picture("#2f6fb5"));
  await page.locator('[data-studio-template="sq-photo"]').tap({ timeout: 30_000 });
  await formats.locator(`[data-studio-pillow-format="${format}"]`).tap();
  await expect(formats).toHaveAttribute("data-studio-pillow-formats", format);
  if (process.env.SHOTS) {
    await page.waitForTimeout(4000);
    await page.screenshot({ path: `${process.env.SHOTS}/phone-start-${format}.png`, fullPage: true });
  }
  await next(page).tap();
  const form = page.locator("[data-studio-personalise]");
  await expect(form.locator("[data-studio-pillow-formats]")).toHaveAttribute("data-studio-pillow-formats", format);
  // There and back on the next step: the photo stays.
  await form.locator('[data-studio-pillow-format="square"]').tap();
  await form.locator(`[data-studio-pillow-format="${format}"]`).tap();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/phone-form-${format}.png`, fullPage: true });
  await next(page).tap();
  if (process.env.SHOTS) {
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${process.env.SHOTS}/phone-verify-${format}.png`, fullPage: true });
  }
  await expect(page.getByText(new RegExp(size)).first()).toBeVisible();
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
  const order = await send(page, /320/);
  const file = order.orderLines[0]!.files[0]!;
  const bytes = readFileSync(path.resolve(__dirname, "../../.local-uploads", file.fileUrl));
  expect(await sharp(bytes).metadata()).toMatchObject({ format: "png", width, height, density: 300 });
  // The photo fills the whole print, corners included.
  for (const [left, top] of [[5, 5], [width - 10, height - 10], [1700, 1700]] as const) {
    const px = await sharp(bytes).extract({ left, top, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    expect(Math.abs(px[0]! - 0x2f) + Math.abs(px[1]! - 0x6f) + Math.abs(px[2]! - 0xb5)).toBeLessThan(30);
  }
});

test("own files: a picture for each side, a PDF is turned down; the cover is asked once", async ({ page }) => {
  await openLinen(page);
  await page.locator("[data-constructor-own-file]").tap();
  await expect(page.locator("[data-constructor-choice]")).toContainText("Лён");
  await page.locator('[data-pillow-sides="2"]').tap();
  const inputs = page.locator('main label input[type="file"]');
  await expect(inputs).toHaveCount(2);
  await inputs.nth(0).setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await expect(page.getByText("нужна картинка")).toBeVisible();
  // Any shape, printed whole in its own proportions up to 29 × 36 cm, also lying on its side.
  const wide = await sharp({ create: { width: 4252, height: 3425, channels: 3, background: "#777777" } }).png().toBuffer();
  await inputs.nth(0).setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: wide });
  await expect(page.getByText("✓ wide.png")).toBeVisible();
  await expect(page.getByText("36×29 см (~300 dpi)")).toBeVisible();
  await inputs.nth(0).setInputFiles(await picture("#1f8a4c"));
  await expect(page.getByText("✓ 1f8a4c.png")).toBeVisible();
  await expect(next(page)).toBeDisabled();
  await inputs.nth(1).setInputFiles(await picture("#e0932a"));
  await expect(next(page)).toBeEnabled();
  await next(page).tap();
  // The files as they are, the total, the tick.
  await expect(page.locator("[data-walkin-file] img")).toHaveCount(2);
  await expect(next(page)).toBeDisabled();
  await page.locator("[data-studio-approve]").last().check();
  await next(page).tap();
  const order = await send(page);
  expect(order.orderLines[0]!.files.map((f) => `${f.paperType} ${f.fileName}`).sort()).toEqual(["sublimation:back e0932a.png", "sublimation:front 1f8a4c.png"]);
});
