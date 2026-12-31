/**
 * Workshop board: only lines have a status to change (owner, 2026-12-30).
 * The order-level menu is gone from the board; the order still walks its whole
 * way: the workshop phase follows the lines, the hand-over is set in the
 * orders list.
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
const PASSWORD = "testpass123";
const UV_LINE = JSON.parse(
  readFileSync(path.resolve(__dirname, "../fixtures/uv-dtf-stickers-line.json"), "utf8"),
) as object;

async function loginAs(page: Page, name: string) {
  await page.context().clearCookies();
  await page.addInitScript(() => {
    localStorage.setItem("print-upload-lang", "ru");
  });
  await page.goto("/admin/login", { waitUntil: "load", timeout: 90_000 });
  await page
    .waitForFunction(() => document.body.classList.contains("hydrated"), { timeout: 60_000, polling: 500 })
    .catch(() => page.evaluate(() => document.body.classList.add("hydrated")));
  await page.getByTestId("login-staff-toggle").click();
  await page.getByTestId("admin-login-name").fill(name);
  await page.getByTestId("admin-login-password").fill(PASSWORD);
  await page.getByTestId("admin-login-submit").click();
  await expect(page).not.toHaveURL(/\/admin\/login/, { timeout: 20_000 });
}

test.describe("workshop board: line statuses only", () => {
  test.skip(!isLocalDb, "needs the local test database to seed an order");
  test.setTimeout(180_000);

  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  let orderId = "";
  let phone = "";
  let lineIds: string[] = [];

  test.beforeEach(async () => {
    const workshop = await prisma.user.findFirst({ where: { name: "e2e-workshop@anvi.test" }, select: { id: true } });
    const run = `${Math.floor(1000000 + Math.random() * 9000000)}`;
    phone = `+3737${run}`;
    const order = await prisma.order.create({
      data: {
        phone,
        clientName: `E2E статусы ${run}`,
        productType: "uv_print",
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
        sentToWorkshopBy: workshop?.id ?? null,
        publicToken: `e2e-linestatus-${run}-${Math.random().toString(36).slice(2)}`,
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
      },
    });
    orderId = order.id;
    lineIds = [];
    for (let i = 0; i < 2; i++) {
      const l = await prisma.orderLine.create({
        data: { orderId, sortOrder: i, productType: "uv_print", uvLineData: UV_LINE },
      });
      lineIds.push(l.id);
    }
  });

  test.afterEach(async () => {
    await prisma.order
      .delete({ where: { id: orderId } })
      .catch(() => prisma.order.update({ where: { id: orderId }, data: { deletedAt: new Date() } }))
      .catch(() => {});
  });
  test.afterAll(() => prisma.$disconnect());

  const orderStatus = async () =>
    (await prisma.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } })).status;
  const expectOrder = (status: string) => expect.poll(orderStatus, { timeout: 20_000 }).toBe(status);
  const expectLines = (...statuses: string[]) =>
    expect
      .poll(
        async () =>
          (
            await prisma.orderLine.findMany({
              where: { orderId },
              orderBy: { sortOrder: "asc" },
              select: { productionStatus: true },
            })
          ).map((l) => l.productionStatus),
        { timeout: 20_000 },
      )
      .toEqual(statuses);

  async function openBoard(page: Page) {
    await page.goto("/admin/workshop-board");
    await expect(page.getByTestId(`line-status-controls-${lineIds[0]}`)).toBeVisible({ timeout: 60_000 });
  }

  for (const user of ["e2e-workshop@anvi.test", "e2e-superadmin@anvi.test"]) {
    test(`${user}: no order-level status menu on the board, desktop and phone`, async ({ page }) => {
      await loginAs(page, user);
      for (const size of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
        await page.setViewportSize(size);
        await openBoard(page);
        await expect(page.locator('[data-testid^="order-status-trigger-"]')).toHaveCount(0);
        await expect(page.getByText("Весь заказ:")).toHaveCount(0);
        await expect(page.getByTestId(`line-mark-printing-${lineIds[0]}`)).toBeVisible();
        // The tip no longer explains the removed menu.
        await expect(page.getByTestId("line-status-tip")).not.toContainText("Весь заказ");
      }
    });
  }

  test("the order follows its lines, then leaves the board through the orders list", async ({ page }) => {
    await loginAs(page, "e2e-workshop@anvi.test");
    await openBoard(page);
    const [a, b] = lineIds as [string, string];

    await page.getByTestId(`line-mark-printing-${a}`).click();
    await expectLines("PRINTING", "WAITING");
    await expectOrder("WORKSHOP_PRINTING");

    await page.getByTestId(`line-mark-done-${a}`).click();
    await expectLines("DONE", "WAITING");
    await expectOrder("WORKSHOP_PRINTING");

    await page.getByTestId(`line-mark-done-${b}`).click();
    await expectLines("DONE", "DONE");
    await expectOrder("WORKSHOP_READY");

    // One step back and forward again.
    await page.getByTestId(`line-undo-${b}`).click();
    await expectLines("DONE", "PRINTING");
    await expectOrder("WORKSHOP_PRINTING");
    await page.getByTestId(`line-mark-done-${b}`).click();
    await expectOrder("WORKSHOP_READY");

    // Hand-over: the orders list keeps the order-level menu for the workshop.
    await page.goto("/admin/orders");
    await page.getByTestId("admin-search").fill(phone);
    const trigger = page.getByTestId(`order-status-trigger-table-${orderId}`);
    await expect(trigger).toBeVisible({ timeout: 30_000 });
    await trigger.click();
    await page.getByTestId("status-option-RETURNED_TO_STUDIO").click();
    await expectOrder("RETURNED_TO_STUDIO");
    await expectLines("DONE", "DONE");

    // Off the active board; among the finished ones it shows a plain label.
    await page.goto("/admin/workshop-board");
    await expect(page.locator("main")).toBeVisible({ timeout: 30_000 });
    const finished = page.getByRole("checkbox", { name: "Показать завершённые" });
    await expect(finished).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId(`line-status-controls-${a}`)).toHaveCount(0);
    await finished.check();
    const label = page.getByTestId(`board-order-status-${orderId}`).first();
    await expect(label).toHaveText("Передан в студию", { timeout: 30_000 });
    expect(await label.evaluate((el) => el.tagName)).toBe("SPAN");
    await expect(page.locator('[data-testid^="order-status-trigger-"]')).toHaveCount(0);
  });

  test("an order with a problem comes back to the board with its printed lines still printed", async ({ page }) => {
    await loginAs(page, "e2e-workshop@anvi.test");
    await openBoard(page);
    const [a, b] = lineIds as [string, string];
    await page.getByTestId(`line-mark-done-${a}`).click();
    await expectLines("DONE", "WAITING");

    const openMenu = async () => {
      await page.goto("/admin/orders");
      await page.getByTestId("admin-search").fill(phone);
      const trigger = page.getByTestId(`order-status-trigger-table-${orderId}`);
      await expect(trigger).toBeVisible({ timeout: 30_000 });
      await trigger.click();
    };
    await openMenu();
    await page.getByTestId("status-option-ISSUE").click();
    const modal = page.locator("div.max-w-md", { has: page.locator("button.bg-red-600") });
    await modal.locator("button.text-left").first().click();
    await modal.locator("button.bg-red-600").click();
    await expectOrder("ISSUE");

    await openMenu();
    await page.getByTestId("status-option-SENT_TO_WORKSHOP").click();
    await expectOrder("WORKSHOP_PRINTING");
    await expectLines("DONE", "WAITING");

    await openBoard(page);
    await expect(page.getByTestId(`line-status-${a}`)).toHaveAttribute("data-status", "DONE");
    await expect(page.getByTestId(`line-mark-printing-${b}`)).toBeVisible();
  });
});
