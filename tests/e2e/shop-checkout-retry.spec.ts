/**
 * E2E: the answer to the storefront's checkout is cut after the server placed
 * the order; the buyer taps again (also after a reload, or in another tab) →
 * that very order, and an empty cart. Whatever he changed is an order of its own.
 */
import { createHmac, randomUUID } from "node:crypto";
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const LOST = "Заказ, возможно, уже оформлен";
const CART = "anvi_shop_cart_v1";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

type Placed = { number: number; token: string };

/** Cuts the first `cuts` answers once the server has given them; what it placed. */
async function cutAnswers(page: Page, cuts: number): Promise<Placed[]> {
  const placed: Placed[] = [];
  await page.route("**/api/shop/checkout", async (route) => {
    const res = await route.fetch();
    const j = (await res.json()) as { orderNumber: number; publicToken: string };
    placed.push({ number: j.orderNumber, token: j.publicToken });
    if (placed.length <= cuts) await route.abort("connectionreset");
    else await route.fulfill({ response: res });
  });
  return placed;
}

/** A cart with one photo-print line, as the product page leaves it. */
async function fillCart(page: Page, lineId = "e2e-1") {
  await page.goto("/shop?lang=ru");
  const up = await page.request.post("/api/upload-url", { data: { fileName: "foto.png", contentType: "image/png", fileSize: PNG.length, scope: "order" } });
  expect(up.ok(), await up.text()).toBe(true);
  const { uploadUrl, fileKey, contentType } = (await up.json()) as { uploadUrl: string; fileKey: string; contentType?: string };
  expect((await page.request.put(uploadUrl, { data: PNG, headers: { "Content-Type": contentType ?? "image/png" } })).ok()).toBe(true);
  const line = {
    id: lineId,
    slug: "foto",
    title: "Фото 10×15",
    optionsText: "",
    image: null,
    quote: { kind: "print", mode: "photo", items: [{ size: "10x15", finish: "glossy", copies: 10 }] },
    files: [{ fileKey, fileName: "foto.png" }],
    lastTotal: null,
    addedAt: 1,
  };
  await page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [CART, JSON.stringify({ v: 1, lines: [line] })]);
}

async function toCheckout(page: Page, fill = true) {
  await page.goto("/shop/checkout");
  await expect(page.locator("#co-name")).toBeVisible();
  if (fill) {
    await page.locator("#co-name").fill("E2E Покупатель");
    await page.locator("#co-phone").fill(`+3736${Date.now().toString().slice(-7)}`);
  }
  await page.locator("#co-terms").check();
}

const submit = (page: Page) => page.locator('form button[type="submit"]');
const tap = async (page: Page, placed: Placed[]) => {
  const n: number = placed.length + 1;
  await submit(page).click();
  await expect.poll(() => placed.length, { timeout: 30_000 }).toBe(n);
};
const cartLines = (page: Page) => page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '{"lines":[]}') as { lines: unknown[] }).lines.length, CART);
const onOrderPage = async (page: Page, o: Placed) => {
  await expect(page).toHaveURL(new RegExp(`/comanda/${o.token}`), { timeout: 30_000 });
  await expect(page.locator("body")).toContainText(String(o.number));
  expect(await cartLines(page)).toBe(0);
};

test("lost twice, then the first order; the same again afterwards is a new one", async ({ page }) => {
  const placed = await cutAnswers(page, 2);
  await fillCart(page);
  await toCheckout(page);
  for (let i = 0; i < 2; i++) {
    await tap(page, placed);
    await expect(page.getByRole("alert").filter({ hasText: LOST })).toBeVisible();
    await expect(submit(page)).toBeEnabled();
  }
  expect(await cartLines(page)).toBe(1);
  await tap(page, placed);
  await onOrderPage(page, placed[0]!);
  expect(new Set(placed.map((p) => p.token)).size).toBe(1);

  await fillCart(page, "e2e-2");
  await toCheckout(page, false);
  await tap(page, placed);
  await onOrderPage(page, placed[3]!);
  expect(placed[3]!.token).not.toBe(placed[0]!.token);
});

test("after a reload, and in another tab, it is still the same order", async ({ page, context }: { page: Page; context: BrowserContext }) => {
  const placed = await cutAnswers(page, 2);
  await fillCart(page);
  await toCheckout(page);
  await tap(page, placed);
  await expect(page.getByRole("alert").filter({ hasText: LOST })).toBeVisible();
  await toCheckout(page, false);
  // Opened again, the page says so, for exactly this order.
  const unplaced = page.getByTestId("checkout-unplaced");
  await expect(unplaced).toBeVisible();
  const name: string = await page.locator("#co-name").inputValue();
  await page.locator("#co-name").fill("Другой");
  await expect(unplaced).toHaveCount(0);
  await page.locator("#co-name").fill(name);
  await expect(unplaced).toBeVisible();
  await tap(page, placed);
  const other = await context.newPage();
  const there = await cutAnswers(other, 0);
  await toCheckout(other, false);
  await tap(other, there);
  await onOrderPage(other, there[0]!);
  expect(new Set([...placed, ...there].map((p) => p.token)).size).toBe(1);
  // The first tab sees the cart emptied.
  await expect(page.locator("#co-name")).toHaveCount(0);
});

test("changed after a lost answer: another order; a refusal is not called lost", async ({ page }) => {
  const placed = await cutAnswers(page, 1);
  await fillCart(page);
  await toCheckout(page);
  await tap(page, placed);
  await expect(submit(page)).toBeEnabled();
  await page.locator("#co-method-courier_chisinau").check();
  await page.locator("#co-address").fill("Mare 1");
  await page.unroute("**/api/shop/checkout");
  for (const [status, error, text] of [[409, "submit_conflict", "войдите снова"], [500, "checkout_failed", "Заказ не отправился"], [429, "rate", null]] as const) {
    await page.route("**/api/shop/checkout", (r) => r.fulfill({ status, json: { error } }), { times: 1 });
    await submit(page).click();
    const alert = page.locator("form").getByRole("alert");
    await expect(alert).toBeVisible();
    if (text) await expect(alert).toContainText(text);
    await expect(alert).not.toContainText(LOST);
    await expect(submit(page)).toBeEnabled();
  }
  const then = await cutAnswers(page, 0);
  await tap(page, then);
  await onOrderPage(page, then[0]!);
  expect(then[0]!.token).not.toBe(placed[0]!.token);
});

test("an HTML error page is a lost answer too; a version sent before is found again", async ({ page }) => {
  const placed: Placed[] = [];
  await page.route("**/api/shop/checkout", async (route) => {
    const j = (await (await route.fetch()).json()) as { orderNumber: number; publicToken: string };
    placed.push({ number: j.orderNumber, token: j.publicToken });
    if (placed.length <= 2) await route.fulfill({ status: 500, contentType: "text/html", body: "<h1>Error</h1>" });
    else await route.fulfill({ status: 201, json: j.publicToken ? { ...j, payment: { provider: "on_delivery", redirectUrl: `/shop/comanda/${j.publicToken}` } } : j });
  });
  await fillCart(page);
  await toCheckout(page);
  const name = page.locator("#co-name");
  await tap(page, placed);
  await expect(page.getByRole("alert").filter({ hasText: LOST })).toBeVisible();
  await name.fill("Другое имя");
  await tap(page, placed);
  await expect(page.getByRole("alert").filter({ hasText: LOST })).toBeVisible();
  await name.fill("E2E Покупатель");
  await tap(page, placed);
  await onOrderPage(page, placed[0]!);
  expect(placed.map((p) => p.token)).toEqual([placed[0]!.token, expect.not.stringMatching(placed[0]!.token), placed[0]!.token]);
});

test.describe("signed-in buyer", () => {
  const secret: string = process.env.SHOP_SESSION_SECRET ?? "";
  const local: boolean = /@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "");
  test.skip(!secret || !local, "needs SHOP_SESSION_SECRET of the server and its local DATABASE_URL");
  let prisma: PrismaClient;
  const made: string[] = [];
  test.beforeAll(() => {
    prisma = new PrismaClient();
  });
  test.afterAll(async () => {
    await prisma?.shopCustomer.deleteMany({ where: { id: { in: made } } });
    await prisma?.$disconnect();
  });

  async function signIn(context: BrowserContext, baseURL: string, details: { name?: string; phone?: string; delivery?: object }) {
    const id: string = randomUUID();
    made.push(id);
    await prisma.shopCustomer.create({ data: { id, email: `e2e-${id}@example.test`, ...details } });
    const exp: number = Date.now() + 3_600_000;
    const mac: string = createHmac("sha256", secret).update(`shop-session:v1:${id}:${exp}`).digest("base64url");
    await context.addCookies([{ name: "shop_session", value: `v1.${id}.${exp}.${mac}`, url: baseURL }]);
    return id;
  }
  const ana = { name: "Ана", phone: "+37369000333", delivery: { method: "courier_chisinau", address: "Своя 1" } };
  const open = async (page: Page) => {
    await page.goto("/shop/checkout");
    await expect(page.locator("#co-name")).toBeVisible();
  };
  const address = (page: Page) => page.locator("#co-address");
  const fromAccount = (page: Page) => page.getByText("Данные заполнены из вашего аккаунта.");

  test("a gift address typed once stays with its cart; another cart, or the buyer, gets the account back", async ({ page, context, baseURL }) => {
    await signIn(context, baseURL!, ana);
    await fillCart(page, "gift-1");
    await open(page);
    await expect(fromAccount(page)).toBeVisible();
    await address(page).fill("Подарок 7");
    await expect(fromAccount(page)).toHaveCount(0);
    await open(page);
    await expect(address(page)).toHaveValue("Подарок 7");
    await expect(page.getByText("Показаны введённые вами данные.")).toBeVisible();
    await fillCart(page, "other-cart");
    await open(page);
    await expect(address(page)).toHaveValue("Своя 1");
    await expect(fromAccount(page)).toBeVisible();

    await address(page).fill("Подарок 8");
    await page.getByRole("button", { name: "Взять данные из аккаунта" }).click();
    await expect(address(page)).toHaveValue("Своя 1");
    await open(page);
    await expect(address(page)).toHaveValue("Своя 1");
  });

  test("refused, then the address is corrected in the account: that one is used, also with «back»", async ({ page, context, baseURL }) => {
    await signIn(context, baseURL!, ana);
    await fillCart(page, "refused-1");
    await open(page);
    await address(page).fill("Ошибка 5");
    await page.locator("#co-terms").check();
    await page.route("**/api/shop/checkout", (r) => r.fulfill({ status: 422, json: { error: "line_unavailable", index: 0, reason: "invalid" } }));
    await submit(page).click();
    await expect(page.locator("form").getByRole("alert")).toBeVisible();
    await expect(submit(page)).toBeEnabled();

    // Within the shop: the account, its details, saved, and «back» twice.
    await page.locator('header a[href$="/cont"]').first().click();
    await page.locator('a[href$="/cont/date"]').click();
    await page.locator("#acc-address").fill("Исправлено 6");
    const saved = page.waitForResponse((r) => r.url().endsWith("/api/shop/account/profile"));
    await page.getByRole("button", { name: "Сохранить" }).click();
    expect((await saved).ok()).toBe(true);
    await page.goBack();
    await expect(page.locator('a[href$="/cont/date"]')).toBeVisible();
    await page.goBack();
    await expect(address(page)).toHaveValue("Исправлено 6");
    await expect(page.getByTestId("checkout-unplaced")).toHaveCount(0);
    await expect(fromAccount(page)).toBeVisible();
  });

  test("a page the browser brings back from memory takes the account of now", async ({ page, context, baseURL }) => {
    await signIn(context, baseURL!, ana);
    await fillCart(page, "memory-1");
    await open(page);
    await expect(address(page)).toHaveValue("Своя 1");
    // Meanwhile, on another page: another buyer. Safari then shows this very page again.
    await signIn(context, baseURL!, { ...ana, name: "Вера", delivery: { method: "courier_chisinau", address: "Другая 2" } });
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(address(page)).toHaveValue("Другая 2");
    await expect(page.locator("#co-name")).toHaveValue("Вера");
  });

  test("another account on this computer sees nothing of the first; signing out leaves nothing", async ({ page, context, baseURL }) => {
    await signIn(context, baseURL!, ana);
    await fillCart(page, "shared-1");
    await open(page);
    await page.locator("#co-name").fill("Чужое Имя");
    await address(page).fill("Чужая 9");
    await page.locator("#co-note").fill("домофон 5");
    await signIn(context, baseURL!, {});
    await open(page);
    await expect(page.locator("#co-name")).toHaveValue("");
    await expect(page.locator("#co-method-pickup")).toBeChecked();
    await page.locator("#co-method-courier_chisinau").check();
    await expect(address(page)).toHaveValue("");
    await expect(page.locator("#co-note")).toHaveValue("");
    await expect(page.locator("#co-phone")).not.toHaveValue(/333/);

    await page.locator("#co-name").fill("Второй");
    await page.goto("/shop/cont");
    await page.getByRole("button", { name: "Выйти" }).click();
    // Signing out loads the page anew: a read in that very moment is simply tried again.
    await expect.poll(() => page.evaluate(() => localStorage.getItem("anvi_shop_checkout_draft_v1")).catch(() => "loading")).toBeNull();
    await open(page);
    await expect(page.locator("#co-name")).toHaveValue("");
  });
});
