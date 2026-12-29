/**
 * E2E: «Что напечатаем» in the order wizard (studio, dealers) and in «Заменить файл».
 * The test picture's colour tells the place (red = left to right, green = top to
 * bottom), so the stored file shows which part of it is printed.
 */
import { PrismaClient } from "@prisma/client";
import { test, expect, type Locator, type Page, type Response } from "@playwright/test";
import sharp from "sharp";

const prisma = new PrismaClient();
const orderIds: string[] = [];

test.afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

type Picked = { name: string; mimeType: string; buffer: Buffer };

async function gradient(name: string, width: number, height: number, dpi?: number): Promise<Picked> {
  const px = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      px[i] = Math.round((x / (width - 1)) * 255);
      px[i + 1] = Math.round((y / (height - 1)) * 255);
    }
  const image = sharp(px, { raw: { width, height, channels: 3 } });
  return { name, mimeType: "image/jpeg", buffer: await (dpi ? image.withMetadata({ density: dpi }) : image).jpeg({ quality: 95 }).toBuffer() };
}

const cmyk = async (name: string, width: number, height: number): Promise<Picked> => ({
  name,
  mimeType: "image/jpeg",
  buffer: await sharp({ create: { width, height, channels: 3, background: "#c03020" } }).toColourspace("cmyk").jpeg().toBuffer(),
});

const pdf = (name: string): Picked => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF"),
});

/** 5:2 on 18×24 (4:3): 8/15 of the width stays. */
const wide = (name = "wide.jpg") => gradient(name, 3000, 1200);
const MIDDLE = [3.5 / 15, 11.5 / 15, 0, 1];
const RIGHT_END = [7 / 15, 1, 0, 1];

async function bytesOf(page: Page, key: string): Promise<Buffer> {
  const res = await page.request.get(`/api/public/file?key=${encodeURIComponent(key)}`);
  expect(res.status()).toBe(200);
  return res.body();
}

/** Pixels, size in cm at its dpi and the part of the picture on it (shares: left, right, top, bottom). */
async function measured(page: Page, key: string) {
  const file = sharp(await bytesOf(page, key));
  const { density } = await file.metadata();
  const { data, info } = await file.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number, c: number): number => data[(y * info.width + x) * info.channels + c]! / 255;
  const cm = (px: number): number => (px / density!) * 2.54;
  return {
    cm: [cm(info.width), cm(info.height)] as const,
    zone: [at(2, info.height >> 1, 0), at(info.width - 3, info.height >> 1, 0), at(info.width >> 1, 2, 1), at(info.width >> 1, info.height - 3, 1)],
  };
}

async function expectPrinted(page: Page, key: string, cm: [number, number], zone?: number[]) {
  const file = await measured(page, key);
  cm.forEach((v, i) => expect(Math.abs(file.cm[i]! - v), `${key}: ${file.cm}`).toBeLessThan(0.04));
  zone?.forEach((v, i) => expect(file.zone[i], `side ${i} of ${file.zone}`).toBeCloseTo(v, 1.7));
}

const storedFiles = (orderId: string) =>
  prisma.file.findMany({ where: { orderId }, orderBy: { fileName: "asc" }, select: { id: true, fileName: true, fileUrl: true, paperType: true, copies: true, orderLineId: true } });

const staffLogin = async (page: Page, name = "e2e-admin@anvi.test") =>
  expect((await page.request.post("/api/auth/login", { data: { name, password: "testpass123" } })).ok()).toBe(true);

async function dealerLogin(page: Page) {
  await page.goto("/cabinet/login", { waitUntil: "load" });
  await page.locator("input:visible").first().fill("+37369000102");
  await page.locator("input[type=password]:visible").fill("testpass123");
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(/login/, { timeout: 20_000 });
}

/** The row of a file and what is under it. */
const row = (page: Page, name: string): Locator => page.locator("tr").filter({ hasText: name }).first();

async function setType(page: Page, name: string, from: RegExp, option: RegExp) {
  await row(page, name).getByRole("button", { name: from }).click();
  await page.getByRole("option", { name: option }).first().click();
}

async function setSize(page: Page, name: string, [w, h]: [string, string]) {
  const r = row(page, name);
  if (!(await r.getByPlaceholder(/Ширина/i).count())) {
    await r.getByRole("combobox", { name: /Размер/ }).click();
    await page.getByRole("option", { name: /Друг/ }).click();
  }
  await r.getByPlaceholder(/Ширина/i).fill(w);
  await r.getByPlaceholder(/Высота/i).fill(h);
}

const next = (page: Page) => page.getByRole("button", { name: "Далее", exact: true }).click();
const step = (page: Page) => page.getByTestId("wizard-photo-step");
const accept = (page: Page) => page.getByRole("button", { name: "Подтвердить и продолжить" }).last().click();
const tile = (page: Page, name: string) => page.locator("[data-crop-tile]").filter({ hasText: name });

async function pick(page: Page, files: Picked[]) {
  await page.locator("input[type=file]").first().setInputFiles(files);
  for (const f of files) await expect(row(page, f.name)).toBeVisible();
}

async function staffForm(page: Page, files: Picked[]) {
  await staffLogin(page);
  await page.goto("/admin/orders/new");
  await pick(page, files);
  await page.locator("input[type=tel]").first().fill(`+3736${Date.now().toString().slice(-7)}`);
}

/** «Создать заказ»; the new order's id. */
async function create(page: Page): Promise<string> {
  // A dealer's price is asked for at the same address (`dryRun`).
  const placed = (r: Response) => /\/api\/(admin|cabinet)\/orders$/.test(r.url()) && r.request().method() === "POST" && !r.request().postData()?.includes('"dryRun":true');
  const created = page.waitForResponse(placed, { timeout: 90_000 });
  await page.getByRole("button", { name: "Создать заказ" }).click();
  const res = await created;
  expect(res.status()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  orderIds.push(id);
  return id;
}

/** The picture to its right end: the printed part is what is dragged into the frame. */
async function dragToRightEnd(page: Page) {
  const box = (await page.locator("[data-crop-stage]").boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 30, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, y, { steps: 8 });
  await page.mouse.up();
  await page.locator("[data-crop-done]").click();
}

test("staff: photos, a document, a bleed and another product; one click accepts all the photos", async ({ page }) => {
  const files = [
    await wide("a-fill.jpg"),
    await gradient("b-match 20 buc.jpg", 1800, 1200),
    // 106 × 156 mm at 300 dpi: 3 mm of bleed all around 10×15.
    await gradient("c-bleed.jpg", 1252, 1843, 300),
    await gradient("d-a4.jpg", 1600, 1200),
    pdf("e-doc.pdf"),
    await wide("f-other.jpg"),
    await cmyk("g-cmyk.jpg", 1600, 1200),
    await cmyk("h-cmyk-fits.jpg", 1800, 1200),
  ];
  await staffForm(page, files);
  await setSize(page, "a-fill.jpg", ["18", "24"]);
  await setSize(page, "b-match", ["10", "15"]);
  for (const name of ["c-bleed", "g-cmyk", "h-cmyk-fits"]) await setSize(page, name, ["10", "15"]);
  // Said in the rows, instead of «will be cut or stretched».
  for (const [name, state] of [["a-fill", "next"], ["b-match", "matches"], ["c-bleed", "asIs"], ["d-a4", "asIs"], ["g-cmyk", "asIs"]] as const) {
    await expect(row(page, name).getByTestId("photo-row-note")).toHaveAttribute("data-state", state);
    await expect(row(page, name)).not.toContainText(/растянут|больше заказанного/);
  }
  // The quantity in the name is still asked about, as before.
  await page.getByTestId("name-quantity-ask").getByRole("button").first().click();
  await expect(row(page, "f-other").getByTestId("photo-row-note")).toHaveCount(1);
  await setType(page, "f-other.jpg", /^Печать на бумаге/, /^DTF-печать/);
  await expect(row(page, "f-other").getByTestId("photo-row-note")).toHaveCount(0);
  await next(page);

  await expect(step(page)).toBeVisible();
  // It opens at its first picture.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // Only the photo that has to be framed; what goes as it is comes on request.
  await expect(page.locator("[data-crop-tile]")).toHaveCount(1);
  await expect(tile(page, "a-fill.jpg")).toContainText("18×24");
  await page.getByRole("button", { name: "Показать остальные фото: 3" }).click();
  await expect(page.locator("[data-crop-tile]")).toHaveCount(4);
  await expect(tile(page, "d-a4.jpg")).toContainText("Файл без изменений");
  await accept(page);
  const id = await create(page);

  const stored = await storedFiles(id);
  expect(stored.map((f) => f.fileName)).toEqual(files.map((f) => f.name));
  const [fill, match, bleed, a4, doc, other, print, printFits] = stored;
  expect(match!.copies).toBe(20);
  await expectPrinted(page, fill!.fileUrl, [24, 18], MIDDLE);
  await expectPrinted(page, match!.fileUrl, [15, 10], [0, 1, 0, 1]);
  for (const [f, i] of [[bleed, 2], [a4, 3], [doc, 4], [other, 5], [print, 6]] as const) expect((await bytesOf(page, f!.fileUrl)).equals(files[i]!.buffer), f!.fileName).toBe(true);
  // 1800 px over 15 cm: only the density is written, the print colours stay.
  expect(await sharp(await bytesOf(page, printFits!.fileUrl)).metadata()).toMatchObject({ space: "cmyk", width: 1800, density: 305 });
});

test("staff: photos on A4 have no step and stay as they are; one is framed from its row", async ({ page }) => {
  const files = [await wide("a.jpg"), await gradient("b.jpg", 1600, 1200), await gradient("c-fits.png.jpg", 1240, 1754)];
  await staffForm(page, files);
  await next(page);
  await expect(page.getByRole("button", { name: "Создать заказ" })).toBeVisible();
  await page.getByRole("button", { name: "Назад" }).last().click();
  // Opened and closed: nothing changes. Framed: accepted at once.
  const frame = row(page, "a.jpg").getByRole("button", { name: "Выбрать кадр" });
  await frame.click();
  await page.locator("[data-crop-done]").click();
  await expect(row(page, "a.jpg").getByTestId("photo-row-note")).toHaveAttribute("data-state", "asIs");
  await frame.click();
  await page.getByRole("dialog").getByRole("button", { name: "На весь лист" }).click();
  await dragToRightEnd(page);
  await expect(row(page, "a.jpg").getByTestId("photo-row-note")).toHaveAttribute("data-state", "framed");
  await next(page);
  await expect(page.getByRole("button", { name: "Создать заказ" })).toBeVisible();
  const [a, b, fits] = await storedFiles(await create(page));
  // 2.5 on 1.414: 0.566 of the width.
  await expectPrinted(page, a!.fileUrl, [29.7, 21], [1 - 297 / 210 / 2.5, 1, 0, 1]);
  expect((await bytesOf(page, b!.fileUrl)).equals(files[1]!.buffer)).toBe(true);
  // Its proportions are the sheet's: only the density is written.
  await expectPrinted(page, fits!.fileUrl, [21, 29.7]);
  const pixels = async (x: Buffer) => sharp(x).raw().toBuffer();
  expect((await pixels(await bytesOf(page, fits!.fileUrl))).equals(await pixels(files[2]!.buffer))).toBe(true);
});

test("staff: the moved frame is stored; after Back another size starts from the picked photo", async ({ page }) => {
  await staffForm(page, [await wide()]);
  await setSize(page, "wide.jpg", ["18", "24"]);
  await next(page);
  await page.locator("[data-crop-tile]").click();
  await dragToRightEnd(page);
  await accept(page);
  await expect(page.getByRole("button", { name: "Создать заказ" })).toBeVisible();

  // Back to the photos, back to the rows: another size, and the first one again.
  await page.getByRole("button", { name: "Назад" }).last().click();
  await expect(step(page)).toBeVisible();
  await page.getByRole("button", { name: "Назад" }).last().click();
  await setSize(page, "wide.jpg", ["10", "10"]);
  await next(page);
  await expect(tile(page, "wide.jpg")).toContainText("10×10");
  await page.locator("[data-crop-tile]").click();
  await dragToRightEnd(page);
  await accept(page);
  const [file] = await storedFiles(await create(page));
  expect(file).toMatchObject({ fileName: "wide.jpg", paperType: "other:10x10" });
  await expectPrinted(page, file!.fileUrl, [10, 10], [0.6, 1, 0, 1]);
});

test("staff: «как есть» for all leaves the bytes, a matching photo has no step at all", async ({ page }) => {
  const files = [await wide("one.jpg"), await gradient("two.jpg", 1000, 1000)];
  await staffForm(page, files);
  for (const f of files) await setSize(page, f.name, ["10", "15"]);
  await next(page);
  await step(page).getByRole("button", { name: "Как есть" }).click();
  await expect(tile(page, "one.jpg")).toContainText("Файл без изменений");
  await accept(page);
  for (const [i, f] of (await storedFiles(await create(page))).entries()) expect((await bytesOf(page, f.fileUrl)).equals(files[i]!.buffer)).toBe(true);

  await page.goto("/admin/orders/new");
  await pick(page, [await gradient("fits.jpg", 1800, 1200)]);
  await setSize(page, "fits.jpg", ["10", "15"]);
  await page.locator("input[type=tel]").first().fill(`+3736${Date.now().toString().slice(-7)}`);
  await next(page);
  await expect(step(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Создать заказ" })).toBeVisible();
});

test("staff: a photo that cannot be prepared can be sent as it is", async ({ page }) => {
  const photo = await wide();
  await staffForm(page, [photo]);
  await setSize(page, "wide.jpg", ["18", "24"]);
  await next(page);
  await accept(page);
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = function (cb) {
      cb(null);
    };
  });
  await page.getByRole("button", { name: "Создать заказ" }).click();
  await expect(page.getByText("Не удалось подготовить «wide.jpg»")).toBeVisible({ timeout: 30_000 });
  const created = page.waitForResponse((r) => r.url().endsWith("/api/admin/orders") && r.request().method() === "POST");
  await page.getByTestId("photo-send-as-is").click();
  const { id } = (await (await created).json()) as { id: string };
  orderIds.push(id);
  const [file] = await storedFiles(id);
  expect((await bytesOf(page, file!.fileUrl)).equals(photo.buffer)).toBe(true);
});

test("staff: a photo added to a saved order; the saved files stay as they are", async ({ page }) => {
  const first = await wide("first.jpg");
  await staffForm(page, [first]);
  await next(page);
  const id = await create(page);
  const [before] = await storedFiles(id);

  const save = async () => {
    const saved = page.waitForResponse((r) => r.url().includes(id) && r.request().method() === "PATCH");
    await page.getByRole("button", { name: "Сохранить" }).last().click();
    expect((await saved).status()).toBe(200);
  };
  // Opened and saved: no step, nothing new.
  await page.goto(`/admin/orders/${id}/edit`);
  await expect(row(page, "first.jpg")).toBeVisible({ timeout: 30_000 });
  await next(page);
  await expect(step(page)).toHaveCount(0);
  await save();
  expect(await storedFiles(id)).toEqual([before]);

  await page.goto(`/admin/orders/${id}/edit`);
  await expect(row(page, "first.jpg")).toBeVisible({ timeout: 30_000 });
  await pick(page, [await wide("second.jpg")]);
  await setSize(page, "second.jpg", ["18", "24"]);
  await next(page);
  await expect(page.locator("[data-crop-tile]")).toHaveCount(1);
  await accept(page);
  await save();
  const after = await storedFiles(id);
  expect(after.map((f) => f.fileName)).toEqual(["first.jpg", "second.jpg"]);
  expect(after[0]).toMatchObject({ id: before!.id, fileUrl: before!.fileUrl });
  await expectPrinted(page, after[1]!.fileUrl, [24, 18], MIDDLE);
});

/** A saved order of one photo 18×24 sent as it is; its line. */
async function photoOrder(page: Page): Promise<{ id: string; lineId: string }> {
  await setSize(page, "old.jpg", ["18", "24"]);
  await next(page);
  await step(page).getByRole("button", { name: "Как есть" }).click();
  await accept(page);
  const id = await create(page);
  const [file] = await storedFiles(id);
  return { id, lineId: file!.orderLineId! };
}

const flag = async (page: Page, id: string, lineId: string) =>
  expect((await page.request.post(`/api/orders/${id}/lines/${lineId}/layout-issue`, { data: { reason: "lowQuality" } })).ok()).toBe(true);

async function replaceWith(page: Page, dialog: Locator, prefix: string, photo: Picked) {
  await dialog.locator("input[type=file]").setInputFiles(photo);
  await dialog.locator("[data-crop-tile]").click();
  await dragToRightEnd(page);
  await expect(dialog).toBeVisible();
  await dialog.getByTestId(`${prefix}-confirm`).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
}

test("staff: «Заменить файл» frames the new photo in the dialog, from the orders list and from the board", async ({ page }) => {
  await staffForm(page, [await wide("old.jpg")]);
  const { id, lineId } = await photoOrder(page);
  const order = await prisma.order.findUniqueOrThrow({ where: { id }, select: { orderNumber: true } });
  await flag(page, id, lineId);
  await page.goto(`/admin/orders?search=${order.orderNumber}`);
  await page.getByTestId(`admin-line-replace-file-${lineId}`).filter({ visible: true }).first().click({ timeout: 30_000 });
  await replaceWith(page, page.getByTestId("staff-replace-file-dialog"), "staff-replace-file", await wide("new.jpg"));
  let [file] = await storedFiles(id);
  expect(file).toMatchObject({ fileName: "new.jpg", paperType: "other:18x24" });
  await expectPrinted(page, file!.fileUrl, [24, 18], RIGHT_END);

  await flag(page, id, lineId);
  await page.context().clearCookies();
  await staffLogin(page, "e2e-workshop@anvi.test");
  await page.goto("/admin/workshop-board");
  await page.getByTestId(`line-replace-layout-${lineId}`).filter({ visible: true }).first().click({ timeout: 60_000 });
  await replaceWith(page, page.getByTestId("staff-replace-file-dialog"), "staff-replace-file", await wide("third.jpg"));
  [file] = await storedFiles(id);
  expect(file!.fileName).toBe("third.jpg");
  await expectPrinted(page, file!.fileUrl, [24, 18], RIGHT_END);
});

test("dealer: «Заменить файл» on A4 sends the file as it is, framed on request", async ({ page }) => {
  await dealerLogin(page);
  await page.goto("/cabinet/orders/new");
  await pick(page, [await wide("old.jpg")]);
  await setType(page, "old.jpg", /^Выберите тип/, /^Печать на бумаге/);
  await next(page);
  const id = await create(page);
  await page.goto(`/cabinet/orders/${id}`);
  const dialog = page.getByTestId("replace-file-dialog");
  for (const framed of [false, true]) {
    const photo = await wide(framed ? "two.jpg" : "one.jpg");
    await page.getByRole("button", { name: "Заменить файл" }).click({ timeout: 30_000 });
    await dialog.locator("input[type=file]").setInputFiles(photo);
    await expect(dialog.getByTestId("photo-row-note")).toContainText("Файл уйдёт как есть");
    if (framed) {
      await dialog.getByRole("button", { name: "Выбрать кадр" }).click();
      await dialog.getByRole("button", { name: "Фото целиком" }).click();
    }
    await dialog.getByTestId("replace-file-confirm").click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    const [file] = await storedFiles(id);
    expect(file!.fileName).toBe(photo.name);
    if (framed) await expectPrinted(page, file!.fileUrl, [29.7, 21]);
    else expect((await bytesOf(page, file!.fileUrl)).equals(photo.buffer)).toBe(true);
  }
});

test("dealer: the wizard has the same step, «Заменить файл» as well", async ({ page }) => {
  await dealerLogin(page);
  await page.goto("/cabinet/orders/new");
  await pick(page, [await wide("old.jpg")]);
  // Nothing to frame before the type is chosen.
  await setType(page, "old.jpg", /^Выберите тип/, /^Печать на бумаге/);
  await setSize(page, "old.jpg", ["18", "24"]);
  await next(page);
  await page.locator("[data-crop-tile]").click();
  await dragToRightEnd(page);
  await accept(page);
  const id = await create(page);
  const [file] = await storedFiles(id);
  await expectPrinted(page, file!.fileUrl, [24, 18], RIGHT_END);

  await page.goto(`/cabinet/orders/${id}`);
  await page.getByRole("button", { name: "Заменить файл" }).click({ timeout: 30_000 });
  await replaceWith(page, page.getByTestId("replace-file-dialog"), "replace-file", await wide("new.jpg"));
  const [now] = await storedFiles(id);
  expect(now).toMatchObject({ fileName: "new.jpg", paperType: "other:18x24" });
  await expectPrinted(page, now!.fileUrl, [24, 18], RIGHT_END);
});

const uploads = "**/api/upload-url**";

test("staff: slow uploads, a double click, a refused upload: one order, every photo in its own frame", async ({ page }) => {
  const names = ["a.jpg", "b.jpg", "c.jpg"];
  await staffForm(page, await Promise.all(names.map((n) => wide(n))));
  await setSize(page, "a.jpg", ["18", "24"]);
  await setSize(page, "b.jpg", ["10", "10"]);
  await setSize(page, "c.jpg", ["18", "24"]);
  await next(page);
  await tile(page, "c.jpg").click();
  await dragToRightEnd(page);
  await accept(page);
  let puts = 0;
  let orders = 0;
  page.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/admin/orders") && orders++);
  await page.route(uploads, async (r) => {
    if (r.request().method() === "PUT" && ++puts === 2) return r.abort("connectionreset");
    await new Promise((done) => setTimeout(done, 300));
    return r.continue();
  });
  const submit = page.getByRole("button", { name: "Создать заказ" });
  await submit.dblclick();
  await expect(page.locator("p.text-red-500")).toBeVisible({ timeout: 30_000 });
  await expect(submit).toBeEnabled();
  expect(orders).toBe(0);
  const created = page.waitForResponse((r) => r.url().endsWith("/api/admin/orders") && r.request().method() === "POST", { timeout: 60_000 });
  await submit.dblclick();
  const { id } = (await (await created).json()) as { id: string };
  orderIds.push(id);
  await expect(page).not.toHaveURL(/orders\/new/, { timeout: 30_000 });
  expect(orders).toBe(1);
  const stored = await storedFiles(id);
  expect(stored.map((f) => f.fileName)).toEqual(names);
  await expectPrinted(page, stored[0]!.fileUrl, [24, 18], MIDDLE);
  await expectPrinted(page, stored[1]!.fileUrl, [10, 10], [0.3, 0.7, 0, 1]);
  await expectPrinted(page, stored[2]!.fileUrl, [24, 18], RIGHT_END);
});

test("staff: sizes changed, rows removed and added back and forth between the steps", async ({ page }) => {
  await staffForm(page, await Promise.all(["a.jpg", "b.jpg", "c.jpg"].map((n) => wide(n))));
  for (const n of ["a.jpg", "b.jpg", "c.jpg"]) await setSize(page, n, ["18", "24"]);
  await next(page);
  await tile(page, "b.jpg").click();
  await dragToRightEnd(page);
  await accept(page);
  const back = page.getByRole("button", { name: "Назад" }).last();
  await back.click();
  await back.click();
  await row(page, "a.jpg").getByRole("button", { name: "Убрать файл из заказа" }).click();
  await expect(row(page, "a.jpg")).toHaveCount(0);
  // Straight on while the new picture is still being read.
  await setSize(page, "c.jpg", ["10", "10"]);
  await pick(page, [await wide("d.jpg")]);
  await setSize(page, "d.jpg", ["18", "24"]);
  await next(page);
  // Only what is new is asked: the size of one, the other picture itself.
  await expect(page.locator("[data-crop-tile]")).toHaveCount(2);
  await accept(page);
  const stored = await storedFiles(await create(page));
  expect(stored.map((f) => [f.fileName, f.paperType])).toEqual([["b.jpg", "other:18x24"], ["c.jpg", "other:10x10"], ["d.jpg", "other:18x24"]]);
  await expectPrinted(page, stored[0]!.fileUrl, [24, 18], RIGHT_END);
  await expectPrinted(page, stored[1]!.fileUrl, [10, 10], [0.3, 0.7, 0, 1]);
  await expectPrinted(page, stored[2]!.fileUrl, [24, 18], MIDDLE);
});
