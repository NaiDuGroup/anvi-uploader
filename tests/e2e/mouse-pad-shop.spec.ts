/**
 * E2E: the mouse pad with the customer's photo. anvi.md: the product page, a
 * photo of any proportions opened in the editor from the upload box and from
 * the Studio, the cart and the checkout (pay at pickup, the fake payment of the
 * local run), the print file 24 × 20 cm at 300 dpi; a tiny photo stopped; the
 * card's «Показывать на сайте» off — nothing is sold; 320 px in ro / ru / en.
 * print.anvi.md: the tile, /mousepad, more pads than there are. Then the staff
 * side: the order is edited, goes on the board and the «Коврики» sheet has the
 * customer's picture at 24 × 20 cm. Uses the seeded card, or makes one with
 * made-up numbers; puts back what it changed.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { Prisma, PrismaClient } from "@prisma/client";
import { PDFArray, PDFDocument, decodePDFRawStream, type PDFRawStream } from "pdf-lib";
import sharp from "sharp";
import { MOUSE_PAD, seedMousePads } from "../../scripts/seed-mouse-pads";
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
const SLUG = "mousepad-cu-fotografie";
const CART = "anvi_shop_cart_v1";
const PRICE = 111;
const phoneDigits = Date.now().toString().slice(-7);
let prisma: PrismaClient;
let variantId = "";
let itemId = "";
let made = false;
let before: { stockQuantity: unknown; sellPrice: unknown; shopListing: unknown; attributes: unknown } | null = null;

/** «Показывать на сайте» of the card, as the stock window stores it. */
const onSite = (visible: boolean) =>
  prisma.stockItem.update({
    where: { id: itemId },
    data: { shopListing: { v: 1, visible, category: null, slug: "", name: { ro: "", ru: "", en: "" }, subtitle: { ro: "", ru: "", en: "" }, description: { ro: "", ru: "", en: "" }, optionLabel: { ro: "", ru: "", en: "" }, hex: "#ffffff", joinSlug: null, twoSides: false, publishedAt: null } },
  });

test.use({ viewport: { width: 375, height: 780 }, hasTouch: true, isMobile: true });

test.beforeAll(async () => {
  test.skip(!isLocalDb || process.env.SHOP_STUDIO_EDITOR !== "1", "local database and SHOP_STUDIO_EDITOR=1 only");
  prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  const there = await prisma.stockVariant.findUnique({ where: { sku: MOUSE_PAD.sku } });
  if (!there) await seedMousePads(prisma, true, { sellPrice: PRICE, dealerPrice: null, onShelf: 20 });
  const v = await prisma.stockVariant.findUniqueOrThrow({ where: { sku: MOUSE_PAD.sku }, include: { item: true } });
  [variantId, itemId, made] = [v.id, v.itemId, !there];
  if (there) before = { stockQuantity: v.stockQuantity, sellPrice: v.sellPrice, shopListing: v.item.shopListing, attributes: v.item.attributes };
  await prisma.stockVariant.update({ where: { id: variantId }, data: { stockQuantity: 20, sellPrice: PRICE } });
  await prisma.stockItem.update({ where: { id: itemId }, data: { attributes: { ...(v.item.attributes as object), sheetFormat: "a4" } } });
});

test.beforeEach(async () => {
  await onSite(true);
});

test.afterAll(async () => {
  if (!prisma) return;
  const orders = await prisma.order.findMany({ where: { phone: { contains: phoneDigits.slice(-6) } }, select: { id: true, shopCustomerId: true } });
  const ids = orders.map((o) => o.id);
  await prisma.stockMovement.deleteMany({ where: { orderId: { in: ids } } });
  await prisma.order.deleteMany({ where: { id: { in: ids } } });
  const customers = orders.flatMap((o) => (o.shopCustomerId ? [o.shopCustomerId] : []));
  if (customers.length) await prisma.shopCustomer.deleteMany({ where: { id: { in: customers } } }).catch(() => undefined);
  if (made) {
    await prisma.stockMovement.deleteMany({ where: { variantId } });
    await prisma.stockItem.delete({ where: { id: itemId } });
  } else if (before) {
    await prisma.stockVariant.update({ where: { id: variantId }, data: { stockQuantity: before.stockQuantity as never, sellPrice: before.sellPrice as never } });
    await prisma.stockItem.update({ where: { id: itemId }, data: { attributes: before.attributes as never, shopListing: before.shopListing == null ? Prisma.DbNull : (before.shopListing as never) } });
  }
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
const near = (a: number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 12);
async function pixel(bytes: Buffer, x: number, y: number): Promise<number[]> {
  return [...(await sharp(bytes).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
}
/** Each quarter of the photo in its corner of the file: not turned, not mirrored. */
async function expectQuarters(bytes: Buffer, w: number, h: number) {
  expect(await sharp(bytes).metadata()).toMatchObject({ format: "png", width: w, height: h, density: 300 });
  for (const [c, x, y] of [[QUARTERS.tl, 200, 200], [QUARTERS.tr, w - 200, 200], [QUARTERS.bl, 200, h - 200], [QUARTERS.br, w - 200, h - 200]] as const) expect(near(await pixel(bytes, x, y), c), `${x},${y}`).toBe(true);
}
const stored = (fileUrl: string) => readFileSync(path.resolve(__dirname, "../../.local-uploads", fileUrl));
const lastOrder = () =>
  prisma.order.findFirstOrThrow({ where: { phone: { contains: phoneDigits.slice(-6) } }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true } } } });

/** «Проверка», approval, the cart; the checkout at pickup. */
async function orderIt(page: Page) {
  await next(page).tap();
  await expect(step(page)).toHaveText("Проверка");
  await expect(page.locator('[data-studio-verify-puzzle="mousepad"]')).toBeVisible();
  await expect(page.locator("[data-studio-total]")).toHaveText(new RegExp(String(PRICE)), { timeout: 30_000 });
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
  await expect(page.locator("[data-studio-added]")).toBeVisible({ timeout: 60_000 });
  await checkout(page);
}
async function checkout(page: Page) {
  await page.goto("/shop/cos");
  await expect(page.getByText("Коврик для мыши с вашим фото").first()).toBeVisible();
  await page.goto("/shop/checkout");
  await page.locator("#co-name").fill("E2E Коврик");
  await page.locator("#co-phone").fill(`+3736${phoneDigits}`);
  await page.locator("#co-terms").check();
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/shop/checkout") && r.request().method() === "POST");
  await page.locator('form button[type="submit"]').tap();
  expect((await answer).status()).toBeLessThan(300);
  await expect(page).toHaveURL(/\/comanda\//, { timeout: 30_000 });
}

test("a very wide photo from the upload box opens in the editor; the file is 24 × 20 cm at 300 dpi, its middle", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`/shop/p/${SLUG}?lang=ru`);
  await expect(page.locator("h1")).toHaveText("Коврик для мыши с вашим фото");
  await expect(page.locator("[data-shop-mousepad-size]")).toContainText("23,5 × 19,5 см");
  await expect(page.locator("main")).not.toContainText(/мм|толщин/);
  await page.locator('#shop-artwork input[type="file"]').setInputFiles(await photo(6000, 2400, "wide.jpg"));
  await expect(step(page)).toHaveText("Оформление", { timeout: 30_000 });
  await expect(page.locator("[data-studio-personalise] [data-studio-puzzle-formats]")).toHaveAttribute("data-studio-puzzle-formats", "wide");
  await expect(page.locator("[data-studio-puzzle-edge]")).toContainText("2,5 мм");
  await orderIt(page);
  const order = await lastOrder();
  expect([Number(order.price), order.source, order.orderLines[0]!.productType]).toEqual([PRICE, "shop", "sublimation_print"]);
  await expectQuarters(stored(order.orderLines[0]!.files[0]!.fileUrl), 2835, 2362);
});

test("an upright photo in the Studio stands the pad up; the staff edit the order and the «Коврики» sheet has it at 24 × 20 cm", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.goto(`/shop/p/${SLUG}?lang=ru`);
  await page.getByRole("link", { name: /Создать в редакторе/ }).tap();
  await expect(step(page)).toHaveText("Дизайн", { timeout: 30_000 });
  await page.locator("[data-studio-start-photo]").setInputFiles(await photo(3024, 4032, "IMG_0002.jpg"));
  await expect(page.locator("[data-studio-personalise] [data-studio-puzzle-formats]")).toHaveAttribute("data-studio-puzzle-formats", "tall", { timeout: 30_000 });
  await orderIt(page);
  const order = await lastOrder();
  await expectQuarters(stored(order.orderLines[0]!.files[0]!.fileUrl), 2362, 2835);

  const staff = await browser.newPage({ viewport: { width: 1400, height: 900 }, isMobile: false, hasTouch: false });
  await staff.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  await staff.goto("/admin/login", { waitUntil: "load" });
  await staff.waitForFunction(() => document.body.classList.contains("hydrated"), undefined, { timeout: 60_000 });
  await staff.getByTestId("login-staff-toggle").click();
  await staff.getByTestId("admin-login-name").fill("e2e-superadmin@anvi.test");
  await staff.getByTestId("admin-login-password").fill("testpass123");
  await staff.getByTestId("admin-login-submit").click();
  await expect(staff).not.toHaveURL(/\/admin\/login/, { timeout: 20_000 });
  await staff.goto(`/admin/orders/${order.id}/edit`);
  await expect(staff.getByTestId("puzzle-artwork-size").first()).toHaveText("коврик 23,5 × 19,5 см, файл 24 × 20 см", { timeout: 30_000 });
  await staff.getByRole("button", { name: "Далее" }).click();
  const saved = staff.waitForResponse((r) => r.url().includes(order.id) && r.request().method() === "PATCH");
  await staff.getByRole("button", { name: "Сохранить" }).last().click();
  expect((await saved).status()).toBe(200);

  await prisma.order.update({ where: { id: order.id }, data: { isWorkshop: true, status: "SENT_TO_WORKSHOP" } });
  await staff.goto("/admin/workshop-board");
  await staff.getByPlaceholder(/номеру заказа/).fill(String(order.orderNumber));
  await expect(staff.getByTestId("mouse-pad-sheets-cta")).toHaveText("Коврики · 1 принт", { timeout: 40_000 });
  await staff.getByTestId("mouse-pad-sheets-cta").click();
  const dialog = staff.getByRole("dialog", { name: /Коврики/ });
  await expect(dialog).toContainText("1 лист A4");
  const download = staff.waitForEvent("download");
  await dialog.getByRole("button", { name: "Собрать и отправить" }).click();
  const pdf = await PDFDocument.load(readFileSync((await (await download).path())!));
  const cm = (pt: number): number => Math.round((pt / 72) * 2.54 * 100) / 100;
  const sheet = pdf.getPages()[0]!;
  expect([pdf.getPageCount(), cm(sheet.getWidth()), cm(sheet.getHeight())]).toEqual([1, 21, 29.7]);
  const raw = sheet.node.Contents()!;
  const streams = (raw instanceof PDFArray ? raw.asArray().map((r) => pdf.context.lookup(r)) : [raw]) as PDFRawStream[];
  const ops = streams.map((s) => new TextDecoder().decode(decodePDFRawStream(s).decode())).join("\n");
  expect([...ops.matchAll(/([\d.]+) 0 0 ([\d.]+) [\d.-]+ [\d.-]+ cm/g)].map((m) => [cm(Number(m[1])), cm(Number(m[2]))])).toEqual([[20, 24]]);
  await staff.close();
});

test("a ready 24 × 20 file goes to the cart as it is; a tiny photo is stopped with the reason", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto(`/shop/p/${SLUG}?lang=ru`);
  await page.locator('#shop-artwork input[type="file"]').setInputFiles(await photo(2835, 2362, "covoras.jpg"));
  await expect(page.locator("#shop-artwork")).toContainText("✓ covoras.jpg", { timeout: 30_000 });
  await page.getByRole("button", { name: "В корзину" }).last().tap();
  await expect.poll(() => page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '{"lines":[]}') as { lines: unknown[] }).lines.length, CART)).toBe(1);
  await checkout(page);
  expect(Number((await lastOrder()).price)).toBe(PRICE);

  await page.goto(`/shop/p/${SLUG}?lang=ru`);
  await page.locator('#shop-artwork input[type="file"]').setInputFiles(await photo(480, 360, "tiny.jpg"));
  await expect(step(page)).toHaveText("Оформление", { timeout: 30_000 });
  await expect(next(page)).toBeDisabled();
  await expect(page.locator("[data-studio-personalise]")).toContainText(/~\d\d dpi/);
});

test("«Показывать на сайте» off: no page, no tile, /mousepad sells nothing, a kept cart is refused", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(`/shop/p/${SLUG}?lang=ru`);
  await page.locator('#shop-artwork input[type="file"]').setInputFiles(await photo(2835, 2362, "covoras.jpg"));
  await expect(page.locator("#shop-artwork")).toContainText("✓ covoras.jpg", { timeout: 30_000 });
  await page.getByRole("button", { name: "В корзину" }).last().tap();
  await expect.poll(() => page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '{"lines":[]}') as { lines: unknown[] }).lines.length, CART)).toBe(1);
  await onSite(false);
  expect((await page.goto(`/shop/p/${SLUG}`))!.status()).toBe(404);
  await page.goto("/shop/cadouri?lang=ru");
  await expect(page.locator(`a[href*="${SLUG}"]`)).toHaveCount(0);
  await page.goto("/shop/checkout");
  await page.locator("#co-name").fill("E2E Коврик");
  await page.locator("#co-phone").fill(`+3736${phoneDigits}`);
  await page.locator("#co-terms").check();
  const submit = page.locator('form button[type="submit"]');
  if (await submit.isEnabled()) {
    const answer = page.waitForResponse((r) => r.url().endsWith("/api/shop/checkout") && r.request().method() === "POST");
    await submit.tap();
    expect((await answer).status()).toBe(422);
  }
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Пазл" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Коврик для мыши" })).toHaveCount(0);
  await page.goto("/mousepad");
  await expect(page.getByRole("status")).toContainText(/недоступ|нельзя/i);
  await expect(page.locator("[data-studio-start-photo]")).toHaveCount(0);
});

for (const [lang, title, next1] of [
  ["ro", "Mousepad cu fotografia ta", "Mai departe"],
  ["ru", "Коврик для мыши с вашим фото", "Далее"],
  ["en", "Mouse pad with your photo", "Next"],
] as const) {
  test(`a 320 px phone, ${lang}: the product page and the steps fit, in its language, never a puzzle`, async ({ page, context, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 320, height: 640 });
    await context.addCookies([{ name: "shop_lang", value: lang, url: baseURL! }]);
    await page.goto(`/shop/p/${SLUG}?lang=${lang}`);
    await expect(page.locator("h1")).toHaveText(title);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.goto(`/shop/studio/mousepad?slug=${SLUG}&new=1`);
    await expect(next(page)).toContainText(next1, { timeout: 30_000 });
    await expectNarrowLayoutFits(page);
    await page.locator("[data-studio-start-photo]").setInputFiles(await photo(2400, 1800, "a.jpg"));
    await expect(page.locator("[data-studio-personalise]")).toBeVisible({ timeout: 30_000 });
    await expectNarrowLayoutFits(page);
    await expect(page.locator("body")).not.toContainText(/puzzle|пазл/i);
    await next(page).tap();
    await expect(page.locator('[data-studio-verify-puzzle="mousepad"]')).toBeVisible();
    await expectNarrowLayoutFits(page);
    await page.getByRole("button", { name: /Fișierul de tipar|Файл для печати|Print file/ }).tap();
    await expect(page.locator("[data-studio-flat-edge]")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/puzzle|пазл/i);
  });
}

test("print.anvi.md: the tile, the steps, more pads than there are — the order waits for them", async ({ page }) => {
  test.setTimeout(180_000);
  await prisma.stockVariant.update({ where: { id: variantId }, data: { stockQuantity: 1 } });
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  await page.goto("/");
  await page.getByRole("button", { name: "Коврик для мыши" }).tap();
  await expect(next(page)).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/mousepad$/);
  await page.locator("[data-studio-start-photo]").setInputFiles(await photo(2100, 2900, "walk.jpg"));
  await expect(page.locator("[data-studio-personalise]")).toBeVisible({ timeout: 30_000 });
  await next(page).tap();
  await expect(page.locator("[data-studio-total]")).toHaveText(new RegExp(String(PRICE)));
  const more = page.getByRole("button", { name: /Увеличить|Больше|\+/ }).last();
  await more.tap();
  await expect(page.locator("[data-studio-total]")).toHaveText(new RegExp(String(2 * PRICE)));
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
  await page.locator('input[type="tel"]').first().fill(`069${phoneDigits.slice(-6)}`);
  await page.getByTestId("upload-gdpr-checkbox").check();
  const answer = page.waitForResponse((r) => r.url().endsWith("/api/orders") && r.request().method() === "POST");
  await page.getByTestId("walkin-submit").tap();
  expect((await answer).status()).toBe(201);
  await expect(page.getByText("Заказ отправлен")).toBeVisible({ timeout: 15_000 });
  const order = await lastOrder();
  expect(order.source).not.toBe("shop");
  expect([Number(order.price), order.needsProcurement]).toEqual([2 * PRICE, true]);
  await expectQuarters(stored(order.orderLines[0]!.files[0]!.fileUrl), 2362, 2835);
  await prisma.stockVariant.update({ where: { id: variantId }, data: { stockQuantity: 20 } });
});
