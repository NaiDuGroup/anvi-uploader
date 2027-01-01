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
    await page.getByTestId("upload-section-photo").click();
    await page.getByTestId("upload-file-input").setInputFiles(files);
    // Opened: the list under the size menu does not move any more.
    await expect(page.locator('img[src^="data:image"], img[src^="blob:"]').first()).toBeVisible();
    await page.getByRole("combobox", { name: /^Размер/ }).first().click();
    await page.getByRole("option", { name: /Друг/ }).click();
    await page.getByPlaceholder(/Ширина/i).fill(width);
    await page.getByPlaceholder(/Высота/i).fill(height);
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
    await page.getByTestId("upload-crop-photos").click();
    await page.locator("[data-crop-tile]").click();
    await dragToRightEnd(page);
    await page.getByTestId("upload-crop-confirm").click();
    await page.getByTestId("upload-step1-next").click();
    await order(page);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/wide_18x24\.jpg$/);
    const file = await stored(page, keys[0]!);
    // 1200 px over 18 cm = 169 dpi.
    expect(file).toMatchObject({ width: 1597, height: 1198, density: 169 });
    expectZone(file.zone, RIGHT_END);
  });

  test("a matching picture has no such step; its file keeps the pixels and gets the paper's size", async ({ page }) => {
    const keys = watchUploads(page);
    const picture = await gradient("match.jpg", 1800, 1200);
    await toFiles(page, [picture], ["10", "15"]);
    await expect(page.getByTestId("upload-crop-photos")).toHaveCount(0);
    await page.getByTestId("upload-step1-next").click();
    await expect(page.getByTestId("upload-phone")).toBeVisible();
    await expect(page.locator("[data-crop-panel]")).toHaveCount(0);
    await order(page);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/match_10x15\.jpg$/);
    // 1200 px over 10 cm = 305 dpi.
    expect(await stored(page, keys[0]!)).toMatchObject({ width: 1800, height: 1200, density: 305 });
    const res = await page.request.get(`/api/public/file?key=${encodeURIComponent(keys[0]!)}`);
    const pixels = (b: Buffer) => sharp(b).raw().toBuffer();
    expect((await pixels(await res.body())).equals(await pixels(picture.buffer))).toBe(true);
  });

  test("a photo and a document: a size from the list, colour by kind, the summary, the document untouched", async ({ page }) => {
    const keys = watchUploads(page);
    const sent = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/orders");
    const doc = { name: "contract.txt", mimeType: "text/plain", buffer: Buffer.from("contract") };
    await page.goto("/");
    await expect(page.getByTestId("upload-step1-next")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("upload-section-photo").click();
    await page.getByTestId("upload-file-input").setInputFiles([await gradient("match.jpg", 1800, 1200)]);
    const color = page.getByRole("button", { name: "Цвет", exact: true });
    const bw = page.getByRole("button", { name: "Ч/Б", exact: true });
    await expect(page.getByTestId("upload-file-list")).toContainText("match.jpg");
    await expect(color).toHaveCount(0);
    await page.getByTestId("upload-section-doc").click();
    await page.getByTestId("upload-file-input").setInputFiles([doc]);
    // Each part has its settings: a photo is always in colour, the document starts black and white.
    await expect(page.getByTestId("upload-elsewhere")).toContainText("фото: 1 файл");
    await expect(bw).toHaveAttribute("aria-pressed", "true");
    // The settings come before the files.
    const top = async (l: ReturnType<typeof page.getByTestId>) => (await l.boundingBox())!.y;
    expect(await top(color)).toBeLessThan(await top(page.getByTestId("upload-file-list")));
    await expect(page.getByTestId("upload-total")).toContainText("6 лей");
    await expect(page.getByTestId("upload-total")).toContainText("Ещё 1 файл: цену подтвердит студия");
    await page.getByTestId("upload-step1-next").click();
    await page.getByTestId("upload-phone").fill(`+3736${Date.now().toString().slice(-7)}`);
    await page.getByTestId("upload-step2-next").click();
    const summary = page.getByTestId("upload-summary");
    await expect(summary).toContainText("2 файла");
    await expect(summary.getByRole("listitem")).toHaveText([/1 файл · Фото 10×15 · Глянцевая · по 1 копии · 6 лей\s*match\.jpg/, /1 файл · Документ A4 · чёрно-белая печать · по 1 копии · цену подтвердит студия\s*contract\.txt/]);
    await page.getByTestId("upload-gdpr-checkbox").check();
    await page.getByTestId("upload-submit").click();
    await expect(page.getByTestId("upload-success")).toBeVisible({ timeout: 60_000 });
    const body = (await sent).postDataJSON() as { files: { fileName: string; color: string; paperType: string }[] };
    expect(body.files.map((f) => [f.fileName, f.color, f.paperType])).toEqual([
      ["match_10x15.jpg", "color", "other:10x15"],
      ["contract.txt", "bw", "A4"],
    ]);
    const res = await page.request.get(`/api/public/file?key=${encodeURIComponent(keys.find((k) => k.endsWith("contract.txt"))!)}`);
    expect((await res.body()).toString()).toBe("contract");
  });

  test("a large sheet keeps the picture's resolution: a PNG its pixels, a turned JPEG its pixels and its turn", async ({ page }) => {
    const keys = watchUploads(page);
    const sheet = () => sharp({ create: { width: 4961, height: 7016, channels: 3, background: "#a33a55" } });
    const lying = sharp({ create: { width: 7016, height: 4961, channels: 3, background: "#a33a55" } });
    await page.goto("/");
    await expect(page.getByTestId("upload-step1-next")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("upload-file-input").setInputFiles([
      { name: "plan.png", mimeType: "image/png", buffer: await sheet().png().toBuffer() },
      { name: "foto.jpg", mimeType: "image/jpeg", buffer: await lying.withMetadata({ orientation: 6 }).jpeg().toBuffer() },
    ]);
    await expect(page.locator('img[src^="data:image"]')).toHaveCount(2, { timeout: 20_000 });
    await page.getByRole("combobox", { name: /^Размер/ }).click();
    await page.getByRole("option", { name: /^A2/ }).click();
    await page.getByTestId("upload-step1-next").click();
    await order(page);
    // Three go up at once: the order of the picked files says nothing of which is first.
    keys.sort((a, b) => Number(b.endsWith(".png")) - Number(a.endsWith(".png")));
    expect(keys.map((k) => k.replace(/^.*-/, ""))).toEqual(["plan_A2.png", "foto_A2.jpg"]);
    const meta = async (key: string) => sharp(await (await page.request.get(`/api/public/file?key=${encodeURIComponent(key)}`)).body()).metadata();
    expect(await meta(keys[0]!)).toMatchObject({ width: 4961, height: 7016, density: 300, format: "png" });
    expect(await meta(keys[1]!)).toMatchObject({ width: 7016, height: 4961, density: 300, orientation: 6 });
  });

  test("a colour chosen by hand stays when a photo is added", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("upload-step1-next")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("upload-file-input").setInputFiles([await gradient("a.jpg", 600, 400)]);
    const bw = page.getByRole("button", { name: "Ч/Б", exact: true });
    await bw.click();
    await page.getByTestId("upload-file-input").setInputFiles([await gradient("b.jpg", 600, 400)]);
    await expect(page.getByTestId("upload-file-list")).toContainText("b.jpg");
    await expect(bw).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /Разные параметры/ }).click();
    for (const i of [0, 1]) await expect(bw.nth(i)).toHaveAttribute("aria-pressed", "true");
  });

  test("a square photo starts whole and is asked about; only the marked ones can be shown, and none vanishes when opened", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const mild = (n: number) => gradient(`mild${n}.jpg`, 1600, 1200);
    await page.goto("/");
    await expect(page.getByTestId("upload-step1-next")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("upload-section-photo").click();
    await page.getByTestId("upload-file-input-mobile").setInputFiles([await gradient("square.jpg", 1200, 1200), ...(await Promise.all([1, 2, 3, 4, 5, 6].map(mild))), await wide()]);
    await expect(page.locator('img[src^="data:image"]')).toHaveCount(8);
    await expect(page.getByText("Лучше проверить: 2 файла")).toBeVisible();
    await page.getByTestId("upload-crop-photos").click();

    const tiles = page.locator("[data-crop-tile]");
    await expect(tiles).toHaveCount(8);
    await expect(tiles.first()).toContainText("Белые поля");
    await expect(tiles.first()).toContainText("Проверьте");
    await expect(page.locator("[data-crop-mixed]")).toHaveText("Сейчас: на весь лист – 7, целиком – 1.");
    const only = page.getByRole("button", { name: /^Проверить \(/ });
    await expect(only).toHaveText("Проверить (2)");
    await only.click();
    await expect(tiles).toHaveCount(2);

    // The arrows go through these two only; both stay in the list after a look.
    await tiles.first().click();
    const editor = page.locator("[data-crop-editor]");
    await expect(editor).toContainText("1 из 2");
    await editor.getByRole("button", { name: "Следующее фото" }).click();
    await expect(editor).toContainText("wide.jpg");
    await expect(editor.getByRole("button", { name: "Следующее фото" })).toBeDisabled();
    await page.locator("[data-crop-done]").click();
    await expect(tiles).toHaveCount(2);
    await expect(tiles.last()).toBeFocused();
    await expect(page.locator("[data-crop-look]")).toHaveText("Проверять больше нечего.");
    await page.getByRole("button", { name: "Все (8)" }).click();
    await expect(tiles).toHaveCount(8);
    await expect(only).toBeDisabled();

    // Back from the large view the grid is at the last picture looked at.
    await tiles.first().click();
    for (let i = 0; i < 7; i++) await editor.getByRole("button", { name: "Следующее фото" }).click();
    await page.locator("[data-crop-done]").click();
    await expect(tiles.last()).toBeInViewport();
    await expect(tiles.last()).toBeFocused();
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
    expect((await cart(page))[0]!.files[0]!.fileName).toBe("match_10x15.jpg");
    expect(await stored(page, (await cart(page))[0]!.files[0]!.fileKey)).toMatchObject({ width: 1800, height: 1200, density: 305 });

    const fetched: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/public/file?key=uploads")) fetched.push(new URL(r.url()).searchParams.get("key")!);
    });
    const asked = async () => {
      await page.locator('a[href*="edit="]:visible').first().click();
      await setSize(page, 0, "18×24");
      await expect(rows(page).first().getByRole("button", { name: "Выбрать зону" })).toBeVisible({ timeout: 15_000 });
      await expect(page.locator("[data-crop-again]")).toHaveCount(0);
    };
    // The same visit: the picture is still at hand.
    await page.locator('a[href*="/cos"]:visible').first().click();
    await asked();
    expect(fetched).toHaveLength(0);
    // After a reload it comes back from the storage.
    await page.goto("/shop/cos?lang=ru");
    await asked();
    expect(fetched).toHaveLength(1);
    // The picked picture, not the file made for 10×15.
    expect(fetched[0]).toMatch(/match\.jpg$/);

    // A size of the same proportions: no question, a new file from the picked picture.
    await setSize(page, 0, "20×30");
    await expect(rows(page).first().getByRole("button", { name: "Выбрать зону" })).toHaveCount(0);
    await page.locator("button.shop-btn-dark:visible", { hasText: /Сохранить|Обновить/ }).last().click();
    await expect.poll(async () => (await cart(page))[0]!.files[0]!.fileName, { timeout: 20_000 }).toBe("match_20x30.jpg");
    // 1800 px over 30 cm is 152.4 dpi: a whole dpi would be 0.8 mm off, so the picture is drawn anew.
    expect(await stored(page, (await cart(page))[0]!.files[0]!.fileKey)).toMatchObject({ width: 1795, height: 1197, density: 152 });
  });

  test("a square photo is printed whole unless the customer fills the sheet, and that choice stays", async ({ page }) => {
    await pick(page, [await gradient("square.jpg", 1200, 1200)]);
    await toCart(page).click();
    const tile = page.locator("[data-crop-tile]");
    await expect(tile).toContainText("Белые поля");
    await expect(tile).toContainText("Проверьте");
    await tile.click();
    await page.locator("[data-crop-editor]").getByRole("button", { name: "На весь лист" }).click();
    await page.locator("[data-crop-done]").click();
    await expect(tile).toContainText("Обрежется 33%");
    await page.keyboard.press("Escape");
    await toCart(page).click();
    await expect(tile).toContainText("Обрежется 33%");
  });

  test("confirming while a matching photo is still uploading waits for it and adds the line once", async ({ page }) => {
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (letGo = resolve));
    await page.route("**/api/upload-url?key=*match.jpg*", async (route) => {
      await held;
      await route.continue();
    });
    await pick(page, [await gradient("match.jpg", 1800, 1200), await wide()]);
    await toCart(page).click();
    await page.locator("[data-crop-confirm]").click();
    await expect(page.locator("[data-crop-dialog] [role=status]:not([data-crop-look])")).toContainText("Загружаем фото: 2 из 3", { timeout: 20_000 });
    expect(await cart(page)).toHaveLength(0);
    letGo();
    await expect(page.locator("[data-crop-dialog]")).toHaveCount(0, { timeout: 20_000 });
    const lines = await cart(page);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.files.map((f) => f.fileName)).toEqual(["match_10x15.jpg", "wide_10x15.jpg"]);
  });

  test("an upload that fails while confirming says so, and confirming again adds the line", async ({ page }) => {
    let lost = 0;
    let letGo: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (letGo = resolve));
    await page.route("**/api/upload-url?key=*match.jpg*", async (route) => {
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
    await page.route("**/api/upload-url?key=*match.jpg*", async (route) => {
      await held;
      await route.continue();
    });
    await pick(page, [await gradient("match.jpg", 1800, 1200), await wide()]);
    await toCart(page).click();
    await page.locator("[data-crop-confirm]").click();
    await expect(page.locator("[data-crop-dialog] [role=status]:not([data-crop-look])")).toContainText("2 из 3", { timeout: 20_000 });
    await page.keyboard.press("Escape");
    letGo();
    await expect(rows(page).first()).not.toContainText("Загру", { timeout: 20_000 });
    expect(await cart(page)).toHaveLength(0);
    await toCart(page).click();
    await expect.poll(async () => (await cart(page)).length).toBe(1);
  });

  test("photos added while others are being opened: every one is opened and uploaded", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/shop/printare?lang=ru");
    await page.getByRole("tab", { name: /Фото/ }).click();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    // Picked one after another from the page itself: the moments between two renders are too short for the test's own clicks.
    await page.evaluate(async () => {
      const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [900, 600];
      const ctx = canvas.getContext("2d")!;
      for (let i = 0; i < 30; i++) {
        ctx.fillStyle = `hsl(${i * 12} 70% 50%)`;
        ctx.fillRect(0, 0, 900, 600);
        const blob = await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b!), "image/jpeg"));
        const dt = new DataTransfer();
        dt.items.add(new File([blob], `p${i}.jpg`, { type: "image/jpeg" }));
        input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((ok) => setTimeout(ok, (i * 7) % 40));
      }
    });
    await expect(rows(page)).toHaveCount(30);
    await expect(rows(page).filter({ hasText: /\d+×\d+ px/ })).toHaveCount(30, { timeout: 45_000 });
    await expect(rows(page).filter({ hasText: "Загру" })).toHaveCount(0, { timeout: 30_000 });
  });

  test("photos confirmed from their rows are not asked about again beside a matching one", async ({ page }) => {
    await pick(page, [await gradient("match.jpg", 1800, 1200), await wide()]);
    await rows(page).nth(1).getByRole("button", { name: "Выбрать зону" }).click();
    await page.locator("[data-crop-done]").click();
    await page.locator("[data-crop-confirm]").click();
    await expect(page.locator("[data-crop-dialog]")).toHaveCount(0, { timeout: 20_000 });
    await page.route("**/api/upload-url?key=*match_10x15*", async (route) => {
      await new Promise((ok) => setTimeout(ok, 1000));
      await route.continue();
    });
    await toCart(page).click();
    await expect(page.locator("[data-crop-dialog]")).toContainText("Готовим фото");
    await expect(page.locator("[data-crop-tile], [data-crop-confirm]")).toHaveCount(0);
    await expect.poll(async () => (await cart(page)).length, { timeout: 20_000 }).toBe(1);
    expect((await cart(page))[0]!.files.map((f) => f.fileName)).toEqual(["match_10x15.jpg", "wide_10x15.jpg"]);
  });

  test("a file still on its way for the size chosen before does not replace the new one", async ({ page }) => {
    const letGo: Record<string, () => void> = {};
    for (const name of ["a_10x15", "b_20x30"]) {
      const held = new Promise<void>((resolve) => (letGo[name] = resolve));
      await page.route(`**/api/upload-url?key=*${name}*`, async (route) => {
        await held;
        await route.continue();
      });
    }
    const sent = (name: string) => page.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes(name));
    await pick(page, [await gradient("a.jpg", 1800, 1200), await gradient("b.jpg", 1800, 1200)]);
    const old = page.waitForRequest((r) => r.method() === "PUT" && r.url().includes("a_10x15"));
    await toCart(page).click();
    await old;
    await page.keyboard.press("Escape");
    await setSize(page, 0, "20×30");
    await setSize(page, 1, "20×30");
    const fresh = sent("a_20x30");
    await toCart(page).click();
    await fresh;
    const late = sent("a_10x15");
    letGo["a_10x15"]!();
    await late;
    letGo["b_20x30"]!();
    await expect.poll(async () => (await cart(page)).length, { timeout: 20_000 }).toBe(1);
    expect((await cart(page))[0]!.files.map((f) => f.fileName)).toEqual(["a_20x30.jpg", "b_20x30.jpg"]);
  });
});
