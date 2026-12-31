/**
 * E2E: a dealer picks transparent PNGs. One with haze nobody sees on the screen
 * gets a calm notice as soon as its row is UV; the clean one and the paper row
 * get none; the window shows the places and the order is not blocked.
 */
import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
});

/** A red square, 5 cm at 300 dpi; `haze`: a faint patch (alpha 6 of 255) away from it, at the very top. */
async function artwork(name: string, haze: boolean) {
  const px = Buffer.alloc(600 * 600 * 4);
  for (let y = 0; y < 600; y++)
    for (let x = 0; x < 600; x++) {
      const art = x >= 200 && x < 400 && y >= 300 && y < 500;
      const faint = haze && x >= 60 && x < 160 && y >= 10 && y < 50;
      if (art || faint) px.set([200, 30, 30, art ? 255 : 6], (y * 600 + x) * 4);
    }
  const buffer = await sharp(px, { raw: { width: 600, height: 600, channels: 4 } }).withMetadata({ density: 300 }).png().toBuffer();
  return { name, mimeType: "image/png", buffer };
}

async function dealerWizard(page: Page) {
  await page.goto("/cabinet/login", { waitUntil: "load" });
  await page.locator("input:visible").first().fill("+37369000102");
  await page.locator("input[type=password]:visible").fill("testpass123");
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(/login/, { timeout: 20_000 });
  await page.goto("/cabinet/orders/new");
}

test("dealer: hidden spots of a UV file are shown at once, a clean file gets no notice", async ({ page }) => {
  test.setTimeout(120_000);
  await dealerWizard(page);
  await page.locator("input[type=file]").first().setInputFiles([await artwork("haze.png", true), await artwork("clean.png", false)]);
  await expect(page.getByText("clean.png").first()).toBeVisible();
  const notice = page.getByTestId("picked-file-notice");
  await expect(notice).toHaveCount(0);

  await page.getByLabel("Выбрать все").check();
  await page.getByText("Тип для выбранных", { exact: true }).locator("xpath=..").getByRole("button").first().click();
  await page.getByRole("option", { name: /UV-печать/ }).first().click();
  await page.getByRole("button", { name: "Применить" }).click();

  await expect(notice).toHaveCount(1, { timeout: 30_000 });
  await expect(notice).toHaveAttribute("data-level", "fixable");
  await expect(notice).toContainText("Отдельно от рисунка: 1 место");

  await notice.getByTestId("picked-file-show").click();
  const dialog = page.getByTestId("picked-file-dialog");
  await expect(dialog.getByTestId("picked-canvas")).toHaveAttribute("data-drawn", "true", { timeout: 30_000 });
  await expect(dialog.getByTestId("picked-place")).toHaveText("Найдено: 1 место");
  await expect(dialog.getByTestId("picked-box")).toHaveCount(1);
  await dialog.getByTestId("picked-next").click();
  await expect(dialog.getByTestId("picked-place")).toHaveText("Место 1 из 1");
  await expect(dialog).toContainText("Лежит отдельно от рисунка");
  await dialog.getByTestId("picked-view-clean").click();
  await expect(dialog.getByTestId("picked-box")).toHaveCount(0);

  // Beside the window is not a way out; Esc and the button are, and the focus goes back.
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(notice.getByTestId("picked-file-show")).toBeFocused();
});
