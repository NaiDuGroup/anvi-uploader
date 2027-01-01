/**
 * E2E: an order of the upload page of print.anvi.md in the staff's hands: the
 * list price follows another size on the screen and on the save, a typed one
 * stays; a photo may get another file until it leaves for the lab.
 */
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

const prisma = new PrismaClient();
const PHONE = `+3736${Date.now().toString().slice(-7)}`;
const jpeg = async (name: string) => ({
  name,
  mimeType: "image/jpeg",
  buffer: await sharp({ create: { width: 1800, height: 1200, channels: 3, background: "#3a7" } }).jpeg().toBuffer(),
});

test.beforeEach(async ({ page }) => page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru")));
test.afterAll(async () => {
  await prisma.order.deleteMany({ where: { phone: PHONE } });
  await prisma.$disconnect();
});

const load = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } } });
const facts = (o: Awaited<ReturnType<typeof load>>) => [o.price === null ? null : Number(o.price), ...o.orderLines.map((l) => [l.files[0]!.paperType, l.manualUnitPriceMdl, l.workPlace])];

/** An order sent from the page by a guest. */
async function guestOrder(page: Page, file: { name: string; mimeType: string; buffer: Buffer }, section: "photo" | "doc" = "photo") {
  await page.goto("/");
  await expect(page.getByTestId("upload-step1-next")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId(`upload-section-${section}`).click();
  await page.getByTestId("upload-file-input-mobile").setInputFiles([file]);
  await page.getByTestId("upload-step1-next").click();
  await page.getByTestId("upload-phone").fill(PHONE);
  await page.getByTestId("upload-step2-next").click();
  await page.getByTestId("upload-gdpr-checkbox").check();
  await page.getByTestId("upload-submit").click();
  await expect(page.getByTestId("upload-success")).toBeVisible({ timeout: 60_000 });
  const token = (await page.getByTestId("upload-track-link").getAttribute("href"))!.split("/").pop()!;
  return prisma.order.findFirstOrThrow({ where: { publicToken: token } });
}

async function staff(page: Page): Promise<void> {
  expect((await page.request.post("/api/auth/login", { data: { name: "e2e-admin@anvi.test", password: "testpass123" } })).ok()).toBe(true);
}
const row = (page: Page, name: string) => page.locator("tr").filter({ hasText: name }).first();
const width = (page: Page) => row(page, "more").getByPlaceholder(/Ширина/i);
const height = (page: Page) => row(page, "more").getByPlaceholder(/Высота/i);
const linePrice = (page: Page) => row(page, "more").getByRole("textbox", { name: /цена/i });

async function save(page: Page, id: string) {
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  const saved = page.waitForResponse((r) => r.url().endsWith(`/api/admin/orders/${id}`) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Сохранить" }).last().click();
  expect((await saved).status()).toBe(200);
  return facts(await load(id));
}

test("another size of a photo: the list price before the save and after it; a typed price stays", async ({ page }) => {
  const { id } = await guestOrder(page, await jpeg("more.jpg"));
  expect(facts(await load(id))).toEqual([6, ["other:10x15", 6, "lab"]]);
  await staff(page);
  await page.goto(`/admin/orders/${id}/edit`);
  const note = page.getByTestId("wizard-row-list-price");
  await expect(note).toHaveText(/По прайсу 6/);
  await expect(linePrice(page)).toHaveValue("");
  // Typed the other way round: the same size of the list.
  await width(page).fill("40");
  await height(page).fill("30");
  await expect(note).toHaveText(/По прайсу 70.*было 6/);
  // The stored file was cut for 10×15: the size check of the row says so.
  await expect(row(page, "more")).toContainText("Пропорции макета не совпадают");
  expect(await save(page, id)).toEqual([70, ["other:30x40", 70, "lab"]]);

  // Off the list: no price, and the page says so.
  await page.goto(`/admin/orders/${id}/edit`);
  await width(page).fill("31");
  await expect(page.getByTestId("wizard-row-no-price")).toContainText("Нет в прайсе");
  await width(page).fill("30");
  await expect(note).toHaveText(/По прайсу 70/);
  await linePrice(page).fill("50");
  await width(page).fill("20");
  await height(page).fill("30");
  await expect(linePrice(page)).toHaveValue("50");
  await expect(page.getByText(/Ручная цена за шт\. · по расчёту 30/).first()).toBeVisible();
  expect(await save(page, id)).toEqual([50, ["other:20x30", 50, "lab"]]);
});

test("a document made A3 costs as A3; a photo of the staff's own goes to the lab in colour", async ({ page }) => {
  const d = await PDFDocument.create();
  for (let i = 0; i < 3; i++) d.addPage();
  const { id } = await guestOrder(page, { name: "act.pdf", mimeType: "application/pdf", buffer: Buffer.from(await d.save()) }, "doc");
  const before = facts(await load(id))[0] as number;
  await staff(page);
  await page.goto(`/admin/orders/${id}/edit`);
  await row(page, "act.pdf").getByRole("combobox", { name: /Размер/ }).click();
  await page.getByRole("option", { name: /A3/ }).first().click();
  await expect(page.getByTestId("wizard-row-list-price")).toContainText("было");
  const [total, line] = await save(page, id);
  expect(total).toBeGreaterThan(before);
  expect(line).toEqual(["A3", total, "workshop"]);

  await page.goto(`/admin/orders/${id}/edit`);
  await expect(page.getByTestId("wizard-row-list-price")).toBeVisible();
  await page.locator("input[type=file]").first().setInputFiles([await jpeg("own.jpg")]);
  const own = row(page, "own.jpg");
  await own.getByRole("combobox", { name: /Размер/ }).click();
  await page.getByRole("option", { name: /Друг|Свой|Custom/i }).first().click();
  await own.getByPlaceholder(/Ширина/i).fill("10");
  await own.getByPlaceholder(/Высота/i).fill("15");
  await own.getByRole("group", { name: "Фото на фотобумаге" }).getByRole("button", { name: "Матовая" }).click();
  await expect(own.getByTestId("wizard-row-list-price")).toHaveText(/По прайсу 6/);
  const after = await save(page, id);
  expect(after).toEqual([(total as number) + 6, ["other:10x15", 6, "lab"], line]);
  const line2 = (await load(id)).orderLines[0]!;
  expect([line2.files[0]!.color, (line2.shopLineData as { quote: object }).quote]).toMatchObject(["color", { items: [{ size: "10x15", finish: "matte", copies: 1 }] }]);
});

test("a photo gets another file from the line menu, not once it is at the lab", async ({ page }) => {
  const o = await guestOrder(page, await jpeg("old.jpg"));
  const lineId = (await load(o.id)).orderLines[0]!.id;
  await staff(page);
  await page.goto(`/admin/orders?search=${o.orderNumber}`);
  const openMenu = async () => page.getByTestId(`admin-line-more-${lineId}`).locator("visible=true").first().click();
  const dialog = page.getByTestId("staff-replace-file-dialog");
  const replace = async (name: string) => {
    await openMenu();
    await page.getByTestId(`admin-line-replace-photo-${lineId}`).click();
    await expect(dialog).toContainText("Фото ещё не в лаборатории");
    await expect(page.getByTestId("staff-replace-link-input")).toHaveCount(0);
    await page.getByTestId("staff-replace-file-input").setInputFiles(await jpeg(name));
    await expect(page.getByTestId("staff-replace-file-confirm")).toBeEnabled();
  };
  await replace("new.jpg");
  await page.getByTestId("staff-replace-file-confirm").click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText("Фото заменено").first()).toBeVisible();
  const line = (await load(o.id)).orderLines[0]!;
  expect(line.files[0]!.fileName).toMatch(/^new/);
  expect(facts(await load(o.id))).toEqual([6, ["other:10x15", 6, "lab"]]);

  // It leaves while the dialog is open.
  await replace("late.jpg");
  await prisma.orderLine.update({ where: { id: lineId }, data: { labStatus: "SENT", productionStatus: "PRINTING" } });
  await page.getByTestId("staff-replace-file-confirm").click();
  await expect(page.getByTestId("staff-replace-error")).toContainText("уже отправлено в лабораторию");
  await page.getByRole("button", { name: "Отмена" }).last().click();
  await page.reload();
  await expect(page.getByTestId(`admin-line-replace-photo-${lineId}`)).toHaveCount(0);
  expect((await load(o.id)).orderLines[0]!.files[0]!.fileName).toMatch(/^new/);
});
