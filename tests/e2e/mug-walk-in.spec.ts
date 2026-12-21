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
import { expectNarrowLayoutFits, widerFont } from "./narrowLayout";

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

test("«Другое»: no price, one photo of three is enough, back to another model keeps the photo", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/mug");
  await page.locator(`[data-walkin-model="sku-${SKU.toLowerCase()}"]`).tap();
  await next(page).tap();
  await page.locator('[data-studio-template="foto-three-photos"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await page.locator('[data-studio-slot-photo] input[type="file"]').first().setInputFiles(await picture("#1f8a4c"));
  await page.locator("[data-studio-slot-text]").fill("Анна");
  await expect(next(page)).toBeEnabled();
  // Another model: the photo and the text go with it.
  await page.locator('[data-constructor-step="model"]').tap();
  await page.locator('[data-walkin-model="other"]').tap();
  await next(page).tap();
  await expect(page.locator('[data-studio-template="foto-three-photos"]')).toHaveAttribute("aria-pressed", "true");
  await next(page).tap();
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

/** Share of the print file that has ink, and the box it is in. */
async function ink(orderPhoneOf: string) {
  const order = await prisma.order.findFirstOrThrow({ where: { phone: orderPhoneOf }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true } } } });
  const { data, info } = await sharp(readFileSync(path.resolve(__dirname, "../../.local-uploads", order.orderLines[0]!.files[0]!.fileUrl))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let [x0, y0, x1, y1] = [info.width, info.height, -1, -1];
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++)
      if (data[(y * info.width + x) * 4 + 3]! > 10) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  return { x0, y0, x1, y1, w: info.width, h: info.height };
}

async function order(page: Page) {
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
  await page.locator("#mug-phone").fill(orderPhone, { timeout: 45_000 });
  await page.getByTestId("upload-gdpr-checkbox").check();
  await next(page).tap();
  await expect(page.locator('a[href^="/track/"]').first()).toBeVisible({ timeout: 30_000 });
}

test("an untouched sample text is a hint only: not asked about, not printed; alone it stops the order", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/mug");
  await page.locator('[data-walkin-model="other"]').tap();
  await next(page).tap();
  await page.locator('[data-studio-template="foto-photo-text"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await expect(next(page)).toBeDisabled();
  await page.locator('[data-studio-slot-photo] input[type="file"]').setInputFiles(await picture("#1f8a4c"));
  await expect(page.locator("[data-studio-slot-text]")).toHaveAttribute("placeholder", "Ваш текст");
  await next(page).tap();
  // Straight to the check, without a warning; what is left out is named there.
  await expect(page.locator("[data-studio-not-printed]")).toContainText("Ваш");
  await order(page);
  // Photo of the old layout: 60 px from the edges, 1500 px wide; nothing on its right.
  expect(await ink(orderPhone)).toEqual({ x0: 60, y0: 60, x1: 1559, y1: 1073, w: 2480, h: 1134 });
});

test("a ready layout is shown whole and can fill the place; a small one warns only; a text typed while a photo opens keeps both", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/mug");
  await page.locator('[data-walkin-model="other"]').tap();
  await next(page).tap();
  await page.locator("[data-studio-start-photo]").setInputFiles({ name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(page.getByRole("alert").first()).toContainText("PDF", { timeout: 30_000 });
  await page.locator("[data-studio-start-photo]").setInputFiles(await picture("#2f6fb5"));
  await expect(page.locator('[data-studio-offshape="contain"]')).toContainText("целиком", { timeout: 30_000 });
  await page.getByRole("button", { name: "Заполнить" }).tap();
  await expect(page.locator('[data-studio-offshape="cover"]')).toContainText("обрежутся");
  await page.getByRole("button", { name: "Целиком" }).tap();
  await next(page).tap();
  await order(page);
  // 1800 × 1800 on 2480 × 1134: whole, in the middle.
  const box = await ink(orderPhone);
  expect(box.y0).toBe(0);
  expect(box.y1).toBe(1133);
  expect(Math.abs(box.x0 - 673)).toBeLessThan(3);
  expect(Math.abs(box.x1 - 1806)).toBeLessThan(3);

  await page.goto("/mug");
  await page.locator('[data-walkin-model="other"]').tap();
  await next(page).tap();
  await page.locator('[data-studio-template="foto-photo-text"]').tap({ timeout: 30_000 });
  await next(page).tap();
  const small = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#b3202a" } }).png().toBuffer();
  // A slow phone: the photo takes two seconds to open, the caption is typed meanwhile.
  await page.evaluate(() => {
    const own = window.createImageBitmap.bind(window) as (...a: unknown[]) => Promise<ImageBitmap>;
    window.createImageBitmap = (async (...a: unknown[]) => {
      await new Promise((r) => setTimeout(r, 2000));
      return own(...a);
    }) as typeof window.createImageBitmap;
  });
  await page.locator('[data-studio-slot-photo] input[type="file"]').setInputFiles({ name: "s.png", mimeType: "image/png", buffer: small });
  await page.locator("[data-studio-slot-text]").fill("Анна");
  await expect(page.getByRole("button", { name: "Заменить" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-studio-slot-text]")).toHaveValue("Анна");
  await expect(next(page)).toBeEnabled();
  await next(page).tap();
  await expect(page.getByRole("dialog")).toContainText("размытым");
  await page.getByRole("button", { name: /продолжить/i }).tap();
  await expect(page.locator("[data-studio-approve]")).toBeVisible();
});

test("a name the template has no place for is said, and put there by one tap", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/mug");
  await page.locator('[data-walkin-model="other"]').tap();
  await next(page).tap();
  await page.locator("[data-studio-start-name]").fill("Зина");
  await page.locator('[data-studio-template="ny-gold"]').tap({ timeout: 30_000 });
  await next(page).tap();
  const note = page.locator("[data-studio-kept]");
  await expect(note).toContainText("не печатается: Имя: Зина");
  await next(page).tap();
  await expect(page.locator("[data-studio-approve]")).toBeVisible();
  await expect(note).toContainText("Зина");
  await page.locator("[data-constructor-back]").tap();
  await page.locator("[data-studio-add-name]").tap();
  await expect(note).toHaveCount(0);
  await expect(page.locator('[data-studio-slot-text="name"]')).toHaveValue("Зина");
});

test("the visitor's words stay his and go when he wipes them; a text left as the editor put it is not printed", async ({ page }) => {
  test.setTimeout(120_000);
  const name = page.locator('[data-studio-slot-text="name"]');
  await page.goto("/mug");
  await page.locator('[data-walkin-model="other"]').tap();
  await next(page).tap();
  // A phrase that templates have too goes with him to another template.
  await page.locator('[data-studio-template="foto-photo-text"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await page.locator("[data-studio-slot-text]").fill("Люблю тебя");
  await expect(next(page)).toBeEnabled();
  await page.locator("[data-constructor-back]").tap();
  await page.locator('[data-studio-template="foto-text-photo"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await expect(page.locator("[data-studio-slot-text]")).toHaveValue("Люблю тебя");
  await page.locator("[data-studio-slot-text]").fill("");
  await expect(next(page)).toBeDisabled();
  // «С днём рождения,» with the name written and wiped out again: half a sentence does not go on.
  await page.locator("[data-constructor-back]").tap();
  await page.locator('[data-studio-template="bday-balloons"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await name.fill("Мария");
  await expect(next(page)).toBeEnabled();
  await name.fill("");
  await expect(next(page)).toBeDisabled();
  await expect(page.getByText("Напишите свой текст").first()).toBeVisible();
  // «Дизайн» knows the name is gone; a new one given there is in the design.
  await page.locator("[data-constructor-back]").tap();
  await expect(page.locator("[data-studio-start-name]")).toHaveValue("");
  await page.locator("[data-studio-start-name]").fill("Анна");
  await next(page).tap();
  await expect(name).toHaveValue("Анна");
  // «Ваш текст здесь» of the editor.
  await page.locator("[data-studio-personalise-edit]").tap();
  await page.getByRole("button", { name: "Текст", exact: true }).first().tap();
  await page.getByRole("button", { name: "Добавить текст" }).first().tap();
  await page.locator("[data-studio-continue]").tap();
  await next(page).tap();
  await expect(page.locator("[data-studio-not-printed]")).toContainText("Ваш текст здесь");
});

/** The editor's code as asked for the usual way is never answered; `again`: asked for the other way it is. Production builds only (`watchChunks`). */
async function hangEditor(page: Page, again: () => boolean) {
  await page.route(/_next\/static\/chunks\/.*\.js/, async (route) => {
    if (route.request().url().includes("again=") && again()) await route.continue();
  });
}

test("the editor's code hangs: the step opens by itself", async ({ page }) => {
  await page.goto("/mug", { waitUntil: "load" });
  await page.locator(`[data-walkin-model="sku-${SKU.toLowerCase()}"]`).tap();
  await hangEditor(page, () => true);
  await next(page).tap();
  await expect(page.locator("[data-studio-start-name]")).toBeVisible({ timeout: 18_000 });
  await expect(page.locator("[data-lazy-late]")).toHaveCount(0);
});

test("the editor's code does not come at all: a message, and its button opens the step with the model chosen", async ({ page }) => {
  test.setTimeout(90_000);
  let online = false;
  await page.goto("/mug", { waitUntil: "load" });
  await page.locator(`[data-walkin-model="sku-${SKU.toLowerCase()}"]`).tap();
  await hangEditor(page, () => online);
  await next(page).tap();
  await expect(page.locator("[data-lazy-late]")).toContainText("Редактор загружается дольше обычного", { timeout: 30_000 });
  online = true;
  await page.getByRole("button", { name: "Обновить" }).tap();
  await expect(page.locator("[data-studio-start-name]")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Кружка e2e").first()).toBeVisible();
});

test.describe("a 320 px phone", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const [lang, wide] of [["ru", false], ["ro", false], ["en", false], ["ru", true]] as const) {
    test(`${lang}${wide ? ", a wider font" : ""}: the five steps and the editor's tabs fit`, async ({ page }) => {
      test.setTimeout(90_000);
      if (wide) await widerFont(page);
      await page.addInitScript((l) => localStorage.setItem("print-upload-lang", l), lang);
      await page.goto("/mug");
      await page.locator('[data-walkin-model="other"]').tap();
      await expectNarrowLayoutFits(page);
      await next(page).tap();
      await page.locator("[data-studio-template]").first().waitFor({ timeout: 30_000 });
      await expectNarrowLayoutFits(page);
      await next(page).tap();
      await expect(page.locator("[data-studio-personalise]")).toBeVisible();
      await expectNarrowLayoutFits(page);
      await page.locator("[data-studio-personalise-edit]").tap();
      await expect(page.locator("[data-studio-continue]")).toBeVisible();
      await expectNarrowLayoutFits(page);
    });
  }
});
