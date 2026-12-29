/**
 * E2E: mouse pads. Order #11978's case — a paper line with a 24 × 20 cm
 * picture becomes a pad through «Тип для выбранных», goes on the board and the
 * «Коврики» button makes an A4 sheet with the print exactly 20 × 24 cm as it
 * lies there; a picture of other proportions stops the wizard; a dealer picks
 * the pad and, without a dealer price, the order waits for the studio's price.
 * Uses the seeded card, or makes one with made-up numbers and removes it after.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { PDFArray, PDFDocument, decodePDFRawStream, type PDFRawStream } from "pdf-lib";
import sharp from "sharp";
import { MOUSE_PAD, seedMousePads } from "../../scripts/seed-mouse-pads";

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
const digits = Date.now().toString().slice(-7);
const staffPhone = `+3736${digits}`;

let prisma: PrismaClient;
let variantId = "";
let madeItem: string | null = null;
let before: { stockQuantity: unknown; dealerPrice: unknown; attributes: unknown; itemId: string } | null = null;
const orderIds: string[] = [];

test.beforeAll(async () => {
  test.skip(!isLocalDb, "local database only");
  prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  const there = await prisma.stockVariant.findUnique({ where: { sku: MOUSE_PAD.sku } });
  if (!there) await seedMousePads(prisma, true, { sellPrice: 111, dealerPrice: null, onShelf: 20 });
  const v = await prisma.stockVariant.findUniqueOrThrow({ where: { sku: MOUSE_PAD.sku }, include: { item: true } });
  variantId = v.id;
  if (there) before = { stockQuantity: v.stockQuantity, dealerPrice: v.dealerPrice, attributes: v.item.attributes, itemId: v.itemId };
  else madeItem = v.itemId;
  await prisma.stockVariant.update({ where: { id: v.id }, data: { stockQuantity: 20, dealerPrice: null } });
  await prisma.stockItem.update({ where: { id: v.itemId }, data: { attributes: { ...(v.item.attributes as object), sheetFormat: "a4" } } });
});

test.afterAll(async () => {
  if (!prisma) return;
  await prisma.stockMovement.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  if (madeItem) {
    await prisma.stockMovement.deleteMany({ where: { variantId } });
    await prisma.stockItem.delete({ where: { id: madeItem } });
  } else if (before) {
    await prisma.stockVariant.update({ where: { id: variantId }, data: { stockQuantity: before.stockQuantity as never, dealerPrice: before.dealerPrice as never } });
    await prisma.stockItem.update({ where: { id: before.itemId }, data: { attributes: before.attributes as never } });
  }
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

const picture = async (name: string, width: number, height: number) => ({
  name,
  mimeType: "image/jpeg",
  buffer: await sharp({ create: { width, height, channels: 3, background: "#2f6fb5" } }).jpeg().withMetadata({ density: 300 }).toBuffer(),
});

async function staffLogin(page: Page) {
  await page.goto("/admin/login", { waitUntil: "load" });
  await page.waitForFunction(() => document.body.classList.contains("hydrated"), undefined, { timeout: 60_000 });
  await page.getByTestId("login-staff-toggle").click();
  await page.getByTestId("admin-login-name").fill("e2e-superadmin@anvi.test");
  await page.getByTestId("admin-login-password").fill("testpass123");
  await page.getByTestId("admin-login-submit").click();
  await expect(page).not.toHaveURL(/\/admin\/login/, { timeout: 20_000 });
}

/** «Тип для выбранных» → «Коврики для мыши» → the card → «Применить», for every row. */
async function allRowsToPads(page: Page) {
  await page.getByLabel("Выбрать все").check();
  await page.getByText("Тип для выбранных", { exact: true }).locator("xpath=..").getByRole("button").first().click();
  await page.getByRole("combobox").last().fill("коврик");
  await page.getByRole("option", { name: /Коврики для мыши/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(MOUSE_PAD.sku) }).click();
  await page.getByRole("button", { name: "Применить" }).click();
}

/** Page and pictures of the PDF, cm. */
async function pdfSizes(bytes: Buffer) {
  const pdf = await PDFDocument.load(bytes);
  const cm = (pt: number): number => Math.round((pt / 72) * 2.54 * 100) / 100;
  return pdf.getPages().map((page) => {
    const raw = page.node.Contents()!;
    const streams = (raw instanceof PDFArray ? raw.asArray().map((r) => pdf.context.lookup(r)) : [raw]) as PDFRawStream[];
    const ops = streams.map((s) => new TextDecoder().decode(decodePDFRawStream(s).decode())).join("\n");
    const prints = [...ops.matchAll(/([\d.]+) 0 0 ([\d.]+) [\d.-]+ [\d.-]+ cm/g)].map((m) => [cm(Number(m[1])), cm(Number(m[2]))]);
    return { page: [cm(page.getWidth()), cm(page.getHeight())], prints };
  });
}

test("a paper line becomes a pad, the «Коврики» sheet has it at 24 × 20 cm; the stock is taken once", async ({ page }) => {
  test.setTimeout(150_000);
  await staffLogin(page);
  await page.goto("/admin/orders/new");
  await page.locator("input[type=file]").first().setInputFiles([await picture("covoras 24x20.jpg", 2835, 2362)]);
  await page.getByPlaceholder(/Телефон/).fill(staffPhone);
  await page.getByPlaceholder(/150/).first().fill("50");
  await page.getByRole("button", { name: "Далее" }).click();
  // Not a photo for an A4 sheet: the file stays as it is.
  await page.getByTestId("wizard-photo-step").getByRole("button", { name: "Как есть" }).click();
  await page.getByRole("button", { name: "Подтвердить и продолжить" }).last().click();
  const created = page.waitForResponse((r) => r.url().endsWith("/api/admin/orders") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Создать заказ" }).click();
  const { id, orderNumber } = (await (await created).json()) as { id: string; orderNumber: number };
  orderIds.push(id);
  const line = () => prisma.orderLine.findFirstOrThrow({ where: { orderId: id }, include: { files: true } });
  const fileId = (await line()).files[0]!.id;
  expect((await line()).productType).toBe("paper_print");

  await page.goto(`/admin/orders/${id}/edit`);
  await expect(page.getByText("covoras 24x20.jpg").first()).toBeVisible({ timeout: 30_000 });
  await allRowsToPads(page);
  await expect(page.getByTestId("puzzle-artwork-size")).toHaveText("коврик 23,5 × 19,5 см, файл 24 × 20 см");
  await expect(page.getByTestId("puzzle-artwork-note")).toHaveCount(0);
  await expect(page.getByTestId("artwork-exact-size")).toHaveCount(0);
  await page.getByRole("button", { name: "Далее" }).click();
  const saved = page.waitForResponse((r) => r.url().includes(id) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Сохранить" }).last().click();
  expect((await saved).status()).toBe(200);
  const pad = await line();
  expect([pad.productType, pad.files.map((f) => f.id)]).toEqual(["sublimation_print", [fileId]]);
  expect(Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id: variantId } })).stockQuantity)).toBe(19);

  await prisma.order.update({ where: { id }, data: { isWorkshop: true, status: "SENT_TO_WORKSHOP" } });
  await page.goto("/admin/workshop-board");
  // Only this order on the board: other tests' pads stay out of the sheet.
  await page.getByPlaceholder(/номеру заказа/).fill(String(orderNumber));
  await expect(page.getByTestId("mouse-pad-sheets-cta")).toHaveText("Коврики · 1 принт", { timeout: 40_000 });
  await page.getByTestId("mouse-pad-sheets-cta").click();
  const dialog = page.getByRole("dialog", { name: /Коврики/ });
  await expect(dialog).toContainText("1 лист A4");
  await expect(dialog).not.toContainText(/пазл|шар/i);
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Собрать и отправить" }).click();
  const pdf = await download;
  expect(pdf.suggestedFilename()).toMatch(/^mouse-pad-sheets_/);
  expect(await pdfSizes(readFileSync((await pdf.path())!))).toEqual([{ page: [21, 29.7], prints: [[20, 24]] }]);
  await expect(page.getByTestId("sheet-batch-result")).toContainText("Сохранён в историю", { timeout: 40_000 });
  expect((await prisma.workshopBatchLayout.findFirstOrThrow({ orderBy: { createdAt: "desc" } })).kind).toBe("mouse_pad");

  await page.goto("/admin/workshop-batches");
  await page.getByRole("tab", { name: "Коврики" }).click();
  await expect(page.locator("#workshop-batches-panel-mouse_pad")).toContainText(pdf.suggestedFilename(), { timeout: 20_000 });
});

test("a standing picture is turned and said so; other proportions stop the wizard", async ({ page }) => {
  test.setTimeout(90_000);
  await staffLogin(page);
  await page.goto("/admin/orders/new");
  await page.locator("input[type=file]").first().setInputFiles([await picture("wide.jpg", 3000, 1500), await picture("standing.jpg", 2362, 2835)]);
  await page.getByPlaceholder(/Телефон/).fill(staffPhone);
  await allRowsToPads(page);
  await expect(page.getByTestId("puzzle-artwork-note")).toHaveText(["Картинка лежит боком — повёрнуто"]);
  await expect(page.getByTestId("artwork-exact-size")).toHaveText([/Нужен макет 24 × 20 см/]);
  await expect(page.getByRole("button", { name: "Далее" })).toBeDisabled();
});

test("dealer: picks the pad; without a dealer price the order waits for the studio, no retail price shown", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/cabinet/login", { waitUntil: "load" });
  await page.locator("input:visible").first().fill("+37369000102");
  await page.locator("input[type=password]:visible").fill("testpass123");
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(/login/, { timeout: 20_000 });
  await page.goto("/cabinet/orders/new");
  await page.locator("input[type=file]").first().setInputFiles([await picture("dealer pad.jpg", 2835, 2362)]);
  await allRowsToPads(page);
  await expect(page.getByTestId("puzzle-artwork-size")).toHaveText("коврик 23,5 × 19,5 см, файл 24 × 20 см");
  await expect(page.locator("main")).not.toContainText("111");
  await page.getByRole("button", { name: "Далее" }).click();
  // The confirm step prices the order first with a dry run of the same request.
  const created = page.waitForResponse(
    (r) => r.url().endsWith("/api/cabinet/orders") && r.request().method() === "POST" && (r.request().postDataJSON() as { dryRun?: boolean }).dryRun !== true,
  );
  await expect(page.getByText("Цену назначит студия")).toBeVisible();
  await page.getByRole("button", { name: "Создать заказ" }).click();
  const res = await created;
  const body = (await res.json()) as { id: string; price: number | null };
  expect(res.status()).toBe(201);
  orderIds.push(body.id);
  expect(body.price).toBeNull();
});
