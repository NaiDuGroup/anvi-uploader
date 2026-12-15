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

/** Picks a picture of another shape on the product page and takes it to the Studio with «Ajustează în editor». */
async function toStudioWith(page: Page, slug: string, width: number, height: number): Promise<boolean> {
  const res = await page.goto(`/shop/p/${slug}?lang=ro`);
  if (!res?.ok() || (await page.locator('a[href*="/studio/"]').count()) === 0) return false;
  await page.evaluate((k) => localStorage.removeItem(k), CART);
  const pic = await picture(width, height, "own.jpg");
  await page.locator('#shop-artwork input[type="file"]').first().setInputFiles(pic);
  const fit = page.locator("[data-artwork-fit]");
  // Refused (the way to fit it shows) or taken as it is (its name with a tick).
  const taken = page.locator("#shop-artwork").getByText("✓ own.jpg");
  await expect(fit.or(taken).first()).toBeVisible({ timeout: 60_000 });
  if (await fit.isVisible()) {
    await fit.click();
    await page.waitForURL(/\/studio\//, { timeout: 60_000 });
    return true;
  }
  // The page takes this file as it is (no exact size there): the Studio's own «Încarcă fișierul tău».
  await page.goto((await page.locator('a[href*="/studio/"]').first().getAttribute("href"))!);
  await page.locator("[data-studio-start-photo]").setInputFiles(pic);
  return true;
}

async function approveAndAdd(page: Page): Promise<StoredLine> {
  const next = page.locator("[data-studio-personalise-continue], [data-studio-pen-continue]").last();
  await expect(next).toBeVisible({ timeout: 60_000 });
  await next.click();
  const anyway = page.getByRole("button", { name: /continuă oricum/i });
  if (await anyway.isVisible({ timeout: 3_000 }).catch(() => false)) await anyway.click();
  await expect(page.locator("[data-studio-approve]")).toBeVisible({ timeout: 30_000 });
  await page.locator("[data-studio-approve]").check();
  await page.locator("[data-studio-add]").last().click();
  await expect.poll(async () => (await cartLines(page)).length, { timeout: 60_000 }).toBe(1);
  return (await cartLines(page))[0]!;
}

/** A test IP of its own per checkout: the anonymous checkout is limited per address (20 / 10 min). */
const ownIp = () => ({ "x-forwarded-for": `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` });
const checkoutOf = (lines: unknown[]) => ({ locale: "ro", customer: { name: "E2E exact size", phone: "069000111" }, delivery: { method: "pickup" }, acceptTerms: true, lines });
const asCheckoutLine = (l: StoredLine & { title?: string; design?: { layout?: unknown; studio?: unknown } }) => ({
  quote: l.quote,
  files: l.files.map((f) => ({ fileKey: f.fileKey, fileName: f.fileName })),
  title: l.title ?? "E2E",
  ...(l.design ? { design: { editor: l.design.editor, layout: l.design.layout, ...(l.design.studio ? { studio: l.design.studio } : {}) } } : {}),
});

// Every Studio print file is measured at checkout too (no bypass by a design): none of them may be refused.
for (const c of [
  { slug: "cana-alba", w: 4000, h: 1453, what: "mug" },
  { slug: "cana-radek", w: 3000, h: 3000, what: "UV mug" },
  { slug: "carnet-a5", w: 4000, h: 2500, what: "notebook" },
  { slug: "pix-ardenes", w: 1000, h: 1000, what: "pen (logo in the form)" },
  { slug: "pix-lois", w: 1000, h: 1000, what: "UV pen whose card is 4 × 1.5 (Studio barrel 4 × 0.6)" },
  { slug: "creion-partas", w: 1000, h: 1000, what: "UV pencil whose card is 4 × 1.5" },
  { slug: "termos-afisaj-temperatura", w: 6000, h: 1500, what: "thermos, lying" },
  { slug: "termos-afisaj-temperatura", w: 1500, h: 7500, what: "thermos, standing" },
]) {
  test(`exact size: a Studio file of ${c.what} (${c.slug}) is ordered`, async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    test.skip(!(await toStudioWith(page, c.slug, c.w, c.h)), `no ${c.slug} with the Studio here`);
    const line = await approveAndAdd(page);
    const res = await page.request.post(`${baseURL ?? ""}/api/shop/checkout`, { data: checkoutOf([asCheckoutLine(line)]), headers: ownIp() });
    expect(res.status(), await res.text()).toBe(201);
  });
}

test("exact size: a raw 1600 × 581 file with a made-up old-editor design is refused", async ({ page, baseURL }) => {
  const res = await page.goto("/shop/p/cana-alba?lang=ro");
  test.skip(!res?.ok(), "no cana-alba here");
  const pic = await picture(1600, 581, "Marius.jpg");
  const up = await page.request.post("/api/upload-url", { data: { fileName: pic.name, contentType: pic.mimeType, fileSize: pic.buffer.length, scope: "order" } });
  expect(up.ok(), await up.text()).toBe(true);
  const { uploadUrl, fileKey, contentType } = (await up.json()) as { uploadUrl: string; fileKey: string; contentType?: string };
  expect((await page.request.put(uploadUrl, { data: pic.buffer, headers: { "Content-Type": contentType ?? pic.mimeType } })).ok()).toBe(true);
  const variant = await page.evaluate(() => new URL((document.querySelector('a[href*="/studio/mug"]') as HTMLAnchorElement).href).searchParams.get("variant"));
  const layout = { templateId: "photo-text", text: "", fontFamily: "Roboto", textColor: "#000000", backgroundColor: "#ffffff", photoUrls: [], photoSettings: [] };
  const out = await page.request.post(`${baseURL ?? ""}/api/shop/checkout`, {
    headers: ownIp(),
    data: checkoutOf([{ quote: { kind: "mug", productId: variant, quantity: 1 }, files: [{ fileKey, fileName: pic.name }], title: "Cană", design: { editor: "mug", layout } }]),
  });
  expect(out.status()).toBe(422);
  expect(await out.json()).toMatchObject({ error: "line_unavailable", index: 0, code: "artwork_size" });
});

test("a file handed to the Studio that is not there (reload, too late) or cannot be opened: said, with the way to upload it", async ({ page }) => {
  test.setTimeout(120_000);
  const res = await page.goto("/shop/p/cana-alba?lang=ro");
  test.skip(!res?.ok() || (await page.locator('a[href*="/studio/mug"]').count()) === 0, "no mug Studio here");
  const studio = (await page.locator('a[href*="/studio/mug"]').first().getAttribute("href"))!;
  await page.goto(`${studio}&new=1&own=1`);
  await expect(page.getByText("nu a ajuns în editor")).toBeVisible({ timeout: 60_000 });
  await page.goto(`${studio}&new=1&own=type`);
  await expect(page.getByText("Editorul nu poate deschide fișierul acesta")).toBeVisible({ timeout: 60_000 });
});
