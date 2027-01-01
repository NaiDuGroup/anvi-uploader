/**
 * E2E: the walk-in form loads its files while the phone is typed in: what goes
 * up when, what happens when the network fails, and an order of 120 photos from
 * the phone to the studio's wizard. SHOTS=<folder> keeps pictures of the states.
 */
import { randomBytes } from "node:crypto";
import path from "node:path";
import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";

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
