/** E2E: «Размер для выбранных» in the order wizard: only ticked rows of printing on paper, prices as when the size is typed. */
import { PrismaClient } from "@prisma/client";
import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";

const prisma = new PrismaClient();
const orderIds: string[] = [];

test.afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

const photo = async (name: string) => ({ name, mimeType: "image/jpeg", buffer: await sharp({ create: { width: 1800, height: 1200, channels: 3, background: "#4080a0" } }).jpeg().toBuffer() });
const row = (page: Page, name: string) => page.locator("tr").filter({ hasText: name }).first();
const bulk = (page: Page) => page.getByTestId("bulk-paper-size");

async function pick(page: Page, names: string[]) {
  await page.locator("input[type=file]").first().setInputFiles(await Promise.all(names.map(photo)));
  for (const n of names) await expect(row(page, n)).toBeVisible();
}

async function setType(page: Page, name: string, option: RegExp) {
  await row(page, name).getByRole("button", { name: /^(Выберите тип|Печать на бумаге)/ }).click();
  await page.getByRole("option", { name: option }).first().click();
}

async function apply(page: Page, [w, h]: [string, string]) {
  await bulk(page).getByPlaceholder(/Ширина/i).fill(w);
  await bulk(page).getByPlaceholder(/Высота/i).fill(h);
  await bulk(page).getByRole("button", { name: "Применить" }).click();
}

async function create(page: Page): Promise<string> {
  const created = page.waitForResponse((r) => /\/api\/(admin|cabinet)\/orders$/.test(r.url()) && r.request().method() === "POST" && r.status() === 201);
  await page.getByRole("button", { name: "Создать заказ" }).click();
  const { id } = (await (await created).json()) as { id: string };
  orderIds.push(id);
  return id;
}

const papers = async (orderId: string) =>
  Object.fromEntries((await prisma.file.findMany({ where: { orderId }, include: { orderLine: true } })).map((f) => [f.fileName, [f.orderLine!.productType, f.paperType, f.orderLine!.manualUnitPriceMdl]]));

test("staff: ticked paper rows get the size, a typed price stays, other rows are not touched", async ({ page }) => {
  expect((await page.request.post("/api/auth/login", { data: { name: "e2e-admin@anvi.test", password: "testpass123" } })).ok()).toBe(true);
  await page.goto("/admin/orders/new");
  await pick(page, ["a.jpg", "b.jpg", "c.jpg", "d.jpg"]);
  await setType(page, "d.jpg", /^DTF-печать/);
  await expect(bulk(page).getByRole("button", { name: "Применить" })).toBeDisabled();
  await row(page, "a.jpg").getByRole("textbox", { name: /цена/i }).fill("77");
  for (const n of ["a.jpg", "b.jpg", "d.jpg"]) await row(page, n).getByRole("checkbox").first().check();
  await expect(bulk(page).getByRole("button", { name: "Применить (2)" })).toBeDisabled();
  await apply(page, ["10", "15"]);
  await expect(row(page, "a.jpg").getByPlaceholder(/Ширина/i)).toHaveValue("10");
  await expect(row(page, "b.jpg").getByPlaceholder(/Высота/i)).toHaveValue("15");
  await expect(row(page, "c.jpg").getByPlaceholder(/Ширина/i)).toHaveCount(0);
  await row(page, "d.jpg").getByRole("button", { name: /^DTF-печать/ }).click();
  await page.getByRole("option", { name: /^Печать на бумаге/ }).first().click();
  // Back on paper it is A4 as any new row: the size went past it.
  await expect(row(page, "d.jpg").getByPlaceholder(/Ширина/i)).toHaveCount(0);
  await page.locator("input[type=tel]").first().fill(`+3736${Date.now().toString().slice(-7)}`);
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  expect(await papers(await create(page))).toEqual({
    "a.jpg": ["paper_print", "other:10x15", 77],
    "b.jpg": ["paper_print", "other:10x15", null],
    "c.jpg": ["paper_print", "A4", null],
    "d.jpg": ["paper_print", "A4", null],
  });
});

test("dealer: rows without a type are left out; a format from the list", async ({ page }) => {
  await page.goto("/cabinet/login", { waitUntil: "load" });
  await page.locator("input:visible").first().fill("+37369000102");
  await page.locator("input[type=password]:visible").fill("testpass123");
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(/login/, { timeout: 20_000 });
  await page.goto("/cabinet/orders/new");
  await pick(page, ["a.jpg", "b.jpg"]);
  await expect(bulk(page)).toHaveCount(0);
  await setType(page, "a.jpg", /^Печать на бумаге/);
  await page.getByLabel("Выбрать все").check();
  await expect(bulk(page).getByRole("button", { name: "Применить (1)" })).toBeVisible();
  await bulk(page).getByRole("combobox").click();
  await page.getByRole("option", { name: /A5/ }).click();
  await bulk(page).getByRole("button", { name: "Применить (1)" }).click();
  await expect(row(page, "a.jpg").getByRole("combobox", { name: /Размер/ })).toContainText("A5");
  await setType(page, "b.jpg", /^Печать на бумаге/);
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  expect(await papers(await create(page))).toEqual({ "a.jpg": ["paper_print", "A5", null], "b.jpg": ["paper_print", "A4", null] });
});
