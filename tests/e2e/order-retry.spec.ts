/**
 * E2E: the answer to «Отправить заказ» is cut after the server made the order;
 * the customer taps again → the success screen with that very order.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

/** What every form says then. */
const LOST = "Заказ, возможно, уже создан";

const fixturePng = path.join(process.cwd(), "tests/fixtures/test.png");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

/** Cuts the first `cuts` answers once the server has given them; the order numbers it made. */
async function cutAnswers(page: Page, cuts: number, url = "**/api/orders"): Promise<number[]> {
  const numbers: number[] = [];
  await page.route(url, async (route) => {
    // The dealer wizard's price preview is no order.
    if (route.request().method() !== "POST" || (route.request().postDataJSON() as { dryRun?: boolean }).dryRun) return route.continue();
    const res = await route.fetch();
    numbers.push(((await res.json()) as { orderNumber: number }).orderNumber);
    if (numbers.length <= cuts) await route.abort("connectionreset");
    else await route.fulfill({ response: res });
  });
  return numbers;
}

const shown = async (page: Page): Promise<number> => Number(((await page.locator("body").innerText()).match(/#0*(\d+)/) ?? [])[1]);

async function paperToConfirm(page: Page) {
  await page.goto("/");
  await page.getByTestId("upload-file-input").setInputFiles(fixturePng);
  await page.getByTestId("upload-step1-next").click();
  await page.getByTestId("upload-crop-confirm").click();
  await page.getByTestId("upload-phone").fill(`+3736${Date.now().toString().slice(-7)}`);
  await page.getByTestId("upload-step2-next").click();
  await page.getByTestId("upload-gdpr-checkbox").check();
}

test("paper: two lost answers, then the first order's number", async ({ page }) => {
  const numbers = await cutAnswers(page, 2);
  await paperToConfirm(page);
  const submit = page.getByTestId("upload-submit");
  for (const n of [1, 2]) {
    await submit.click();
    await expect.poll(() => numbers.length, { timeout: 30_000 }).toBe(n);
    await expect(submit).toBeEnabled();
    await expect(page.getByTestId("upload-submit-error")).toContainText(LOST);
  }
  await submit.click();
  await expect(page.getByTestId("upload-success")).toBeVisible({ timeout: 30_000 });
  expect(new Set(numbers).size).toBe(1);
  expect(await shown(page)).toBe(numbers[0]);
});

test("paper: a note added after the lost answer makes another order", async ({ page }) => {
  const numbers = await cutAnswers(page, 1);
  await paperToConfirm(page);
  await page.getByTestId("upload-submit").click();
  await expect.poll(() => numbers.length, { timeout: 30_000 }).toBe(1);
  await expect(page.getByTestId("upload-submit")).toBeEnabled();
  await page.getByRole("button", { name: "Назад" }).last().click();
  await page.locator("textarea").first().fill("двусторонняя");
  await page.getByTestId("upload-step2-next").click();
  await page.getByTestId("upload-submit").click();
  await expect(page.getByTestId("upload-success")).toBeVisible({ timeout: 30_000 });
  expect(numbers).toHaveLength(2);
  expect(numbers[1]).not.toBe(numbers[0]);
});

test("pen: approved again after a lost answer, the print file is a new upload, the order is the first one", async ({ page }) => {
  const numbers = await cutAnswers(page, 1);
  const keys = new Set<string>();
  page.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/orders") && keys.add((r.postDataJSON() as { files: { fileUrl: string }[] }).files[0]!.fileUrl));
  await page.goto("/pen");
  const next = page.locator("[data-constructor-next]");
  // «Другое»: there on an empty stock too.
  await page.locator('[data-walkin-model="other"]').click();
  await next.click();
  await page.locator("[data-studio-pen-line1]").fill("ANVI");
  await next.click();
  await page.locator("[data-studio-approve]").check();
  await next.click();
  await page.locator("#pen-phone").fill(`+3736${Date.now().toString().slice(-7)}`);
  await page.getByTestId("upload-gdpr-checkbox").check();
  const submit = page.getByRole("button", { name: "Отправить заказ" });
  await submit.click();
  await expect.poll(() => numbers.length, { timeout: 30_000 }).toBe(1);
  await expect(submit).toBeEnabled();
  await expect(page.getByTestId("submit-error")).toContainText(LOST);
  await page.locator("[data-constructor-back]").click();
  if (!(await page.locator("[data-studio-approve]").isChecked())) await page.locator("[data-studio-approve]").check();
  await next.click();
  await expect(page.locator("#pen-phone")).toBeVisible({ timeout: 30_000 });
  await submit.click();
  await expect(page.locator('a[href^="/track/"]').first()).toBeVisible({ timeout: 30_000 });
  expect(keys.size).toBe(2);
  expect(numbers).toEqual([numbers[0], numbers[0]]);
  expect(await shown(page)).toBe(numbers[0]);
});

/** Order wizard, first step: a paper and a DTF position. */
async function wizardFiles(page: Page) {
  const png = readFileSync(fixturePng);
  const pick = async (file: string, option: RegExp) => {
    // Dealers choose the type themselves; staff rows start as paper.
    await page.locator("tr").filter({ hasText: file }).first().getByRole("button", { name: /^(Выберите тип|Печать на бумаге)/ }).click();
    await page.getByRole("option", { name: option }).first().click();
  };
  await page.locator("input[type=file]").first().setInputFiles([
    { name: "hirtie.png", mimeType: "image/png", buffer: png },
    { name: "tricou.png", mimeType: "image/png", buffer: png },
  ]);
  await pick("hirtie.png", /^Печать на бумаге/);
  await pick("tricou.png", /^DTF-печать/);
}

test("dealer wizard, paper and DTF: the first order again; a changed note is a new one", async ({ page }) => {
  test.setTimeout(90_000);
  const numbers = await cutAnswers(page, 2, "**/api/cabinet/orders");
  await page.goto("/cabinet/login", { waitUntil: "load" });
  await page.locator("input:visible").first().fill("+37369000102");
  await page.locator("input[type=password]:visible").fill("testpass123");
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(/login/, { timeout: 20_000 });
  await page.goto("/cabinet/orders/new");
  await wizardFiles(page);
  const next = page.getByRole("button", { name: "Далее" });
  const submit = page.getByRole("button", { name: "Создать заказ" });
  await next.click();
  for (const n of [1, 2]) {
    await submit.click();
    await expect.poll(() => numbers.length, { timeout: 30_000 }).toBe(n);
    await expect(submit).toBeEnabled();
    await expect(page.getByText(LOST)).toBeVisible();
  }
  expect(numbers[1]).toBe(numbers[0]);
  await page.getByRole("button", { name: "Назад" }).last().click();
  await page.locator("textarea").first().fill("к субботе");
  await next.click();
  await submit.click();
  await expect(page).toHaveURL(/\/cabinet\/orders\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  expect(numbers).toHaveLength(3);
  expect(numbers[2]).not.toBe(numbers[0]);
});

test("staff wizard: a retry is the same order, the same order placed anew is another one", async ({ page }) => {
  test.setTimeout(90_000);
  const numbers = await cutAnswers(page, 1, "**/api/admin/orders");
  await page.goto("/admin/login", { waitUntil: "load" });
  await page.getByTestId("login-staff-toggle").click();
  await page.getByTestId("admin-login-name").fill("e2e-admin@anvi.test");
  await page.getByTestId("admin-login-password").fill("testpass123");
  await page.getByTestId("admin-login-submit").click();
  await expect(page).not.toHaveURL(/login/, { timeout: 20_000 });
  const phone = `+3736${Date.now().toString().slice(-7)}`;
  const submit = page.getByRole("button", { name: "Создать заказ" });
  const form = async () => {
    await page.goto("/admin/orders/new");
    await wizardFiles(page);
    await page.locator("input[type=tel]").first().fill(phone);
    await page.getByRole("button", { name: "Далее" }).click();
  };
  await form();
  await submit.click();
  await expect.poll(() => numbers.length, { timeout: 30_000 }).toBe(1);
  await expect(submit).toBeEnabled();
  await expect(page.getByText(LOST)).toBeVisible();
  await submit.click();
  await expect(page).not.toHaveURL(/\/orders\/new/, { timeout: 30_000 });
  expect(numbers).toEqual([numbers[0], numbers[0]]);
  await form();
  await submit.click();
  await expect(page).not.toHaveURL(/\/orders\/new/, { timeout: 30_000 });
  expect(numbers).toHaveLength(3);
  expect(numbers[2]).not.toBe(numbers[0]);
});

test("the refused order and the lost connection read differently", async ({ page }) => {
  test.setTimeout(120_000);
  // No connection before the order went out: nothing was created, and it does not say so.
  await page.route("**/api/upload-url", (r) => r.abort("internetdisconnected"));
  let orders = 0;
  page.on("request", (r) => void (r.method() === "POST" && new URL(r.url()).pathname === "/api/orders" && orders++));
  await paperToConfirm(page);
  const submit = page.getByTestId("upload-submit");
  const error = page.getByTestId("upload-submit-error");
  await submit.click();
  const notLoaded = page.getByTestId("upload-not-loaded");
  await expect(notLoaded).toContainText("Проверьте интернет", { timeout: 60_000 });
  await expect(notLoaded).toContainText("test.png");
  await expect(page.locator("body")).not.toContainText(LOST);
  await expect(submit).toBeEnabled();
  expect(orders).toBe(0);
  await page.unroute("**/api/upload-url");
  await page.getByTestId("upload-retry").click();
  await expect(page.getByTestId("upload-all-loaded")).toBeVisible();
  for (const [status, code, text] of [[400, undefined, null], [409, "submit_conflict", "войдите снова и проверьте список заказов"]] as const) {
    await page.route("**/api/orders", (r) => r.fulfill({ status, json: { error: "x", code } }));
    await submit.click();
    if (text) await expect(error).toContainText(text);
    else await expect(error).not.toContainText(/возможно|Нет связи/);
    await expect(submit).toBeEnabled();
    await page.unroute("**/api/orders");
  }
});
