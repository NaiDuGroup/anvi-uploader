/**
 * Workshop board: modals opened from the pinned headers sit on the screen.
 *
 * Regression 2026-12-17: «Раскладка UV-DTF» was rendered inside the sticky
 * «UV · Плёнка UV-DTF» header whose `backdrop-filter` made it the containing
 * block of the fixed modal — the modal started above the screen, its title and
 * close button out of reach (desktop and phone). Board modals now go to <body>.
 *
 * Seeds three UV-DTF sticker lines (sent to the workshop) in the local test DB.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page, type Locator } from "@playwright/test";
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

const WORKSHOP = { name: "e2e-workshop@anvi.test", password: "testpass123" };
const UV_DTF_LINE = JSON.parse(
  readFileSync(path.resolve(__dirname, "../fixtures/uv-dtf-stickers-line.json"), "utf8"),
) as object;

function directUvLine(): object {
  const { technique: _technique, ...rest } = UV_DTF_LINE as Record<string, unknown>;
  void _technique;
  return { ...rest, source: "client", clientItem: { notes: null, description: "E2E оргстекло", itemWidthCm: 10, itemHeightCm: 10 } };
}

async function loginAs(page: Page, user: { name: string; password: string }) {
  await page.context().clearCookies();
  await page.addInitScript(() => {
    localStorage.setItem("print-upload-lang", "ru");
    localStorage.setItem("workshop-board-line-status-tip", "dismissed");
  });
  await page.goto("/admin/login", { waitUntil: "load", timeout: 90_000 });
  await page
    .waitForFunction(() => document.body.classList.contains("hydrated"), { timeout: 60_000, polling: 500 })
    .catch(() => page.evaluate(() => document.body.classList.add("hydrated")));
  await page.getByTestId("login-staff-toggle").click();
  await page.getByTestId("admin-login-name").fill(user.name);
  await page.getByTestId("admin-login-password").fill(user.password);
  await page.getByTestId("admin-login-submit").click();
  await expect(page).not.toHaveURL(/\/admin\/login/, { timeout: 20_000 });
}

/** The element is fully inside the viewport. */
async function expectOnScreen(page: Page, el: Locator) {
  await expect(el).toBeVisible();
  const box = await el.boundingBox();
  const vp = page.viewportSize()!;
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height + 1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 1);
}

/** Opens «Раскладка UV-DTF» from the pinned item header and checks title + close are on screen. */
async function checkFilmModal(page: Page) {
  const header = page.locator("[data-board-section-header]", { hasText: "Плёнка UV-DTF" });
  await expect(header).toBeVisible({ timeout: 30_000 });
  // Scroll so the header is pinned (the case that broke), then open the modal from it.
  await page.evaluate(() => window.scrollTo(0, 600));
  await header.getByRole("button", { name: "Раскладка UV-DTF" }).click();
  const dialog = page.getByRole("dialog", { name: /UV-DTF/ });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  // The dialog lives in <body>, not in the header.
  expect(await dialog.evaluate((el) => el.closest("[data-board-section-header]") === null)).toBe(true);
  await expectOnScreen(page, dialog.locator("h2").first());
  const close = dialog.getByRole("button", { name: "Закрыть" }).first();
  await expectOnScreen(page, close);
  await close.click();
  await expect(dialog).toHaveCount(0);
}

test.describe("workshop board: header modals on screen", () => {
  test.skip(!isLocalDb, "needs the local test database to seed UV-DTF lines");
  test.setTimeout(120_000);

  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  const orderIds: string[] = [];
  let runId = "";

  test.beforeAll(async () => {
    const workshop = await prisma.user.findFirst({ where: { name: WORKSHOP.name }, select: { id: true } });
    const run = `8${Math.floor(100000 + Math.random() * 900000)}`;
    runId = run;
    for (let i = 0; i < 3; i++) {
      const order = await prisma.order.create({
        data: {
          phone: `+373${run}${i}`,
          clientName: `E2E UV-DTF ${run}-${i + 1}`,
          productType: "uv_print",
          status: "SENT_TO_WORKSHOP",
          isWorkshop: true,
          sentToWorkshopBy: workshop?.id ?? null,
          publicToken: `e2e-uvdtf-${run}-${i}-${Math.random().toString(36).slice(2)}`,
          expiresAt: new Date(Date.now() + 7 * 86_400_000),
        },
      });
      orderIds.push(order.id);
      await prisma.orderLine.create({
        data: { orderId: order.id, sortOrder: 0, productType: "uv_print", uvLineData: UV_DTF_LINE },
      });
    }
    // One waiting sublimation mug with its file: «Собрать · 1 кружка» is active.
    const mugOrder = await prisma.order.create({
      data: {
        phone: `+373${run}9`,
        clientName: `E2E кружка ${run}`,
        productType: "mug",
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
        sentToWorkshopBy: workshop?.id ?? null,
        publicToken: `e2e-mug-${run}-${Math.random().toString(36).slice(2)}`,
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
      },
    });
    orderIds.push(mugOrder.id);
    const mugLine = await prisma.orderLine.create({
      data: {
        orderId: mugOrder.id,
        sortOrder: 0,
        productType: "mug",
        mugProductSnapshot: {
          id: "12345678-1234-4234-8234-123456789012",
          sku: "E2E-MUG-WHITE",
          nameRo: "Cană albă",
          nameRu: "Белая кружка",
          nameEn: "White mug",
          imageUrl: null,
          bodyColorHex: "#ffffff",
          handleColorHex: "#ffffff",
          innerColorHex: null,
        },
      },
    });
    await prisma.file.create({
      data: {
        orderId: mugOrder.id,
        orderLineId: mugLine.id,
        fileUrl: `uploads/e2e-mug-${run}.png`,
        fileName: "e2e-mug.png",
        copies: 1,
        color: "color",
      },
    });
  });

  test.afterAll(async () => {
    for (const id of orderIds) {
      await prisma.order
        .delete({ where: { id } })
        .catch(() => prisma.order.update({ where: { id }, data: { deletedAt: new Date() } }))
        .catch(() => {});
    }
    await prisma.$disconnect();
  });

  test("desktop 1440: «Раскладка UV-DTF» title and close button are on screen", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAs(page, WORKSHOP);
    await page.goto("/admin/workshop-board");
    await page.getByTestId("queue-row-i:uv_print:uv_dtf").click({ timeout: 60_000 });
    await checkFilmModal(page);
  });

  test("phone 375: «Раскладка UV-DTF» title and close button are on screen", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginAs(page, WORKSHOP);
    await page.goto("/admin/workshop-board");
    await page.getByTestId("queue-chip-s:uv_print").click({ timeout: 60_000 });
    const film = page.getByTestId("queue-chip-i:uv_print:uv_dtf");
    if (await film.isVisible().catch(() => false)) await film.click();
    else {
      // UV holds only the film: its section header is the film header.
      await expect(page.locator("[data-board-section-header]", { hasText: "Плёнка UV-DTF" })).toBeVisible();
    }
    await checkFilmModal(page);
  });

  test("«Раскладка UV-DTF» stays open with its ticks when a refresh adds a second UV item", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAs(page, WORKSHOP);
    await page.goto("/admin/workshop-board");
    // Only this run's orders: UV holds just the film, its actions sit in the section header.
    await page.getByPlaceholder(/Поиск по телефону/).first().fill(runId);
    const header = page.locator("[data-board-section-header]", { hasText: "Плёнка UV-DTF" });
    await expect(header).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("[data-board-item-header]")).toHaveCount(0);
    await header.getByRole("button", { name: "Раскладка UV-DTF" }).click();
    const dialog = page.getByRole("dialog", { name: /UV-DTF/ });
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    const boxes = dialog.getByRole("checkbox");
    await expect(boxes).toHaveCount(3);
    await boxes.nth(1).uncheck();
    await expect(boxes.nth(1)).not.toBeChecked();

    // A direct-UV line of the same run arrives: «Прочие» joins the film in UV.
    const workshop = await prisma.user.findFirst({ where: { name: WORKSHOP.name }, select: { id: true } });
    const order = await prisma.order.create({
      data: {
        phone: `+373${runId}7`,
        clientName: `E2E UV-DTF ${runId}-direct`,
        productType: "uv_print",
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
        sentToWorkshopBy: workshop?.id ?? null,
        publicToken: `e2e-uvdirect-${runId}-${Math.random().toString(36).slice(2)}`,
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
      },
    });
    orderIds.push(order.id);
    await prisma.orderLine.create({
      data: {
        orderId: order.id,
        sortOrder: 0,
        productType: "uv_print",
        // Direct UV on the client's item (no «technique»): the «Прочие» item.
        uvLineData: directUvLine(),
      },
    });
    // The 10 s board poll brings it: item sub-headers appear, the modal is still there with the same ticks.
    await expect(page.locator("[data-board-item-header]")).toHaveCount(2, { timeout: 40_000 });
    await expect(dialog).toBeVisible();
    await expect(boxes).toHaveCount(3);
    await expect(boxes.nth(1)).not.toBeChecked();
    await expect(boxes.nth(0)).toBeChecked();
  });

  test("a search with no results says so and clears in one click", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAs(page, WORKSHOP);
    await page.goto("/admin/workshop-board");
    await expect(page.getByTestId("queue-row-all")).toBeVisible({ timeout: 60_000 });
    const box = page.getByPlaceholder(/Поиск по телефону/).first();
    await box.fill("zz-nothing-e2e-qq");
    const nothing = page.getByTestId("board-search-nothing");
    await expect(nothing).toHaveText("Ничего не найдено по «zz-nothing-e2e-qq»", { timeout: 30_000 });
    await expect(page.getByText(/Очередь цеха пуста/)).toHaveCount(0);
    await page.getByRole("button", { name: "Очистить поиск" }).last().click();
    await expect(box).toHaveValue("");
    await expect(page.getByTestId("queue-row-all")).toBeVisible({ timeout: 30_000 });
  });

  test("phone 375: «Собрать» close button sits beside the title, never on it", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginAs(page, WORKSHOP);
    await page.goto("/admin/workshop-board");
    await page.getByTestId("queue-chip-s:sublimation_print").click({ timeout: 60_000 });
    const mugChip = page.getByTestId("queue-chip-i:sublimation_print:mug");
    if (await mugChip.isVisible().catch(() => false)) await mugChip.click();
    await page.getByRole("button", { name: /Собрать · \d+ круж/ }).first().click();
    const dialog = page.getByRole("dialog").first();
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    const title = dialog.locator("h2").first();
    const close = dialog.getByRole("button", { name: "Закрыть" }).first();
    await expectOnScreen(page, title);
    await expectOnScreen(page, close);
    const t = (await title.boundingBox())!;
    const c = (await close.boundingBox())!;
    // A comfortable tap target, clear of the title text, level with its first line.
    expect(c.width).toBeGreaterThanOrEqual(40);
    expect(c.height).toBeGreaterThanOrEqual(40);
    expect(t.x + t.width).toBeLessThanOrEqual(c.x - 4);
    expect(Math.abs(c.y + c.height / 2 - (t.y + 14))).toBeLessThanOrEqual(10);
    await close.click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("«Собрать макет» (roll layout) opens on screen and closes", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await loginAs(page, WORKSHOP);
    await page.goto("/admin/workshop-board");
    await expect(page.getByTestId("queue-chip-all")).toBeVisible({ timeout: 60_000 });
    const btn = page.getByRole("button", { name: /^Собрать макет$/ }).first();
    if (!(await btn.isVisible().catch(() => false))) {
      test.info().annotations.push({ type: "skip-reason", description: "No LF group on the board" });
      return;
    }
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    const dialog = page.getByRole("dialog").first();
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await expectOnScreen(page, dialog.locator("h2").first());
    await dialog.getByRole("button", { name: /закрыть|close/i }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
