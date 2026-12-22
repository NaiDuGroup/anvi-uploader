/**
 * E2E: an archive of CD covers in two sizes (prod #12045: 240 × 120 one-sided,
 * 151 × 118 with an inlay behind each) becomes two pack rows with their own
 * sizes; «Точный размер» and the head-up back are proposed, saved and there
 * again when the order is opened.
 */
import { PrismaClient } from "@prisma/client";
import { test, expect } from "@playwright/test";
import { zipSync } from "fflate";
import sharp from "sharp";

const prisma = new PrismaClient();
const orderIds: string[] = [];
let paperId = "";

test.afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  const items = await prisma.stockItem.findMany({ where: { legacyKind: "sheet_paper", legacyId: paperId }, select: { id: true } });
  await prisma.stockMovement.deleteMany({ where: { variant: { itemId: { in: items.map((i) => i.id) } } } });
  await prisma.sheetPaper.deleteMany({ where: { id: paperId } });
  await prisma.stockItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } });
  await prisma.$disconnect();
});

const jpg = async (w: number, h: number, colour: string): Promise<Uint8Array> =>
  new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: colour } }).withMetadata({ density: 300 }).jpeg().toBuffer());

test("an archive of two sizes becomes two packs, the exact size survives save and reopen", async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  const login = await page.request.post("/api/auth/login", { data: { name: "e2e-superadmin@anvi.test", password: "testpass123" } });
  expect(login.ok()).toBe(true);
  const paper = await page.request.post("/api/admin/sheet-papers", {
    data: { name: `E2E covers A4+ 150gr ${Date.now()}`, gsm: 150, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 8 },
  });
  paperId = ((await paper.json()) as { item: { id: string } }).item.id;

  const entries: Record<string, Uint8Array> = {};
  for (const [i, colour] of ["#a33", "#33a"].entries()) {
    const dir = `Covers 150g/Covers ${i + 1}`;
    entries[`${dir}/240x120.jpg`] = await jpg(2835, 1417, colour);
    entries[`${dir}/151x118/151x118.jpg`] = await jpg(1783, 1394, colour);
    entries[`${dir}/151x118/151x118 - inaly.jpg`] = await jpg(1783, 1394, colour);
  }
  await page.goto("/admin/orders/new");
  await page.getByTestId("card-pack-pick").locator("input").setInputFiles([{ name: "Covers 150g.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(entries)) }]);
  const editors = page.getByTestId("card-pack-editor");
  await expect(editors).toHaveCount(2, { timeout: 30_000 });
  await expect(editors.nth(0)).toContainText("24×12 см");
  await expect(editors.nth(1)).toContainText("15,1×11,8 см");
  for (const i of [0, 1]) {
    await expect(editors.nth(i)).toContainText("В архиве разные размеры");
    await expect(editors.nth(i)).toContainText("вкладыш CD (inlay)");
    await expect(editors.nth(i).getByTestId("card-pack-exact-size")).toBeChecked();
  }
  await expect(editors.nth(0).getByTestId("card-pack-back-turn")).toHaveCount(0);
  await expect(editors.nth(1).getByRole("button", { name: "Головой вверх, как книга" })).toHaveAttribute("aria-pressed", "true");
  for (const i of [0, 1]) await editors.nth(i).getByRole("button", { name: "Всё верно" }).click();

  await page.getByPlaceholder(/Телефон/).fill(`+3736${Date.now().toString().slice(-7)}`);
  await page.getByRole("button", { name: "Далее" }).click();
  const created = page.waitForResponse((r) => r.url().endsWith("/api/admin/orders") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Создать заказ" }).click();
  const res = await created;
  expect(res.status()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  orderIds.push(id);
  const packs = async () =>
    (await prisma.orderLine.findMany({ where: { orderId: id }, orderBy: { sortOrder: "asc" } })).map((l) => {
      const d = l.businessCardLineData as { sides: string; quantity: number; cardTrimWidthCm: number; postcard: { pack: { exactSize?: true; headUpBacks?: true } } };
      return [d.cardTrimWidthCm, d.sides, d.quantity, d.postcard.pack.exactSize, d.postcard.pack.headUpBacks];
    });
  const saved = [[24, "one", 2, true, undefined], [15.1, "two", 2, true, true]];
  expect(await packs()).toEqual(saved);

  await page.goto(`/admin/orders/${id}/edit`);
  await expect(editors).toHaveCount(2, { timeout: 30_000 });
  for (const i of [0, 1]) await expect(editors.nth(i).getByTestId("card-pack-exact-size")).toBeChecked();
  await expect(editors.nth(1).getByRole("button", { name: "Головой вверх, как книга" })).toHaveAttribute("aria-pressed", "true");
  // Switched off by hand on one line only.
  await editors.nth(1).getByRole("button", { name: "Через верх" }).click();
  await editors.nth(0).getByTestId("card-pack-exact-size").uncheck();
  await page.getByRole("button", { name: "Далее" }).click();
  const patched = page.waitForResponse((r) => r.url().includes(id) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Сохранить" }).last().click();
  expect((await patched).status()).toBe(200);
  expect(await packs()).toEqual([[24, "one", 2, undefined, undefined], [15.1, "two", 2, true, undefined]]);
});
