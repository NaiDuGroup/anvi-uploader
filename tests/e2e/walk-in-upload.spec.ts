/**
 * E2E: the walk-in form loads its files while the phone is typed in: what goes
 * up when, what happens when the network fails, and an order of 120 photos from
 * the phone to the studio's wizard. SHOTS=<folder> keeps pictures of the states.
 */
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { photoPaperType } from "../../src/lib/storefront/printPrices";

const prisma = new PrismaClient();
const STAMP = Date.now().toString().slice(-7);
const PHONE = `+3736${STAMP}`;
let userId = "";

interface Picked {
  name: string;
  mimeType: string;
  buffer: Buffer;
}
const jpeg = async (name: string, hue = 120): Promise<Picked> => ({
  name,
  mimeType: "image/jpeg",
  buffer: await sharp({ create: { width: 900, height: 600, channels: 3, background: `hsl(${hue % 360}, 60%, 50%)` } }).jpeg().toBuffer(),
});
const photos = (n: number): Promise<Picked[]> => Promise.all(Array.from({ length: n }, (_, i) => jpeg(`foto-${i + 1}.jpg`, i * 7)));
const words = (n: number): Picked[] => Array.from({ length: n }, (_, i) => ({ name: `doc-${i + 1}.docx`, mimeType: "application/octet-stream", buffer: Buffer.from("x") }));

const isPut = (r: { method(): string; url(): string }): boolean => r.method() === "PUT" && r.url().includes("/api/upload-url?");
/** Names of the files stored, in order. */
function stored(page: Page): string[] {
  const names: string[] = [];
  page.on("requestfinished", (r) => void (isPut(r) && names.push(new URL(r.url()).searchParams.get("key")!.match(/(?:foto|doc)-\d+[^-]*$/)![0])));
  return names;
}
const onPut = (page: Page, run: (route: Route, name: string) => Promise<void>): Promise<void> =>
  page.route("**/api/upload-url?key=*", (route) => run(route, new URL(route.request().url()).searchParams.get("key")!));
const slow = (ms: number) => async (route: Route): Promise<void> => {
  await new Promise((r) => setTimeout(r, ms));
  await route.continue().catch(() => undefined);
};

async function open(page: Page, files: Picked[], section: "photo" | "doc" = "photo"): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  await page.goto("/");
  await expect(page.getByTestId("upload-step1-next")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId(`upload-section-${section}`).click();
  await page.getByTestId("upload-file-input-mobile").setInputFiles(files);
  await expect(page.getByTestId("upload-file-list")).toContainText(files.at(-1)!.name);
}
/** «Далее», once every picture is open. */
async function toPhone(page: Page): Promise<void> {
  await expect(async () => {
    await page.getByTestId("upload-step1-next").click({ timeout: 2000 });
    await expect(page.getByTestId("upload-phone")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 90_000 });
}
async function toConfirm(page: Page): Promise<void> {
  await page.getByTestId("upload-phone").fill(PHONE);
  await page.getByTestId("upload-step2-next").click();
  await page.getByTestId("upload-gdpr-checkbox").check();
}
async function placed(page: Page) {
  await expect(page.getByTestId("upload-success")).toBeVisible({ timeout: 60_000 });
  const publicToken = (await page.getByTestId("upload-track-link").getAttribute("href"))!.split("/").pop()!;
  return prisma.order.findFirstOrThrow({ where: { publicToken }, include: { orderLines: { include: { files: true } } } });
}
let staffToken = "";
async function asStaff(context: BrowserContext, url: string): Promise<void> {
  if (!staffToken) {
    staffToken = randomBytes(32).toString("hex");
    userId = (await prisma.user.create({ data: { name: `e2e-walkin-${STAMP}@anvi.test`, role: "admin", password: "x", sessions: { create: { token: staffToken, expiresAt: new Date(Date.now() + 3_600_000) } } } })).id;
  }
  await context.addCookies([{ name: "admin_session", value: staffToken, url }]);
}
/** Saves the order open in the studio's wizard. */
async function saveWizard(page: Page, id: string): Promise<void> {
  const save = page.getByRole("button", { name: /^Сохранить/ }).last();
  await expect(async () => {
    if (!(await save.isVisible())) await page.getByRole("button", { name: "Далее", exact: true }).click({ timeout: 2000 });
    await expect(save).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  const saved = page.waitForResponse((r) => r.request().method() === "PATCH" && r.url().includes(`/api/admin/orders/${id}`));
  await save.click();
  expect((await saved).status()).toBe(200);
}
const shot = async (page: Page, name: string): Promise<void> => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};
const back = (page: Page): Promise<void> => page.getByRole("button", { name: "Назад" }).last().click();

test.use({ viewport: { width: 375, height: 812 } });
test.setTimeout(180_000);
test.afterAll(async () => {
  await prisma.order.deleteMany({ where: { phone: PHONE } });
  if (userId) await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
});

test("files go up before the order is sent; only what changed goes up again", async ({ page }) => {
  const up = stored(page);
  await open(page, await photos(3));
  await page.getByTestId("upload-section-doc").click();
  await page.getByTestId("upload-file-input-mobile").setInputFiles(words(1));
  await expect(page.getByTestId("upload-file-list")).toContainText("doc-1.docx");
  await page.waitForTimeout(1000);
  expect(up).toEqual([]);

  await toPhone(page);
  await expect(page.getByTestId("upload-all-loaded")).toContainText("Все файлы загружены: 4");
  await expect.poll(() => [...up].sort()).toEqual(["doc-1.docx", "foto-1_10x15.jpg", "foto-2_10x15.jpg", "foto-3_10x15.jpg"]);

  // Finish and copies are printed differently, the files are the same.
  await back(page);
  await page.getByTestId("upload-section-photo").click();
  await page.getByRole("button", { name: "Матовая" }).click();
  await page.getByTestId("upload-photo-fields").getByRole("button", { name: "10", exact: true }).click();
  await toPhone(page);
  await expect(page.getByTestId("upload-all-loaded")).toBeVisible();
  expect(up.length).toBe(4);

  // Another size: the photos only. A photo taken off the list does not come back.
  await back(page);
  await page.getByRole("combobox", { name: /^Размер/ }).click();
  await page.getByRole("option", { name: /^13×18/ }).click();
  await page.getByRole("button", { name: "Убрать файл foto-1.jpg" }).click();
  await toPhone(page);
  await expect(page.getByTestId("upload-all-loaded")).toContainText("Все файлы загружены: 3");
  await expect.poll(() => up.slice(4).sort()).toEqual(["foto-2_13x18.jpg", "foto-3_13x18.jpg"]);

  await toConfirm(page);
  await page.getByTestId("upload-submit").click();
  const order = await placed(page);
  expect(up.length).toBe(6);
  const line = order.orderLines.find((l) => l.files.length === 2)!;
  expect(line.files.map((f) => f.fileName).sort()).toEqual(["foto-2_13x18.jpg", "foto-3_13x18.jpg"]);
  expect(line.shopLineData).toMatchObject({ quote: { items: [{ size: "13x18", finish: "matte", copies: 10 }, { size: "13x18", finish: "matte", copies: 10 }] } });
});

test("a size changed while files are on their way: the old ones never reach the order", async ({ page }) => {
  await onPut(page, slow(700));
  await open(page, await photos(5));
  await toPhone(page);
  await expect(page.getByTestId("upload-progress")).toBeVisible();
  await back(page);
  await page.getByRole("combobox", { name: /^Размер/ }).click();
  await page.getByRole("option", { name: /^13×18/ }).click();
  await toPhone(page);
  await toConfirm(page);
  await page.getByTestId("upload-submit").click();
  const order = await placed(page);
  expect(order.orderLines.length).toBe(1);
  expect(order.orderLines[0]!.files.every((f) => f.fileName.endsWith("_13x18.jpg") && f.fileUrl.includes("_13x18"))).toBe(true);
});

test("a failing upload is tried again by itself, an expired link is asked for anew", async ({ page }) => {
  let fails = 0;
  const links: string[] = [];
  await onPut(page, async (route, key) => {
    if (!key.includes("foto-2")) return route.continue();
    links.push(key);
    if (++fails <= 2) return route.fulfill({ status: fails === 1 ? 500 : 403, body: "" });
    return route.continue();
  });
  await open(page, await photos(3));
  await toPhone(page);
  await expect(page.getByTestId("upload-all-loaded")).toBeVisible({ timeout: 20_000 });
  expect([links.length, new Set(links).size]).toEqual([3, 3]);
  await toConfirm(page);
  await page.getByTestId("upload-submit").click();
  expect((await placed(page)).orderLines[0]!.files.length).toBe(3);
});

test("gives up with the names; «Повторить» loads only those", async ({ page }) => {
  const up = stored(page);
  let broken = true;
  await onPut(page, (route, key) => (broken && /foto-[2-9]/.test(key) ? route.abort("connectionreset") : route.continue()));
  await open(page, await photos(9));
  await toPhone(page);
  await toConfirm(page);
  // Pressed early: it waits, and no order comes of a half.
  await page.getByTestId("upload-submit").click();
  await expect(page.getByTestId("upload-submit")).toBeDisabled();
  const box = page.getByTestId("upload-not-loaded");
  await expect(box).toBeVisible({ timeout: 60_000 });
  await expect(box).toContainText("Не загрузились: 8 файлов из 9");
  await expect(box).toContainText("foto-2.jpg");
  await expect(box).toContainText("и ещё 3");
  await expect(page.getByTestId("upload-submit")).toBeEnabled();
  await box.scrollIntoViewIfNeeded();
  await shot(page, "3-give-up");
  expect(await prisma.order.count({ where: { phone: PHONE, files: { some: { fileName: "foto-9_10x15.jpg" } } } })).toBe(0);
  broken = false;
  await page.getByTestId("upload-retry").click();
  await expect(page.getByTestId("upload-all-loaded")).toBeVisible();
  expect(up.filter((n) => n.startsWith("foto-1_")).length).toBe(1);
  await page.getByTestId("upload-submit").click();
  expect((await placed(page)).orderLines[0]!.files.length).toBe(9);
});

test("offline, then online: it goes on by itself and sends the order", async ({ page, context }) => {
  await onPut(page, slow(500));
  await open(page, await photos(8));
  await toPhone(page);
  await toConfirm(page);
  await context.setOffline(true);
  await page.getByTestId("upload-submit").click();
  await expect(page.getByTestId("upload-waiting")).toContainText("Нет интернета", { timeout: 20_000 });
  await shot(page, "4-offline");
  await page.waitForTimeout(3000);
  await context.setOffline(false);
  expect((await placed(page)).orderLines[0]!.files.length).toBe(8);
});

test("leaving the page while files load asks first, and not afterwards", async ({ page }) => {
  await onPut(page, slow(1500));
  await open(page, await photos(3));
  await toPhone(page);
  await page.getByTestId("upload-phone").fill(PHONE);
  await expect(page.getByTestId("upload-progress")).toBeVisible();
  const prevented = (): Promise<boolean> =>
    page.evaluate(() => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
  expect(await prevented()).toBe(true);
  await expect(page.getByTestId("upload-all-loaded")).toBeVisible();
  expect(await prevented()).toBe(false);
});

test("too many files and too many positions are said while picking", async ({ page }) => {
  await open(page, words(53), "doc");
  const note = page.getByTestId("upload-too-many");
  await expect(note).toContainText("не больше 50 позиций");
  await expect(note).toContainText("Уберите 3 файла");
  await expect(page.getByTestId("upload-step1-next")).toBeDisabled();
  await shot(page, "6-too-many-documents");
  await open(page, await photos(302));
  await expect(note).toContainText("до 300 файлов. Уберите 2 файла", { timeout: 60_000 });
  await expect(page.getByTestId("upload-step1-next")).toBeDisabled();
  await shot(page, "5-too-many-files");
});

test("120 photos: sent early on a slow network, one position for the lab, opened and saved by the studio", async ({ page, context, baseURL }) => {
  await onPut(page, slow(250));
  await open(page, await photos(120));
  await toPhone(page);
  const progress = page.getByTestId("upload-progress");
  await expect(progress).toContainText(/Загружаем фото: \d+ из 120/);
  await expect(progress).toContainText(/: [1-9]\d* из/);
  await shot(page, "1-progress-phone");
  await toConfirm(page);
  await page.getByTestId("upload-submit").click();
  await expect(progress).toBeVisible();
  await progress.scrollIntoViewIfNeeded();
  await shot(page, "2-progress-sending");
  const order = await placed(page);
  expect(order.orderLines.map((l) => [l.files.length, l.workPlace, l.manualUnitPriceMdl])).toEqual([[120, "lab", 6]]);
  expect(Number(order.price)).toBe(720);

  // The studio's wizard: one row, saved whole.
  await asStaff(context, baseURL!);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/admin/orders/${order.id}/edit`);
  await expect(page.getByTestId("card-pack-locked")).toContainText("Много фото одной позиции", { timeout: 60_000 });
  await expect(page.getByText("120 файлов").first()).toBeVisible();
  // At its list price: nobody typed it.
  const note = page.getByTestId("wizard-row-list-price");
  await expect(note).toHaveText(/По прайсу 6/);
  await expect(page.getByText("Ручная цена за шт.")).toHaveCount(0);
  await page.getByTestId("card-pack-locked").scrollIntoViewIfNeeded();
  await shot(page, "7-studio-wizard");
  await saveWizard(page, order.id);
  const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { orderLines: { include: { files: true } } } });
  expect(after.orderLines.map((l) => [l.id, l.files.length, l.workPlace, l.manualUnitPriceMdl])).toEqual([[order.orderLines[0]!.id, 120, "lab", 6]]);
  // The wizard lists the files by name; what the record says of each is the same.
  const record = (o: typeof after) => {
    const r = o.orderLines[0]!.shopLineData as { total: number; quote: { items: object[] }; printItems: { fileKey: string }[] };
    return { total: r.total, files: r.printItems.map((p, i) => ({ ...p, ...r.quote.items[i] })).sort((a, b) => a.fileKey.localeCompare(b.fileKey)) };
  };
  expect(record(after)).toEqual(record(order));
  expect(Number(after.price)).toBe(720);
  await page.goto(`/admin/orders?q=${order.orderNumber}`);
  await expect(page.getByText(`#${String(order.orderNumber).padStart(4, "0")}`).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await shot(page, "8-studio-list");

  // Another size: the new list price for every photo, on the screen and on the save.
  const edit = async () => {
    await page.goto(`/admin/orders/${order.id}/edit`);
    await expect(note.or(page.getByText("Ручная цена за шт."))).toBeVisible({ timeout: 60_000 });
  };
  const pack = page.locator("tr").filter({ has: page.getByTestId("card-pack-locked") });
  const size = async (width: string, height: string) => {
    await pack.getByPlaceholder(/Ширина/i).fill(width);
    await pack.getByPlaceholder(/Высота/i).fill(height);
  };
  const line = async () => {
    const o = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { orderLines: { include: { files: true } } } });
    return [Number(o.price), ...o.orderLines.map((l) => [l.files.length, [...new Set(l.files.map((f) => f.paperType))].join(), l.workPlace, l.manualUnitPriceMdl])];
  };
  await edit();
  await size("11", "18");
  await expect(page.getByTestId("wizard-row-no-price")).toContainText("Нет в прайсе");
  await size("13", "18");
  await expect(note).toHaveText(/По прайсу 10.*было 6/);
  await expect(page.getByPlaceholder("напр. 150")).toHaveValue("1200.00");
  await pack.scrollIntoViewIfNeeded();
  await shot(page, "9-studio-wizard-new-size");
  await saveWizard(page, order.id);
  expect(await line()).toEqual([1200, [120, "other:13x18", "lab", 10]]);
  // A typed price stays with any size.
  await edit();
  await pack.getByRole("textbox", { name: /цена/i }).fill("4");
  await size("10", "15");
  await saveWizard(page, order.id);
  expect(await line()).toEqual([480, [120, "other:10x15", "lab", 4]]);
});

test("three photos of one position open as rows: the one of another size costs its list price", async ({ page, context, baseURL }) => {
  await open(page, await photos(3));
  await toPhone(page);
  await toConfirm(page);
  await page.getByTestId("upload-submit").click();
  const order = await placed(page);
  expect(order.orderLines.map((l) => [l.files.length, l.manualUnitPriceMdl])).toEqual([[3, 6]]);
  await asStaff(context, baseURL!);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/admin/orders/${order.id}/edit`);
  const row = page.locator("tr").filter({ hasText: "foto-2" }).first();
  await expect(row.getByTestId("wizard-row-list-price")).toHaveText(/По прайсу 6/, { timeout: 60_000 });
  await row.getByPlaceholder(/Ширина/i).fill("13");
  await row.getByPlaceholder(/Высота/i).fill("18");
  await expect(row.getByTestId("wizard-row-list-price")).toHaveText(/По прайсу 10.*было 6/);
  await saveWizard(page, order.id);
  const after = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { orderLines: { include: { files: true } } } });
  expect(Number(after.price)).toBe(22);
  expect(after.orderLines.map((l) => [l.files.length, l.files[0]!.paperType, l.manualUnitPriceMdl, l.workPlace]).sort()).toEqual([[1, "other:13x18", 10, "lab"], [2, "other:10x15", 6, "lab"]]);
});

test("the studio takes photos out of a long position, changes copies, and repeats the order whole", async ({ page, context, baseURL }) => {
  test.setTimeout(300_000);
  await open(page, await photos(120));
  await page.getByRole("button", { name: "Матовая" }).click();
  await toPhone(page);
  await toConfirm(page);
  await page.getByTestId("upload-submit").click();
  const order = await placed(page);
  await asStaff(context, baseURL!);
  const now = () => prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { orderLines: { include: { files: true } } } });
  const pack = page.locator("tr").filter({ has: page.getByTestId("card-pack-locked") });
  const dialog = page.getByTestId("photo-pack-dialog");
  const openList = async () => {
    await expect(page.getByTestId("card-pack-locked")).toContainText("в списке «Фото по отдельности»", { timeout: 60_000 });
    await page.getByTestId("photo-pack-open").click();
  };

  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/admin/orders/${order.id}/edit`);
  await openList();
  await expect(dialog.getByTestId("photo-pack-item")).toHaveCount(120);
  await expect(dialog.locator("img").first()).toHaveJSProperty("complete", true);
  const item = (name: string) => dialog.getByTestId("photo-pack-item").filter({ hasText: new RegExp(`^${name}_`) });
  // «Отмена» changes nothing.
  await item("foto-3").getByRole("button").click();
  await dialog.getByRole("button", { name: "Отмена" }).click();
  await openList();
  await expect(page.getByTestId("photo-pack-total")).toHaveText("Фото: 120 · всего копий: 120");
  await item("foto-1").getByRole("textbox").fill("");
  await expect(page.getByTestId("photo-pack-done")).toBeDisabled();
  await item("foto-1").getByRole("textbox").fill("5");
  for (const n of [2, 7, 119]) await item(`foto-${n}`).getByRole("button", { name: /^Удалить фото/ }).click();
  await item("foto-7").getByRole("button", { name: /^Вернуть фото/ }).click();
  await expect(page.getByTestId("photo-pack-total")).toHaveText("Фото: 118 · всего копий: 122");
  await shot(page, "17-studio-single-photos");
  await page.setViewportSize({ width: 375, height: 812 });
  await shot(page, "18-studio-single-photos-phone");
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.getByTestId("photo-pack-done").click();
  await expect(page.getByText("118 файлов").first()).toBeVisible();
  await expect(page.getByPlaceholder("напр. 150")).toHaveValue("732.00");
  await saveWizard(page, order.id);
  const after = await now();
  expect(after.orderLines.map((l) => [l.id, l.files.length, l.workPlace, l.manualUnitPriceMdl])).toEqual([[order.orderLines[0]!.id, 118, "lab", 6]]);
  expect(Number(after.price)).toBe(732);
  expect(after.orderLines[0]!.shopLineData).toMatchObject({ total: 732 });
  expect(after.orderLines[0]!.files.find((f) => f.fileName.startsWith("foto-1_"))!.copies).toBe(5);
  expect(after.orderLines[0]!.files.some((f) => /^foto-(2|119)_/.test(f.fileName))).toBe(false);

  // «Повторить заказ»: one position again, with the copies, the finish and the price.
  await page.goto(`/admin/orders/new?repeat=${order.id}`);
  await expect(page.getByText("118 файлов").first()).toBeVisible({ timeout: 60_000 });
  await openList();
  await item("foto-3").getByRole("button").click();
  await page.getByTestId("photo-pack-done").click();
  await page.getByTestId("card-pack-locked").scrollIntoViewIfNeeded();
  await shot(page, "19-studio-repeat");
  const create = page.getByRole("button", { name: /^Создать/ }).last();
  await expect(async () => {
    if (!(await create.isVisible())) await page.getByRole("button", { name: "Далее", exact: true }).click({ timeout: 2000 });
    await expect(create).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  const made = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/admin/orders", { timeout: 30_000 });
  await create.click();
  const answer = await made;
  expect(answer.status(), await answer.text().catch(() => "")).toBe(201);
  const again = await prisma.order.findFirstOrThrow({ where: { phone: PHONE, id: { not: order.id } }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true } } } });
  expect(again.orderLines.map((l) => [l.files.length, l.files.reduce((n, f) => n + f.copies, 0), l.workPlace])).toEqual([[117, 121, "lab"]]);
  expect(Number(again.price)).toBe(726);
  const items = (again.orderLines[0]!.shopLineData as { quote: { items: { finish: string }[] } }).quote.items;
  expect([items.length, ...new Set(items.map((i) => i.finish))]).toEqual([117, "matte"]);

  // A typed price goes along; off the list and back the position stays one.
  await page.goto(`/admin/orders/new?repeat=${order.id}`);
  await expect(page.getByTestId("card-pack-locked")).toBeVisible({ timeout: 60_000 });
  await pack.getByRole("textbox", { name: /цена/i }).fill("4");
  await pack.getByPlaceholder(/Ширина/i).fill("11");
  await expect(async () => {
    if (!(await create.isVisible())) await page.getByRole("button", { name: "Далее", exact: true }).click({ timeout: 2000 });
    await expect(create).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  const second = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/admin/orders", { timeout: 30_000 });
  await create.click();
  expect((await second).status()).toBe(201);
  const typed = await prisma.order.findFirstOrThrow({ where: { phone: PHONE }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true } } } });
  expect([Number(typed.price), ...typed.orderLines.map((l) => [l.files.length, l.manualUnitPriceMdl, l.files[0]!.paperType])]).toEqual([488, [118, 4, "other:11x15"]]);
  for (const width of [null, "10"]) {
    await page.goto(`/admin/orders/${typed.id}/edit`);
    await expect(page.getByTestId("card-pack-locked")).toBeVisible({ timeout: 60_000 });
    if (width) await pack.getByPlaceholder(/Ширина/i).fill(width);
    await saveWizard(page, typed.id);
    expect(await prisma.orderLine.count({ where: { orderId: typed.id } })).toBe(1);
  }
});

/** Opens «Повторить заказ» of an order and creates the new one. */
async function repeat(page: Page, id: string, check: () => Promise<void>) {
  await page.goto(`/admin/orders/new?repeat=${id}`);
  await expect(page.getByTestId("repeat-order-banner")).toBeVisible({ timeout: 60_000 });
  await check();
  const create = page.getByRole("button", { name: /^Создать/ }).last();
  await expect(async () => {
    if (!(await create.isVisible())) await page.getByRole("button", { name: "Далее", exact: true }).click({ timeout: 2000 });
    await expect(create).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  const made = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/admin/orders", { timeout: 30_000 });
  await create.click();
  const answer = await made;
  expect(answer.status(), await answer.text().catch(() => "")).toBe(201);
  const order = await prisma.order.findUniqueOrThrow({ where: { id: ((await answer.json()) as { id: string }).id }, include: { orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } } });
  const items = order.orderLines.map((l) => (l.shopLineData as { quote?: { items: Record<string, unknown>[] } } | null)?.quote?.items ?? null);
  return { order, items };
}

test("a repeated order keeps both sides of a document, and of anvi.md also the finish, the card and the lab", async ({ page, context, baseURL }) => {
  test.setTimeout(240_000);
  const key = (name: string) => `uploads/${Date.now()}-${randomBytes(4).toString("hex")}-${name}`;
  const put = async (name: string, buffer: Buffer): Promise<string> => {
    const k = key(name);
    const file = path.resolve(__dirname, "../../.local-uploads", k);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, buffer);
    return k;
  };
  const pdf = await readFile(path.resolve(__dirname, "../fixtures/pdf/owner-only-128.pdf"));
  const pic = (await jpeg("x")).buffer;
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  await asStaff(context, baseURL!);
  await page.setViewportSize({ width: 1400, height: 900 });

  // print.anvi.md: a priced duplex document, and one of A5 that only the notes know.
  const doc = { copies: 1, color: "bw", pageCount: 2, print: { kind: "doc", sides: "two" } };
  const sent = await page.request.post("/api/orders", {
    data: {
      phone: PHONE,
      productType: "paper_print",
      files: [
        { ...doc, fileName: "raport.pdf", fileUrl: await put("raport.pdf", pdf), paperType: "A4" },
        { ...doc, fileName: "broshura.pdf", fileUrl: await put("broshura.pdf", pdf), paperType: "A5" },
      ],
    },
  });
  expect(sent.ok(), await sent.text()).toBe(true);
  const walkIn = await repeat(page, ((await sent.json()) as { id: string }).id, async () => {
    const sides = page.getByRole("group", { name: "Стороны" });
    await expect(sides).toHaveCount(1);
    await expect(sides.getByRole("button", { name: "С двух" })).toHaveAttribute("aria-pressed", "true");
    await sides.scrollIntoViewIfNeeded();
    await shot(page, "24-repeat-two-sided");
  });
  expect(walkIn.items).toEqual([[{ format: "A4", color: "bw", sides: "two", pages: 2, copies: 1 }], null]);
  expect(walkIn.order.orderLines.map((l) => [l.manualUnitPriceMdl, l.workPlace])).toEqual([[4, "workshop"], [null, "workshop"]]);
  expect(walkIn.order.notes).toContain("Двусторонняя печать: broshura.pdf");

  // anvi.md: many photos of two finishes in one line, polaroids and documents.
  const photo = (i: number) => ({ size: "10x15", finish: i % 2 ? "glossy" : "matte", copies: 1 });
  const line = async (sortOrder: number, mode: string, rows: { name: string; paperType: string; item: Record<string, unknown>; pages?: number }[]) => {
    const files = [];
    for (const r of rows) files.push({ ...r, key: await put(r.name, mode === "doc" ? pdf : pic) });
    return { sortOrder, productType: "paper_print", shopLineData: { kind: "print", title: "x", optionsText: "", quantity: rows.length, unitPrice: 1, total: rows.length, quote: { kind: "print", mode, items: rows.map((r) => r.item) }, printItems: files.map((f) => ({ fileName: f.name, fileKey: f.key, total: 1 })) } as object, files: files.map((f) => ({ fileName: f.name, fileUrl: f.key, copies: 1, color: String(f.item.color ?? "color"), paperType: f.paperType, pageCount: f.pages ?? null })) };
  };
  const lines = [
    await line(0, "photo", Array.from({ length: 12 }, (_, i) => ({ name: `s${i}.jpg`, paperType: "other:10x15", item: photo(i) }))),
    await line(1, "photo", [{ name: "pol.jpg", paperType: photoPaperType("polaroid"), item: { size: "polaroid", finish: "matte", copies: 1, card: "landscape", whole: true } }]),
    await line(2, "doc", [
      { name: "one.pdf", paperType: "A4", pages: 2, item: { format: "A4", color: "bw", sides: "one", pages: 2, copies: 1 } },
      { name: "two.pdf", paperType: "A4", pages: 2, item: { format: "A4", color: "bw", sides: "two", pages: 2, copies: 1 } },
    ]),
  ];
  const src = await prisma.order.create({ data: { phone: PHONE, clientName: "Site", status: "NEW", source: "shop", publicToken: randomBytes(16).toString("hex"), expiresAt: new Date(Date.now() + 86_400_000) } });
  for (const { files, ...l } of lines) await prisma.orderLine.create({ data: { ...l, orderId: src.id, files: { create: files.map((f) => ({ ...f, orderId: src.id })) } } });
  const site = await repeat(page, src.id, async () => {
    await expect(page.getByText("12 файлов").first()).toBeVisible();
    await expect(page.getByRole("group", { name: "Стороны" })).toHaveCount(2);
  });
  expect(site.order.orderLines.map((l) => [l.files.length, l.manualUnitPriceMdl, l.workPlace])).toEqual([[12, 6, "lab"], [1, expect.any(Number), "lab"], [1, 4, "workshop"], [1, 4, "workshop"]]);
  const finishOf = new Map(site.order.orderLines[0]!.files.map((f) => [f.fileName, f.fileUrl]));
  const record = site.order.orderLines[0]!.shopLineData as unknown as { quote: { items: { finish: string }[] }; printItems: { fileKey: string }[] };
  for (let i = 0; i < 12; i++) {
    const at = record.printItems.findIndex((r) => r.fileKey === finishOf.get(`s${i}.jpg`));
    expect(record.quote.items[at]?.finish, `s${i}.jpg`).toBe(photo(i).finish);
  }
  expect(site.items[1]).toEqual([{ size: "polaroid", finish: "matte", copies: 1, card: "landscape", whole: true }]);
  expect([site.items[2]![0]!.sides, site.items[3]![0]!.sides]).toEqual(["one", "two"]);
});

test("nothing loaded: it is not said that the studio has the others", async ({ page }) => {
  let broken = true;
  await onPut(page, (route) => (broken ? route.abort("connectionreset") : route.continue()));
  await open(page, await photos(6));
  await toPhone(page);
  const hint = page.getByTestId("upload-not-loaded-hint");
  await expect(page.getByTestId("upload-not-loaded")).toContainText("6 файлов из 6", { timeout: 60_000 });
  await expect(page.getByTestId("upload-not-loaded")).not.toContainText("уже у нас");
  await expect(hint).toHaveText("Проверьте интернет и нажмите «Повторить».");
  await hint.scrollIntoViewIfNeeded();
  await shot(page, "20-nothing-loaded");
  broken = false;
  await page.getByTestId("upload-retry").click();
  await expect(page.getByTestId("upload-all-loaded")).toBeVisible();
});

test("the studio's answer never comes: after a while it is a lost one, and the next try is the same order", async ({ page }) => {
  await page.clock.install();
  await open(page, await photos(2));
  await toPhone(page);
  await expect(page.getByTestId("upload-all-loaded")).toBeVisible({ timeout: 30_000 });
  await toConfirm(page);
  const ids: string[] = [];
  let answers = false;
  await page.route("**/api/orders", async (route) => {
    ids.push((route.request().postDataJSON() as { submitId: string }).submitId);
    // The order is made; only the answer is lost.
    const res = await route.fetch();
    if (answers) await route.fulfill({ response: res });
  });
  const submit = page.getByTestId("upload-submit");
  await submit.click();
  await expect.poll(() => ids.length).toBe(1);
  await page.clock.fastForward(80_000);
  await expect(submit).toBeDisabled();
  await page.clock.fastForward(11_000);
  await expect(page.getByText("Связь прервалась, ответ не дошёл.")).toBeVisible();
  await shot(page, "21-no-answer");
  answers = true;
  await submit.click();
  const order = await placed(page);
  expect([ids.length, new Set(ids).size]).toEqual([2, 1]);
  expect(await prisma.order.count({ where: { phone: PHONE, files: { some: { fileUrl: order.orderLines[0]!.files[0]!.fileUrl } } } })).toBe(1);
});
