/**
 * E2E: «Что напечатаем» on both sites. The test picture's colour tells the
 * place (red = left to right, green = top to bottom), so the uploaded file
 * shows which part of it is printed.
 */
import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";

const gradient = async (name: string, width: number, height: number) => {
  const px = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      px[i] = Math.round((x / (width - 1)) * 255);
      px[i + 1] = Math.round((y / (height - 1)) * 255);
    }
  return { name, mimeType: "image/jpeg", buffer: await sharp(px, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer() };
};

/** A stored upload: pixels, dpi and the part of the picture on it (shares, left / right / top / bottom). */
async function stored(page: Page, key: string) {
  const res = await page.request.get(`/api/public/file?key=${encodeURIComponent(key)}`);
  expect(res.status()).toBe(200);
  const file = sharp(await res.body());
  const { density } = await file.metadata();
  const { data, info } = await file.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number, c: number): number => data[(y * info.width + x) * info.channels + c]! / 255;
  const midX = info.width >> 1;
  const midY = info.height >> 1;
  return {
    width: info.width,
    height: info.height,
    density,
    zone: [at(2, midY, 0), at(info.width - 3, midY, 0), at(midX, 2, 1), at(midX, info.height - 3, 1)],
  };
}

function expectZone(zone: number[], expected: number[]) {
  expected.forEach((v, i) => expect(zone[i], `side ${i} of ${zone}`).toBeCloseTo(v, 1.7));
}

/** The keys of the files the page uploads. */
function watchUploads(page: Page): string[] {
  const keys: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().includes("/api/upload-url?")) keys.push(new URL(r.url()).searchParams.get("key")!);
  });
  return keys;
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

// 5:2 on 18×24 (4:3): 8/15 of the width stays.
const RIGHT_END = [7 / 15, 1, 0, 1];
const wide = () => gradient("wide.jpg", 3000, 1200);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

test.describe("print.anvi.md", () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  async function toFiles(page: Page, files: Awaited<ReturnType<typeof gradient>>[], [width, height]: [string, string]) {
    await page.goto("/");
    await expect(page.getByTestId("upload-step1-next")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("upload-file-input").setInputFiles(files);
    // Opened: the list under the size menu does not move any more.
    await expect(page.locator('img[src^="data:image"], img[src^="blob:"]').first()).toBeVisible();
    await page.getByRole("combobox", { name: /^Размер/ }).first().click();
    await page.getByRole("option", { name: /Друг/ }).click();
    await page.getByPlaceholder(/Ширина/i).fill(width);
    await page.getByPlaceholder(/Высота/i).fill(height);
    await page.getByTestId("upload-step1-next").click();
  }

  async function order(page: Page) {
    await page.getByTestId("upload-phone").fill(`+3736${Date.now().toString().slice(-7)}`);
    await page.getByTestId("upload-step2-next").click();
    await page.getByTestId("upload-gdpr-checkbox").check();
    await page.getByTestId("upload-submit").click();
    await expect(page.getByTestId("upload-success")).toBeVisible({ timeout: 60_000 });
  }

  test("the moved frame is what is uploaded", async ({ page }) => {
    const keys = watchUploads(page);
    await toFiles(page, [await wide()], ["18", "24"]);
    await page.locator("[data-crop-tile]").click();
    await dragToRightEnd(page);
    await page.getByTestId("upload-crop-confirm").click();
    await order(page);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/wide_18x24\.jpg$/);
    const file = await stored(page, keys[0]!);
    // 1200 px over 18 cm = 169 dpi.
    expect(file).toMatchObject({ width: 1597, height: 1198, density: 169 });
    expectZone(file.zone, RIGHT_END);
  });

  test("a matching picture has no such step and goes untouched", async ({ page }) => {
    const keys = watchUploads(page);
    const picture = await gradient("match.jpg", 1800, 1200);
    await toFiles(page, [picture], ["10", "15"]);
    await expect(page.getByTestId("upload-phone")).toBeVisible();
    await expect(page.locator("[data-crop-panel]")).toHaveCount(0);
    await order(page);
    const res = await page.request.get(`/api/public/file?key=${encodeURIComponent(keys[0]!)}`);
    expect((await res.body()).equals(picture.buffer)).toBe(true);
  });
});

test.describe("anvi.md /printare", () => {
  const cart = (page: Page) =>
    page.evaluate(() => (JSON.parse(localStorage.getItem("anvi_shop_cart_v1") ?? '{"lines":[]}') as { lines: { files: { fileKey: string; fileName: string }[] }[] }).lines);
  const rows = (page: Page) => page.locator('li:has([id$="-size"])');
  const toCart = (page: Page) => page.locator("button.shop-btn-dark:visible", { hasText: /корзин/ }).last();

  async function pick(page: Page, files: Awaited<ReturnType<typeof gradient>>[]) {
    await page.goto("/shop/printare?lang=ru");
    await page.getByRole("tab", { name: /Фото/ }).click();
    await page.locator('input[type="file"]').first().setInputFiles(files);
    for (let i = 0; i < files.length; i++) await expect(rows(page).nth(i)).toContainText(/\d+×\d+ px/);
  }

  async function setSize(page: Page, row: number, size: string) {
    await rows(page).nth(row).locator('[id$="-size"]').click();
    await page.getByRole("option", { name: size }).first().click();
  }

  test("the moved frame is what is ordered", async ({ page }) => {
    await pick(page, [await wide()]);
    await setSize(page, 0, "18×24");
    await toCart(page).click();
    await page.locator("[data-crop-tile]").click();
    await dragToRightEnd(page);
    await page.locator("[data-crop-confirm]").click();
    await expect.poll(async () => (await cart(page)).length, { timeout: 30_000 }).toBe(1);
    const [ordered] = (await cart(page))[0]!.files;
    expect(ordered!.fileName).toBe("wide_18x24.jpg");
    const file = await stored(page, ordered!.fileKey);
    expect(file).toMatchObject({ width: 1597, height: 1198, density: 169 });
    expectZone(file.zone, RIGHT_END);
  });

  test("a matching photo goes to the cart at once; another size later asks what to print, not for the file again", async ({ page }) => {
    await pick(page, [await gradient("match.jpg", 1800, 1200)]);
    await expect(rows(page).first()).not.toContainText("Загру");
    await toCart(page).click();
    await expect.poll(async () => (await cart(page)).length).toBe(1);
    await expect(page.locator("[data-crop-dialog]")).toHaveCount(0);
    expect((await cart(page))[0]!.files[0]!.fileName).toBe("match.jpg");

    let fetched = 0;
    page.on("request", (r) => (fetched += Number(r.url().includes("/api/public/file?key=uploads"))));
    const asked = async () => {
      await page.locator('a[href*="edit="]:visible').first().click();
      await setSize(page, 0, "18×24");
      await expect(rows(page).first().getByRole("button", { name: "Выбрать зону" })).toBeVisible({ timeout: 15_000 });
      await expect(page.locator("[data-crop-again]")).toHaveCount(0);
    };
    // The same visit: the picture is still at hand.
    await page.locator('a[href*="/cos"]:visible').first().click();
    await asked();
    expect(fetched).toBe(0);
    // After a reload it comes back from the storage.
    await page.goto("/shop/cos?lang=ru");
    await asked();
    expect(fetched).toBe(1);
  });

  test("confirming while a matching photo is still uploading waits for it and adds the line once", async ({ page }) => {
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (letGo = resolve));
    await page.route("**/api/upload-url?key=*match*", async (route) => {
      await held;
      await route.continue();
    });
    await pick(page, [await gradient("match.jpg", 1800, 1200), await wide()]);
    await toCart(page).click();
    await page.locator("[data-crop-confirm]").click();
    await expect(page.locator("[data-crop-dialog] [role=status]")).toContainText("Загружаем фото: 1 из 2", { timeout: 20_000 });
    expect(await cart(page)).toHaveLength(0);
    letGo();
    await expect(page.locator("[data-crop-dialog]")).toHaveCount(0, { timeout: 20_000 });
    const lines = await cart(page);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.files.map((f) => f.fileName)).toEqual(["match.jpg", "wide_10x15.jpg"]);
  });

  test("an upload that fails while confirming says so, and confirming again adds the line", async ({ page }) => {
    let lost = 0;
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (letGo = resolve));
    await page.route("**/api/upload-url?key=*match*", async (route) => {
      if (lost++) return route.continue();
      await held;
      return route.abort("connectionreset");
    });
    await pick(page, [await gradient("match.jpg", 1800, 1200), await wide()]);
    await toCart(page).click();
    await page.locator("[data-crop-confirm]").click();
    letGo();
    await expect(page.locator("[data-crop-dialog] [role=alert]")).toContainText("Не удалось загрузить: match.jpg", { timeout: 20_000 });
    expect(await cart(page)).toHaveLength(0);
    await page.locator("[data-crop-confirm]").click();
    await expect.poll(async () => (await cart(page)).length, { timeout: 20_000 }).toBe(1);
  });

  test("magnets: the ready file in the order, a polaroid as picked, a size not made as a magnet asks again", async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/shop/magneti-foto?lang=ru");
    await expect(page.getByText("Готово за 2–3 рабочих дня")).toBeVisible();
    await page.locator('input[type="file"]').first().setInputFiles([await wide(), await gradient("card.jpg", 1600, 1200)]);
    await expect(rows(page).nth(1)).toContainText(/\d+×\d+ px/);
    await setSize(page, 1, "Polaroid");
    await expect(rows(page).nth(1).getByTestId("polaroid-preview")).toBeVisible();
    await expect(rows(page).nth(1).getByRole("button", { name: "Выбрать зону" })).toHaveCount(0);
    await toCart(page).click();
    await expect(page.locator("[data-crop-tile]")).toHaveCount(1);
    await page.locator("[data-crop-confirm]").click();
    await expect.poll(async () => (await cart(page)).length, { timeout: 30_000 }).toBe(1);
    expect((await cart(page))[0]!.files.map((f) => f.fileName)).toEqual(["wide_10x15.jpg", "card.jpg"]);

    // Paper 30×45, then a magnet: 30×42 is another cut.
    await page.locator('input[type="file"]').first().setInputFiles([await wide()]);
    await expect(rows(page).first()).toContainText(/\d+×\d+ px/);
    const kind = async (name: RegExp) => {
      await rows(page).first().locator('[id$="-kind"]').click();
      await page.getByRole("option", { name }).click();
    };
    await kind(/бумаг/);
    await expect(page.getByText("Готово за 1–2 рабочих дня")).toBeVisible();
    await setSize(page, 0, "30×45");
    await rows(page).first().getByRole("button", { name: "Выбрать зону" }).click();
    await page.locator("[data-crop-done]").click();
    await page.locator("[data-crop-confirm]").click();
    await expect(page.locator("[data-crop-dialog]")).toHaveCount(0, { timeout: 30_000 });
    await expect(rows(page).first().getByRole("button", { name: "Выбрать зону" })).toHaveCount(0);
    await kind(/агнит/);
    await expect(rows(page).first()).toContainText("30×42");
    await expect(rows(page).first().getByRole("button", { name: "Выбрать зону" })).toBeVisible();
    await kind(/бумаг/);
    await expect(rows(page).first().getByRole("button", { name: "Выбрать зону" })).toHaveCount(0);
  });

  test("closing the window while it waits adds nothing", async ({ page }) => {
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (letGo = resolve));
    await page.route("**/api/upload-url?key=*match*", async (route) => {
      await held;
      await route.continue();
    });
    await pick(page, [await gradient("match.jpg", 1800, 1200), await wide()]);
    await toCart(page).click();
    await page.locator("[data-crop-confirm]").click();
    await expect(page.locator("[data-crop-dialog] [role=status]")).toContainText("1 из 2", { timeout: 20_000 });
    await page.keyboard.press("Escape");
    letGo();
    await expect(rows(page).first()).not.toContainText("Загру", { timeout: 20_000 });
    expect(await cart(page)).toHaveLength(0);
    await toCart(page).click();
    await expect.poll(async () => (await cart(page)).length).toBe(1);
  });
});
