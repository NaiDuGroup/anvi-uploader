/**
 * E2E: an order logged as «Печать на бумаге» with a PDF of many pages (prod
 * #11960) is reopened and made a calendar: every page a design, collated on a
 * spiral, size, paper and number of calendars read from the order comment.
 */
import { PrismaClient } from "@prisma/client";
import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

const prisma = new PrismaClient();
const orderIds: string[] = [];
const paperName = `E2E calendar A4+ 200gr mat ${Date.now()}`;
let paperId = "";

test.afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  const items = await prisma.stockItem.findMany({ where: { legacyKind: "sheet_paper", legacyId: paperId }, select: { id: true } });
  await prisma.stockMovement.deleteMany({ where: { variant: { itemId: { in: items.map((i) => i.id) } } } });
  await prisma.sheetPaper.deleteMany({ where: { id: paperId } });
  await prisma.stockItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } });
  await prisma.$disconnect();
});

test("a paper line with a 3-page PDF becomes a calendar on a spiral", async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  const login = await page.request.post("/api/auth/login", { data: { name: "e2e-superadmin@anvi.test", password: "testpass123" } });
  expect(login.ok()).toBe(true);
  const paper = await page.request.post("/api/admin/sheet-papers", {
    data: { name: paperName, gsm: 200, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 8 },
  });
  paperId = ((await paper.json()) as { item: { id: string } }).item.id;

  const doc = await PDFDocument.create();
  for (let i = 0; i < 3; i++) doc.addPage([(214 * 72) / 25.4, (301 * 72) / 25.4]);
  await page.goto("/admin/orders/new");
  await page.locator("input[type=file]").first().setInputFiles([{ name: "Calendar.pdf", mimeType: "application/pdf", buffer: Buffer.from(await doc.save()) }]);
  await page.getByPlaceholder(/Телефон/).fill(`+3736${Date.now().toString().slice(-7)}`);
  await page.locator("textarea").first().fill("Календарь вертикальный на а4, 7 штук, 200g mat");
  await page.getByRole("button", { name: "Далее" }).click();
  const created = page.waitForResponse((r) => r.url().endsWith("/api/admin/orders") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Создать заказ" }).click();
  const { id } = (await (await created).json()) as { id: string };
  orderIds.push(id);
  const line = () => prisma.orderLine.findFirstOrThrow({ where: { orderId: id }, include: { files: true } });
  const before = await line();
  expect(before.productType).toBe("paper_print");

  await page.goto(`/admin/orders/${id}/edit`);
  await expect(page.getByTestId("line-type-hint")).toContainText("Похоже на календарь", { timeout: 30_000 });
  await page.getByRole("button", { name: "Собрать календарь" }).click();
  await expect(page.getByTestId("card-pack-summary")).toContainText("Календарь: 7 шт × 3 листа, пружина сверху · 21 лист A4+");
  await expect(page.getByTestId("card-pack-spiral-zone")).toHaveCount(1);
  await page.getByRole("button", { name: "Всё верно" }).click();
  await page.getByRole("button", { name: "Далее" }).click();
  const saved = page.waitForResponse((r) => r.url().includes(id) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Сохранить" }).last().click();
  expect((await saved).status()).toBe(200);

  const after = await line();
  expect([after.id, after.productType]).toEqual([before.id, "postcard"]);
  expect(after.files.map((f) => [f.fileName, f.copies]).sort()).toEqual([1, 2, 3].map((n) => [`Calendar - ${n}.pdf`, 7]));
  expect(after.businessCardLineData).toMatchObject({
    sheetsUsed: 21,
    quantity: 21,
    paperSnapshot: { gsm: 200 },
    postcard: { pack: { assembly: { binding: "spiral", edge: "top" } } },
    sheetPricing: { bindingMdl: 175 },
  });
});
