/**
 * E2E: an own mug file of another shape (1600 × 581, as order #11605) is
 * refused on the product page; «Ajustează în editor» opens the Studio with
 * that very file over the whole print area, the buyer frames it, approves it
 * on the 3D step and the cart line is a Studio line: the print PNG at the
 * zone's size (300 dpi) plus its design.
 *
 * Needs the shop catalog of the LOCAL database (`cana-alba`) and ANVI Studio
 * open (`SHOP_STUDIO_EDITOR=1`); skipped otherwise. Phone size (run it with
 * WebKit too).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import sharp from "sharp";

const CART = "anvi_shop_cart_v1";

test.use({ viewport: { width: 375, height: 780 }, hasTouch: true });

async function picture(width: number, height: number, name: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#2a5aa0"/><rect width="100%" height="8%" fill="#ffd000"/><circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) / 3}" fill="#eee"/></svg>`;
  const buffer = await sharp(Buffer.from(svg)).withMetadata({ density: 96 }).jpeg().toBuffer();
  return { name, mimeType: "image/jpeg", buffer };
}

type StoredLine = { id: string; quote: { kind: string }; files: { fileKey: string; fileName: string }[]; design?: { editor: string; studio?: { approvedAt: string } } };
const cartLines = async (page: Page): Promise<StoredLine[]> => page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? "{}") as { lines?: StoredLine[] }).lines ?? [], CART);

test("mug: a file of another shape → «Ajustează în editor» → framed in the Studio → 3D approval → a Studio cart line", async ({ page }) => {
  test.setTimeout(180_000);
  const res = await page.goto("/shop/p/cana-alba?lang=ro");
  test.skip(!res?.ok(), "no cana-alba in this database");
  test.skip((await page.locator('a[href*="/studio/mug"]').count()) === 0, "ANVI Studio is off here");
  await page.evaluate((k) => localStorage.removeItem(k), CART);

  await page.locator('#shop-artwork input[type="file"]').first().setInputFiles(await picture(1600, 581, "Marius.jpg"));
  // Refused before upload, with the way to fit it.
  await expect(page.locator("[data-artwork-exact]")).toBeVisible({ timeout: 30_000 });
  await page.locator("[data-artwork-fit]").click();
  await page.waitForURL(/\/studio\/mug\?/, { timeout: 60_000 });
  // The file fills the area; its other shape is said, «whole» is one tap away.
  await expect(page.locator("[data-studio-slot-photo]")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-studio-offshape="cover"]')).toBeVisible();

  await page.locator("[data-studio-personalise-continue]").last().click();
  // A small photo is a yellow warning: accepted in the dialog.
  const anyway = page.getByRole("button", { name: /continuă oricum/i });
  if (await anyway.isVisible({ timeout: 3_000 }).catch(() => false)) await anyway.click();
  await expect(page.locator("[data-studio-approve]")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-studio-add]").last()).toBeDisabled();
  await page.locator("[data-studio-approve]").check();
  await page.locator("[data-studio-add]").last().click();
  await expect.poll(async () => (await cartLines(page)).length, { timeout: 60_000 }).toBe(1);

  const [line] = await cartLines(page);
  expect(line).toMatchObject({ quote: { kind: "mug" }, design: { editor: "mug", studio: { approvedAt: expect.any(String) } } });
  expect(line!.files).toHaveLength(1);
  // The print file is the zone at 300 dpi (local storage of the dev server, when it is this checkout's).
  const local = path.resolve(__dirname, "../../.local-uploads", line!.files[0]!.fileKey);
  if (existsSync(local)) {
    const meta = await sharp(readFileSync(local)).metadata();
    expect(meta.density).toBe(300);
    expect(Math.abs(meta.width! / meta.height! - 210 / 96)).toBeLessThan(0.01);
  }
});
