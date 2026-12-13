/**
 * E2E: the answer to «Отправить заказ» is cut after the server made the order;
 * the customer taps again → the success screen with that very order.
 */
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

const fixturePng = path.join(process.cwd(), "tests/fixtures/test.png");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

/** Cuts the first `cuts` answers once the server has given them; the order numbers it made. */
async function cutAnswers(page: Page, cuts: number): Promise<number[]> {
  const numbers: number[] = [];
  await page.route("**/api/orders", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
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

test("pen: the layout is exported and uploaded again, the order is the first one", async ({ page }) => {
  const numbers = await cutAnswers(page, 1);
  const keys = new Set<string>();
  page.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/orders") && keys.add((r.postDataJSON() as { files: { fileUrl: string }[] }).files[0]!.fileUrl));
  await page.goto("/pen");
  const next = page.getByRole("button", { name: "Далее" }).last();
  await page.locator("button:has(canvas)").first().click();
  await next.click();
  await next.click();
  await page.getByPlaceholder("Введите текст здесь").fill("ANVI");
  await next.click();
  await page.getByRole("button", { name: "Подтвердить дизайн" }).click();
  await page.locator("input[type=tel]").fill(`+3736${Date.now().toString().slice(-7)}`);
  await next.click();
  await page.getByTestId("upload-gdpr-checkbox").check();
  const submit = page.getByRole("button", { name: "Отправить заказ" });
  await submit.click();
  await expect.poll(() => numbers.length, { timeout: 30_000 }).toBe(1);
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.locator('a[href^="/track/"]').first()).toBeVisible({ timeout: 30_000 });
  expect(keys.size).toBe(2);
  expect(numbers).toEqual([numbers[0], numbers[0]]);
  expect(await shown(page)).toBe(numbers[0]);
});
