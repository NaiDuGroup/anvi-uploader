/**
 * E2E: the photo puzzle — anvi.md's product page, the Studio steps with a
 * lying and an upright photo, the cart and the checkout (pay at pickup, the
 * fake payment of the local run), the print file the workshop gets; a tiny
 * photo stopped; the page and the steps on a 320 px phone in ro / ru / en; the
 * walk-in page /puzzle. The heart and the magnetic formats: the picker, the
 * heart's mask, their print files on both sites. Makes the three puzzle cards
 * in the LOCAL database when it has none and puts back what it changed after.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { expectNarrowLayoutFits } from "./narrowLayout";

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
const SKU = "PUZZLE-PROMO-A3-300";
const HEART = "PUZZLE-HEART-24X20";
const MAGNET = "PUZZLE-MAGNET-185X275";
const SLUG = "puzzle-cu-fotografie";
const CART = "anvi_shop_cart_v1";
const phoneDigits = Date.now().toString().slice(-7);
const orderPhone = `+3736${phoneDigits}`;
let prisma: PrismaClient;
/** Cards this run made (removed after) and the stock / price of the ones it found (put back). */
const madeItems: string[] = [];
const before = new Map<string, { stockQuantity: unknown; sellPrice: unknown }>();

/** The three formats as on production (2026-12-17). */
const CARDS = [
  { sku: SKU, price: 220, names: ["Puzzle A3 29 × 40,5 cm, 300 piese", "Пазл A3 29 × 40,5 см, 300 деталей", "Puzzle A3 29 × 40.5 cm, 300 pieces"], attributes: { printWidthCm: 29.6, printHeightCm: 41.1, blankWidthCm: 29, blankHeightCm: 40.5, bleedMm: 3, sheetFormat: "a3" } },
  { sku: HEART, price: 130, names: ["Puzzle inimă 24 × 20 cm, 52 piese", "Пазл сердце 24 × 20 см, 52 детали", "Heart puzzle 24 × 20 cm, 52 pieces"], attributes: { printWidthCm: 24.6, printHeightCm: 20.6, blankWidthCm: 24, blankHeightCm: 20, bleedMm: 3, sheetFormat: "a3" } },
  { sku: MAGNET, price: 170, names: ["Puzzle magnetic 18,5 × 27,5 cm", "Пазл магнитный 18,5 × 27,5 см", "Magnetic puzzle 18.5 × 27.5 cm"], attributes: { printWidthCm: 19.5, printHeightCm: 28.5, blankWidthCm: 18.5, blankHeightCm: 27.5, bleedMm: 5, sheetFormat: "a3" } },
] as const;

test.use({ viewport: { width: 375, height: 780 }, hasTouch: true, isMobile: true });

test.beforeAll(async () => {
  test.skip(!isLocalDb || process.env.SHOP_STUDIO_EDITOR !== "1", "local database and SHOP_STUDIO_EDITOR=1 only");
  prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  const category = await prisma.stockCategory.findUniqueOrThrow({ where: { code: "puzzles" } });
  for (const c of CARDS) {
    const there = await prisma.stockVariant.findUnique({ where: { sku: c.sku } });
    if (there) {
      before.set(there.id, { stockQuantity: there.stockQuantity, sellPrice: there.sellPrice });
      await prisma.stockVariant.update({ where: { id: there.id }, data: { stockQuantity: 20, sellPrice: c.price } });
      continue;
    }
    const item = await prisma.stockItem.create({
      data: {
        categoryId: category.id,
        sku: c.sku,
        nameRo: c.names[0],
        nameRu: c.names[1],
        nameEn: c.names[2],
        isSellable: true,
        attributes: c.attributes,
        variants: { create: { sku: c.sku, sellPrice: c.price, stockQuantity: 20 } },
      },
    });
    madeItems.push(item.id);
  }
});

test.afterAll(async () => {
  if (!prisma) return;
  const orders = await prisma.order.findMany({ where: { phone: { contains: phoneDigits.slice(-6) } }, select: { id: true, shopCustomerId: true } });
  const ids = orders.map((o) => o.id);
  await prisma.stockMovement.deleteMany({ where: { orderId: { in: ids } } });
  await prisma.order.deleteMany({ where: { id: { in: ids } } });
  const customers = orders.flatMap((o) => (o.shopCustomerId ? [o.shopCustomerId] : []));
  if (customers.length) await prisma.shopCustomer.deleteMany({ where: { id: { in: customers } } }).catch(() => undefined);
  if (madeItems.length) await prisma.stockItem.deleteMany({ where: { id: { in: madeItems } } });
  for (const [id, was] of before) await prisma.stockVariant.update({ where: { id }, data: { stockQuantity: was.stockQuantity as never, sellPrice: was.sellPrice as never } });
  await prisma.$disconnect();
});

/** A photo with four coloured quarters: where each ends up in the print file tells the crop and the turn. */
const QUARTERS = { tl: [220, 40, 40], tr: [40, 180, 60], bl: [40, 70, 220], br: [240, 200, 40] } as const;
async function photo(width: number, height: number, name: string) {
  const w2 = Math.floor(width / 2);
  const h2 = Math.floor(height / 2);
  const part = (c: readonly number[], w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r: c[0]!, g: c[1]!, b: c[2]! } } }).png().toBuffer();
  const buffer = await sharp({ create: { width, height, channels: 3, background: "#000" } })
    .composite([
      { input: await part(QUARTERS.tl, w2, h2), left: 0, top: 0 },
      { input: await part(QUARTERS.tr, width - w2, h2), left: w2, top: 0 },
      { input: await part(QUARTERS.bl, w2, height - h2), left: 0, top: h2 },
      { input: await part(QUARTERS.br, width - w2, height - h2), left: w2, top: h2 },
    ])
    .jpeg({ quality: 90 })
    .toBuffer();
  return { name, mimeType: "image/jpeg", buffer };
}

const next = (page: Page) => page.locator("[data-constructor-next]");
const step = (page: Page) => page.locator('[data-constructor-steps] [aria-current="step"]');

async function pixel(bytes: Buffer, x: number, y: number): Promise<number[]> {
  return [...(await sharp(bytes).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
}
const near = (a: number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 12);

/** From the product page into the Studio, a ready photo, to «Оформление». */
async function designWith(page: Page, file: Awaited<ReturnType<typeof photo>>) {
  await page.goto(`/shop/p/${SLUG}?lang=ru`);
  await expect(page.locator("h1")).toHaveText("Пазл с вашим фото");
  await page.getByRole("link", { name: /Создать в редакторе/ }).tap();
  await expect(step(page)).toHaveText("Дизайн", { timeout: 30_000 });
  await expect(page.locator("[data-studio-puzzle-formats]").first()).toHaveAttribute("data-studio-puzzle-formats", "wide");
  await page.locator("[data-studio-start-photo]").setInputFiles(file);
  await expect(step(page)).toHaveText("Оформление", { timeout: 30_000 });
}

/** «Проверка», approval, the cart; the checkout at pickup; the order as stored. */
async function orderIt(page: Page, price = 220) {
  await next(page).tap();
  await expect(step(page)).toHaveText("Проверка");
  await expect(page.locator("[data-studio-verify-puzzle]")).toBeVisible();
  await expect(page.locator("[data-studio-total]")).toHaveText(new RegExp(String(price)), { timeout: 30_000 });
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
  await expect(page.locator("[data-studio-added]")).toBeVisible({ timeout: 60_000 });
  const lines = await page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '{"lines":[]}') as { lines: { quote: { kind: string }; design?: { editor: string }; files: unknown[] }[] }).lines, CART);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ quote: { kind: "sublimation" }, design: { editor: "puzzle" } });
  expect(lines[0]!.files).toHaveLength(1);
  await page.goto("/shop/cos");
  await expect(page.getByText("Пазл с вашим фото").first()).toBeVisible();
  await page.goto("/shop/checkout");
  await page.locator("#co-name").fill("E2E Пазл");
  await page.locator("#co-phone").fill(orderPhone);
  await page.locator("#co-terms").check();
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/shop/checkout") && r.request().method() === "POST");
  await page.locator('form button[type="submit"]').tap();
  expect((await answer).status()).toBeLessThan(300);
  await expect(page).toHaveURL(/\/comanda\//, { timeout: 30_000 });
  const order = await prisma.order.findFirstOrThrow({ where: { phone: { contains: phoneDigits }, source: "shop" }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true } } } });
  expect(Number(order.price)).toBe(price);
  expect(order.orderLines[0]!.productType).toBe("sublimation_print");
  const file = order.orderLines[0]!.files[0]!;
  return readFileSync(path.resolve(__dirname, "../../.local-uploads", file.fileUrl));
}

test("a lying photo: the print file is 41,1 × 29,6 cm at 300 dpi, as framed", async ({ page }) => {
  test.setTimeout(180_000);
  await designWith(page, await photo(2800, 2100, "IMG_0001.jpg"));
  await expect(page.locator("[data-studio-puzzle-formats]").first()).toHaveAttribute("data-studio-puzzle-formats", "wide");
  // 4:3 on a 41 × 30 file: the edges are cut, said so.
  await expect(page.locator("[data-studio-offshape]")).toHaveAttribute("data-studio-offshape", "cover");
  await expect(page.locator("[data-studio-live-picture]")).toBeVisible();
  const bytes = await orderIt(page);
  expect(await sharp(bytes).metadata()).toMatchObject({ format: "png", width: 4854, height: 3496, density: 300 });
  // Not turned, not mirrored: each quarter where the photo had it.
  expect(near(await pixel(bytes, 300, 300), QUARTERS.tl)).toBe(true);
  expect(near(await pixel(bytes, 4554, 300), QUARTERS.tr)).toBe(true);
  expect(near(await pixel(bytes, 300, 3196), QUARTERS.bl)).toBe(true);
  expect(near(await pixel(bytes, 4554, 3196), QUARTERS.br)).toBe(true);
});

test("an upright photo turns the puzzle upright; zoomed in, the file shows the middle", async ({ page }) => {
  test.setTimeout(180_000);
  await designWith(page, await photo(2100, 2900, "IMG_0002.jpg"));
  await expect(page.locator("[data-studio-personalise] [data-studio-puzzle-formats]")).toHaveAttribute("data-studio-puzzle-formats", "tall");
  // Zoom in twice (×1.32, still above 120 dpi): the corners of the file are still the quarters' own colours.
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: /Увеличить|Zoom in|Mărește/ }).first().tap();
  const bytes = await orderIt(page);
  expect(await sharp(bytes).metadata()).toMatchObject({ width: 3496, height: 4854, density: 300 });
  expect(near(await pixel(bytes, 200, 200), QUARTERS.tl)).toBe(true);
  expect(near(await pixel(bytes, 3296, 4654), QUARTERS.br)).toBe(true);
});

test("a tiny photo is stopped with the reason; the switch turns the puzzle and back", async ({ page }) => {
  test.setTimeout(120_000);
  await designWith(page, await photo(480, 360, "tiny.jpg"));
  await expect(next(page)).toBeDisabled();
  await expect(page.locator("[data-studio-personalise]")).toContainText("~30 dpi");
  const formats = page.locator("[data-studio-personalise] [data-studio-puzzle-formats]");
  await formats.locator('[data-studio-puzzle-format="tall"]').tap();
  await expect(formats).toHaveAttribute("data-studio-puzzle-formats", "tall");
  await formats.locator('[data-studio-puzzle-format="wide"]').tap();
  await expect(formats).toHaveAttribute("data-studio-puzzle-formats", "wide");
});

for (const [lang, title, next1] of [
  ["ro", "Puzzle cu fotografia ta", "Mai departe"],
  ["ru", "Пазл с вашим фото", "Далее"],
  ["en", "Puzzle with your photo", "Next"],
] as const) {
  test(`a 320 px phone, ${lang}: the product page and the steps fit, in its language`, async ({ page, context, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 320, height: 640 });
    await context.addCookies([{ name: "shop_lang", value: lang, url: baseURL! }]);
    await page.goto(`/shop/p/${SLUG}?lang=${lang}`);
    await expect(page.locator("h1")).toHaveText(title);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.goto(`/shop/studio/puzzle?slug=${SLUG}&new=1`);
    await expect(next(page)).toContainText(next1, { timeout: 30_000 });
    await expectNarrowLayoutFits(page);
    await page.locator("[data-studio-start-photo]").setInputFiles(await photo(2400, 1800, "a.jpg"));
    await expect(page.locator("[data-studio-personalise]")).toBeVisible({ timeout: 30_000 });
    await expectNarrowLayoutFits(page);
    await next(page).tap();
    await expect(page.locator("[data-studio-verify-puzzle]")).toBeVisible();
    await expectNarrowLayoutFits(page);
  });
}

test("print.anvi.md /puzzle: the tile, the steps and an order on the walk-in page", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  await page.goto("/");
  await page.getByRole("button", { name: "Пазл" }).tap();
  await expect(next(page)).toBeVisible({ timeout: 30_000 });
  await page.locator("[data-studio-start-photo]").setInputFiles(await photo(2100, 2900, "walk.jpg"));
  await expect(page.locator("[data-studio-personalise]")).toBeVisible({ timeout: 30_000 });
  await next(page).tap();
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
  await page.locator('input[type="tel"]').first().fill(`069${phoneDigits.slice(-6)}`);
  await page.getByTestId("upload-gdpr-checkbox").check();
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/orders") && r.request().method() === "POST");
  await page.getByTestId("walkin-submit").tap();
  expect((await answer).status()).toBe(201);
  await expect(page.getByText("Заказ отправлен")).toBeVisible({ timeout: 15_000 });
  const order = await prisma.order.findFirstOrThrow({ where: { phone: { contains: phoneDigits.slice(-6) } }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true } } } });
  expect(order.source).not.toBe("shop");
  expect(Number(order.price)).toBe(220);
  const bytes = readFileSync(path.resolve(__dirname, "../../.local-uploads", order.orderLines[0]!.files[0]!.fileUrl));
  expect(await sharp(bytes).metadata()).toMatchObject({ width: 3496, height: 4854 });
});

test("the heart from anvi.md: the format cards, the heart's mask and note, a lying 24,6 × 20,6 cm file even from an upright photo", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`/shop/p/${SLUG}?lang=ru`);
  const sizes = page.locator("[data-puzzle-sizes]").first();
  await expect(sizes.locator("[data-puzzle-size]")).toHaveCount(3);
  await expect(sizes).toContainText("Сердце");
  await expect(sizes).toContainText("52 детали");
  await expect(sizes).toContainText("126 деталей");
  await sizes.locator('[data-puzzle-size="heart"]').tap();
  await expect(sizes.locator('[data-puzzle-size="heart"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-shop-puzzle-heart]")).toBeVisible();
  // No photos on the card yet: the heart is drawn.
  await expect(page.locator('[data-shop-puzzle-outline="heart"]')).toBeVisible();
  await page.getByRole("link", { name: /Создать в редакторе/ }).tap();
  await expect(step(page)).toHaveText("Дизайн", { timeout: 30_000 });
  // The heart only lies: no lying / upright switch, its note instead.
  await expect(page.locator('[data-puzzle-size="heart"]').first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-studio-puzzle-heart]").first()).toBeVisible();
  // No cut or safe lines are drawn on this step: the note does not send the customer to them.
  await expect(page.locator("[data-studio-puzzle-heart]").first()).not.toContainText("красн");
  await expect(page.locator("[data-studio-puzzle-formats]")).toHaveCount(0);
  // The heart's own templates (laid out inside the heart), the one made for it alone among them.
  await expect(page.locator('[data-studio-template="heart-love"]').first()).toBeAttached();
  await page.locator("[data-studio-start-photo]").setInputFiles(await photo(2100, 2800, "heart.jpg"));
  await expect(step(page)).toHaveText("Оформление", { timeout: 30_000 });
  await expect(page.locator("[data-studio-personalise] [data-studio-puzzle-edge]")).toContainText("сердц");
  await expect(page.locator("[data-studio-personalise] [data-studio-puzzle-edge]")).not.toContainText("красн");
  const bytes = await orderIt(page, 130);
  expect(await sharp(bytes).metadata()).toMatchObject({ format: "png", width: 2906, height: 2433, density: 300 });
  const order = await prisma.order.findFirstOrThrow({ where: { phone: { contains: phoneDigits }, source: "shop" }, orderBy: { createdAt: "desc" }, include: { orderLines: true } });
  expect((order.orderLines[0]!.sublimationLineData as { item?: { sku?: string } }).item?.sku).toBe(HEART);
});

test("print.anvi.md /puzzle: the magnetic format picked on the first step, an upright 19,5 × 28,5 cm file at 170", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  await page.goto("/puzzle");
  await expect(next(page)).toBeVisible({ timeout: 30_000 });
  const cards = page.locator("[data-puzzle-sizes] [data-puzzle-size]");
  await expect(cards).toHaveCount(3);
  await cards.nth(2).tap();
  await expect(cards.nth(2)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-studio-puzzle-formats]").first()).toBeVisible();
  await page.locator("[data-studio-start-photo]").setInputFiles(await photo(2100, 2900, "magnet.jpg"));
  await expect(page.locator("[data-studio-personalise]")).toBeVisible({ timeout: 30_000 });
  await next(page).tap();
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
  await expect(page.getByTestId("walkin-summary")).toContainText("Магнитный");
  await page.locator('input[type="tel"]').first().fill(`069${phoneDigits.slice(-6)}`);
  await page.getByTestId("upload-gdpr-checkbox").check();
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/orders") && r.request().method() === "POST");
  await page.getByTestId("walkin-submit").tap();
  expect((await answer).status()).toBe(201);
  await expect(page.getByText("Заказ отправлен")).toBeVisible({ timeout: 15_000 });
  const order = await prisma.order.findFirstOrThrow({ where: { phone: { contains: phoneDigits.slice(-6) } }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true } } } });
  expect(Number(order.price)).toBe(170);
  expect((order.orderLines[0]!.sublimationLineData as { item?: { sku?: string } }).item?.sku).toBe(MAGNET);
  const bytes = readFileSync(path.resolve(__dirname, "../../.local-uploads", order.orderLines[0]!.files[0]!.fileUrl));
  expect(await sharp(bytes).metadata()).toMatchObject({ width: 2303, height: 3366 });
});
