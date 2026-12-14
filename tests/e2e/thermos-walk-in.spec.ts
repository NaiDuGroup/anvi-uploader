/**
 * E2E: the walk-in thermos (`/thermos`) on a phone — dragging an element in one
 * movement, the browser's «back», the abandoned page, and a browser without 3D.
 * Seeds the thermos in the LOCAL database when it has none and removes it after.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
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
const SKU = "VR-TERMOS-TEMP";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });


const orderPhone = `+3736${Date.now().toString().slice(-7)}`;
let prisma: PrismaClient;
let itemId: string | null = null;
let categoryId: string | null = null;

test.beforeAll(async () => {
  test.skip(!isLocalDb, "local database only");
  prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  if (await prisma.stockItem.findUnique({ where: { sku: SKU } })) return;
  let category = await prisma.stockCategory.findUnique({ where: { code: "thermoses" } });
  if (!category) {
    category = await prisma.stockCategory.create({
      data: { code: "thermoses", kind: "product", nameRu: "Термосы", nameRo: "Termosuri", nameEn: "Thermoses", unit: "pcs", sortOrder: 4, printMethods: ["uv"] },
    });
    categoryId = category.id;
  }
  const item = await prisma.stockItem.create({
    data: {
      categoryId: category.id,
      sku: SKU,
      nameRu: "Термос",
      nameRo: "Termos",
      nameEn: "Thermos",
      attributes: { uvPrimer: false, uvVarnish: false, printWidthCm: 17, printHeightCm: 2.5, uvWhiteLayers: 1, printSizeEditable: true },
      variants: { create: { sku: `${SKU}-WHITE`, options: { color: "белый", colorHex: "#ffffff" }, sellPrice: 220, stockQuantity: 10 } },
    },
  });
  itemId = item.id;
});

test.afterAll(async () => {
  if (!prisma) return;
  const orders = (await prisma.order.findMany({ where: { phone: orderPhone }, select: { id: true } })).map((o) => o.id);
  const sold = await prisma.stockMovement.findMany({ where: { orderId: { in: orders } }, select: { variantId: true, delta: true } });
  for (const m of sold) await prisma.stockVariant.update({ where: { id: m.variantId }, data: { stockQuantity: { decrement: m.delta } } });
  await prisma.stockMovement.deleteMany({ where: { orderId: { in: orders } } });
  await prisma.order.deleteMany({ where: { id: { in: orders } } });
  if (itemId) await prisma.stockItem.deleteMany({ where: { id: itemId } });
  if (categoryId) await prisma.stockCategory.deleteMany({ where: { id: categoryId, items: { none: {} } } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

const step = (page: Page) => page.locator('[data-constructor-steps] [aria-current="step"]');
const next = (page: Page) => page.locator("[data-constructor-next]");
const nameField = (page: Page) => page.locator("[data-studio-slot-text]").first();

/** Home → «Термос» → «Только имя» with a name. */
async function personalise(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Термос" }).tap();
  await page.locator('[data-studio-template="band-name"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await nameField(page).fill(name);
}

async function toOrder(page: Page, pieces = 1) {
  await page.locator("[data-studio-personalise-continue]").tap();
  await page.getByLabel("Количество", { exact: true }).fill(String(pieces));
  await page.locator("[data-studio-approve]").check();
  await page.locator("[data-studio-add]").tap();
  await expect(page.locator("#thermos-phone")).toBeVisible({ timeout: 30_000 });
}

/** Where the dark letters are on the white strip: centre, px from its left and top edge; and the strip on the page. */
function letters(page: Page) {
  return page.evaluate(() => {
    const layers = [...document.querySelectorAll<HTMLCanvasElement>("[data-studio-canvas] canvas")];
    const box = (c: HTMLCanvasElement, hit: (r: number, g: number, b: number, a: number) => boolean) => {
      const k: number = c.width / c.getBoundingClientRect().width;
      const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
      for (let y = 0; y < c.height; y++)
        for (let x = 0; x < c.width; x++) {
          const i: number = (y * c.width + x) * 4;
          if (!hit(d[i]!, d[i + 1]!, d[i + 2]!, d[i + 3]!)) continue;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      return { x: x0 / k, y: y0 / k, w: (x1 - x0) / k, h: (y1 - y0) / k };
    };
    const at = layers[0]!.getBoundingClientRect();
    const strip = box(layers[0]!, (r, g, b, a) => a > 250 && r > 250 && g > 250 && b > 250);
    const text = box(layers[1]!, (r, g, b, a) => a > 200 && r < 60 && g < 70 && b < 100);
    return { x: text.x + text.w / 2 - strip.x, y: text.y + text.h / 2 - strip.y, stripW: strip.w, pageX: at.x + text.x + text.w / 2, pageY: at.y + text.y + text.h / 2 };
  });
}

/** One finger, one movement (touch events: the same in Chromium and WebKit). */
async function swipe(page: Page, from: [number, number], to: [number, number]) {
  await page.evaluate(
    async ([a, b]) => {
      const el = document.elementFromPoint(a[0], a[1])!;
      const fire = (type: string, x: number, y: number) => {
        const t = { identifier: 1, target: el, clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y };
        const e = new Event(type, { bubbles: true, cancelable: true });
        const on = type === "touchend" ? [] : [t];
        el.dispatchEvent(Object.assign(e, { touches: on, targetTouches: on, changedTouches: [t] }));
      };
      const steps = 12;
      fire("touchstart", a[0], a[1]);
      for (let i = 1; i <= steps; i++) {
        await new Promise((r) => setTimeout(r, 16));
        fire("touchmove", a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps);
      }
      fire("touchend", b[0], b[1]);
    },
    [from, to] as const,
  );
}

test("an element not yet selected follows the finger in one movement", async ({ page }) => {
  await personalise(page, "Ana");
  await page.locator("[data-studio-personalise-edit]").tap();
  await expect(page.locator("[data-studio-canvas] canvas").first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await letters(page)).stripW, { timeout: 15_000 }).toBeGreaterThan(200);
  // The whole top bar fits, also with the long «Продолжить» on a small phone (it was cut on iPhone).
  for (const width of [320, 375, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const right = await page.locator("[data-studio-root] header").evaluate((h) => Math.max(...[...h.querySelectorAll("button, a")].map((e) => e.getBoundingClientRect().right)));
    expect(right).toBeLessThanOrEqual(width);
  }
  await expect.poll(async () => (await letters(page)).stripW, { timeout: 15_000 }).toBeGreaterThan(200);
  // The design opens with nothing selected: no toolbar under the canvas yet.
  await expect(page.locator("[data-studio-root] [role=toolbar]")).toHaveCount(0);
  const before = await letters(page);
  await swipe(page, [before.pageX, before.pageY], [before.pageX + 40, before.pageY + 2]);
  await expect(page.locator("[data-studio-root] [role=toolbar]")).toBeVisible();
  await expect.poll(async () => Math.round((await letters(page)).x - before.x)).toBeGreaterThan(30);
  const after = await letters(page);
  expect(after.x - before.x).toBeLessThan(50);
  expect(Math.abs(after.y - before.y)).toBeLessThan(8);
});

test("the browser's «back» goes step by step and keeps the design; a sent order leaves nothing behind", async ({ page }) => {
  test.setTimeout(90_000);
  const posts: string[] = [];
  page.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/orders") && posts.push(r.url()));
  await personalise(page, "Ana");
  await toOrder(page, 3);
  await expect(step(page)).toHaveText("Заказ");
  await expect(page.getByTestId("walkin-total")).toHaveText(/660/);
  await page.locator("#thermos-phone").fill(orderPhone);

  await page.goBack();
  await expect(page.locator("[data-studio-approve]")).toBeVisible();
  // The design may change from here: forward does not bring the old picture back.
  await page.goForward();
  await expect(page.locator("[data-studio-approve]")).toBeVisible();
  await expect(page.locator("#thermos-phone")).toBeHidden();
  await page.goBack();
  await expect(nameField(page)).toHaveValue("Ana");
  await page.goBack();
  await expect(step(page)).toHaveText("Дизайн");
  await expect(page.locator('[data-studio-template="band-name"]')).toHaveAttribute("aria-pressed", "true");
  // The same template again: the design as it was.
  await next(page).tap();
  await expect(nameField(page)).toHaveValue("Ana");
  // The page's step follows the Studio's, and its history entry with it.
  await expect(step(page)).toHaveText("Оформление");
  await page.goBack();
  await expect(step(page)).toHaveText("Дизайн");
  await page.goBack();
  await expect(page.getByTestId("upload-step1-next")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");

  await personalise(page, "Ion");
  await toOrder(page, 2);
  await page.locator("#thermos-phone").fill(orderPhone);
  // The phone and the pieces are there after another look at the design.
  await page.locator("[data-constructor-back]").tap();
  await expect(page.getByLabel("Количество", { exact: true })).toHaveValue("2");
  // The picture did not change: the tick is still there and the button works at the first tap. The print file is made
  // again, which takes a computer without a graphics card (CI) longer than the usual five seconds.
  await expect(page.locator("[data-studio-approve]")).toBeChecked();
  await page.locator("[data-studio-add]").tap();
  await expect(page.locator("#thermos-phone")).toHaveValue(orderPhone, { timeout: 30_000 });
  expect(await page.evaluate(() => JSON.stringify({ ...window.history.state, url: location.href }))).not.toMatch(/Ion|6\d{7}/);
  await page.getByTestId("upload-gdpr-checkbox").check();
  await page.getByRole("button", { name: "Отправить заказ" }).tap();
  await expect(page.locator('a[href^="/track/"]').first()).toBeVisible({ timeout: 30_000 });
  await page.goForward().catch(() => null);
  await expect(page.locator('a[href^="/track/"]').first()).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("upload-step1-next")).toBeVisible();
  await page.goForward();
  await expect(page.locator("[data-studio-start-name]")).toHaveValue("");
  expect(posts).toHaveLength(1);
});

test("an abandoned page warns and starts over; «Продолжить» keeps it", async ({ page }) => {
  await page.clock.install();
  await personalise(page, "Ana");
  await page.clock.runFor(60_000);
  const warning = page.getByTestId("idle-warning");
  await expect(warning).toBeHidden();
  await page.clock.runFor(4 * 60_000);
  await expect(warning).toBeVisible();
  await warning.getByRole("button", { name: "Продолжить" }).tap();
  await expect(warning).toBeHidden();
  await expect(nameField(page)).toHaveValue("Ana");
  // Away for six minutes (the photo gallery, a messenger) with the timers running: nothing is cleared, the warning waits.
  const setHidden = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await setHidden(true);
  await page.clock.runFor(6 * 60_000);
  await expect(warning).toBeHidden();
  await expect(nameField(page)).toHaveValue("Ana");
  await setHidden(false);
  await expect(warning).toBeVisible();
  await warning.getByRole("button", { name: "Продолжить" }).tap();
  await expect(nameField(page)).toHaveValue("Ana");
  await page.clock.runFor(5 * 60_000 + 2000);
  await expect(warning).toBeHidden();
  await expect(step(page)).toHaveText("Дизайн");
  await expect(page.locator("[data-studio-start-name]")).toHaveValue("");
  await page.goBack();
  await expect(page.getByTestId("upload-step1-next")).toBeVisible();
});

test("without WebGL the product is shown as a picture, with a line saying so", async ({ page }) => {
  await page.addInitScript(() => {
    const own = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return /webgl/.test(kind) ? null : (own as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof own;
  });
  await personalise(page, "Ana");
  await page.locator("[data-studio-personalise-continue]").tap();
  const view = page.locator("[data-studio-verify-3d]");
  await expect(view.locator("[data-studio-live-picture]")).toBeVisible({ timeout: 30_000 });
  await expect(view).toContainText("не может показать 3D");
  // Nothing to turn: no view buttons.
  await expect(page.locator('[data-studio-view="lying"]')).toHaveCount(0);
});
