/**
 * E2E: «Объединить в один заказ» in the orders list — the hint of the same
 * phone opens the window, the window closes by button only, the merge leaves
 * one row, the old number finds it. Works in the LOCAL database only.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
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

test.describe("merge orders", () => {
  test.skip(!isLocalDb, "local database only");
  test.setTimeout(120_000);
  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  const phone = `+3736${String(Date.now()).slice(-7)}`;
  let userId = "";

  test.afterAll(async () => {
    await prisma.order.deleteMany({ where: { phone, mergedIntoId: null } });
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  test("hint → window → one order; the old number finds it", async ({ page, context, baseURL }) => {
    const token = randomBytes(32).toString("hex");
    const user = await prisma.user.create({
      data: {
        name: `e2e-merge-${Date.now()}@anvi.test`,
        role: "admin",
        password: "x",
        sessions: { create: { token, expiresAt: new Date(Date.now() + 3_600_000) } },
      },
    });
    userId = user.id;
    const orders = [];
    for (const price of [189, 100]) {
      orders.push(
        await prisma.order.create({
          data: {
            phone,
            price,
            notes: "Pachet cadou",
            source: "studio",
            publicToken: randomBytes(12).toString("hex"),
            expiresAt: new Date(Date.now() + 86_400_000),
            orderLines: { create: { productType: "paper_print", sortOrder: 0 } },
          },
        }),
      );
    }
    const [a, b] = orders as [(typeof orders)[number], (typeof orders)[number]];
    await context.addCookies([{ name: "admin_session", value: token, url: baseURL! }]);
    await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));

    await page.goto(`/admin/orders?q=${encodeURIComponent(phone)}`);
    const hint = page.getByTestId("order-merge-same-phone").filter({ visible: true }).first();
    await expect(hint).toBeVisible({ timeout: 60_000 });
    await hint.click();
    const dialog = page.getByTestId("order-merge-dialog");
    await expect(dialog.getByTestId(`order-merge-item-${a.orderNumber}`)).toBeVisible();
    await expect(dialog.getByTestId(`order-merge-item-${b.orderNumber}`)).toBeVisible();
    await expect(dialog.getByTestId("order-merge-total")).toContainText("289");
    // Closes by button only.
    await page.mouse.click(3, 3);
    await expect(dialog).toBeVisible();

    await dialog.getByTestId("order-merge-confirm").dblclick();
    await expect(dialog).toBeHidden({ timeout: 30_000 });
    await expect
      .poll(() => prisma.orderLine.count({ where: { orderId: a.id } }))
      .toBe(2);

    await page.goto(`/admin/orders?q=${b.orderNumber}`);
    await expect(page.getByTestId(`order-merge-select-${a.orderNumber}`).filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId(`order-merge-select-${b.orderNumber}`)).toHaveCount(0);
  });
});
