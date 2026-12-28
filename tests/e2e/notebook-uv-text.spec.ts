/**
 * E2E: text on the walk-in notebook (UV, white ink under every printed dot),
 * after order #12322: no shadow to choose, navy on a blue cover is warned
 * about without stopping the order, and an automatic caption stays readable on
 * another cover. A sublimation mug keeps its shadow. Makes its own stock items
 * in the LOCAL database and removes them after.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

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
const STAMP = Date.now();
const BLUE = `E2E-NB-BLUE-${STAMP}`;
const LIGHT = `E2E-NB-LIGHT-${STAMP}`;
const MUG = `E2E-NB-MUG-${STAMP}`;
let prisma: PrismaClient;

test.use({ viewport: { width: 1440, height: 900 } });

test.beforeAll(async () => {
  test.skip(!isLocalDb, "local database only");
  prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  const make = async (code: string, sku: string, attributes: Record<string, string | number>) => {
    const category = await prisma.stockCategory.findUniqueOrThrow({ where: { code } });
    await prisma.stockItem.create({
      data: { categoryId: category.id, sku, nameRo: sku, nameRu: sku, nameEn: sku, attributes, variants: { create: { sku, sellPrice: 200, stockQuantity: 5 } } },
    });
  };
  await make("notebooks", BLUE, { printWidthCm: 14, printHeightCm: 21.4, printDpi: 300, coverColorHex: "#17579a" });
  await make("notebooks", LIGHT, { printWidthCm: 14, printHeightCm: 21.4, printDpi: 300, coverColorHex: "#ece8dd" });
  await make("mugs", MUG, { printWidthCm: 18, printHeightCm: 7, printDpi: 300, bodyColorHex: "#ffffff" });
});

test.afterAll(async () => {
  if (!prisma) return;
  await prisma.stockItem.deleteMany({ where: { sku: { in: [BLUE, LIGHT, MUG] } } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

const next = (page: Page) => page.locator("[data-constructor-next]");
const model = (page: Page, sku: string) => page.locator(`[data-walkin-model="sku-${sku.toLowerCase()}"]`);
const lost = (page: Page) => page.getByText("Цвет сливается с фоном");

/** Model → a caption without a photo → the full editor with a new text selected. */
async function openEditor(page: Page, href: string, sku: string, template: string): Promise<void> {
  await page.goto(href);
  await model(page, sku).click();
  await next(page).click();
  await page.locator("[data-studio-start-name]").fill("Анна");
  await page.locator(`[data-studio-template="${template}"]`).click({ timeout: 30_000 });
  await next(page).click();
  await page.locator("[data-studio-personalise-edit]").click();
  await page.getByRole("button", { name: "Текст", exact: true }).click();
  await page.getByRole("button", { name: "Добавить текст" }).click();
}

test("notebook: no shadow and no opacity to choose; navy on blue warns and does not stop", async ({ page }) => {
  test.setTimeout(90_000);
  await openEditor(page, "/notebook", BLUE, "foto-panorama");
  const props = page.locator("[data-studio-side]");
  await expect(props.getByText("Обводка", { exact: false }).first()).toBeVisible();
  await expect(props.getByText("Тень", { exact: true })).toHaveCount(0);
  await expect(props.getByText("Поворот", { exact: true })).toBeVisible();
  await expect(props.getByText("Прозрачность", { exact: true })).toHaveCount(0);
  // White on the blue cover by itself, also over the empty photo spot (its own words: a sample is not printed, so not checked).
  await props.locator("textarea").fill("Мария");
  await expect(props.locator('input[type="color"]').first()).toHaveValue("#ffffff");
  await expect(lost(page)).toHaveCount(0);
  await props.locator('input[type="color"]').first().fill("#14213d");
  await expect(lost(page).first()).toBeVisible();
  await page.locator("[data-studio-continue]").click();
  await expect(lost(page).first()).toBeVisible();
  await expect(next(page)).toBeEnabled();
});

test("notebook: the caption reads on another cover", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/notebook");
  await model(page, LIGHT).click();
  await next(page).click();
  await page.locator("[data-studio-start-name]").fill("Анна");
  await page.locator('[data-studio-template="foto-panorama"]').click({ timeout: 30_000 });
  await next(page).click();
  await expect(page.locator("[data-studio-slot-text]").first()).toHaveValue("Анна");
  await page.locator('[data-constructor-step="model"]').click();
  await model(page, BLUE).click();
  await next(page).click();
  await next(page).click();
  await expect(page.locator("[data-studio-slot-text]").first()).toHaveValue("Анна");
  await expect(next(page)).toBeEnabled();
  await expect(lost(page)).toHaveCount(0);
});

test("mug: the shadow and the opacity are still offered", async ({ page }) => {
  test.setTimeout(90_000);
  await openEditor(page, "/mug", MUG, "foto-panorama");
  await expect(page.locator("[data-studio-side]").getByText("Тень", { exact: true })).toBeVisible();
  await expect(page.locator("[data-studio-side]").getByText("Прозрачность", { exact: true })).toBeVisible();
});
