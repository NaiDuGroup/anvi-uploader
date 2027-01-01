/**
 * E2E: the price in the upload form of print.anvi.md is the one the order is
 * saved with, or both have none.
 */
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { tiff } from "../../src/lib/photoCrop/tiffTestKit";
import { normalizedPhoneForDb } from "../../src/lib/studioClient";

const prisma = new PrismaClient();
const STAMP = Date.now().toString().slice(-7);
const PHONE = `+3736${STAMP}`;
const DEALER_PHONE = `+3737${STAMP}`;
const STUDIO = "Цену подтвердит студия";
let dealerId = "";

const jpeg = async (name: string, width = 1800, height = 1200) => ({
  name,
  mimeType: "image/jpeg",
  buffer: await sharp({ create: { width, height, channels: 3, background: "#3a7" } }).jpeg().toBuffer(),
});
const tif = (pages: number) => ({ name: "scan.tif", mimeType: "image/tiff", buffer: Buffer.from(tiff(Array<number>(pages).fill(0))) });
type Picked = Awaited<ReturnType<typeof jpeg>>;

async function pick(page: Page, files: Picked[]) {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  await page.goto("/");
  await expect(page.getByTestId("upload-step1-next")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("upload-file-input-mobile").setInputFiles(files);
  await expect(page.getByTestId("upload-total")).toBeVisible();
}

/** Sends what is in the form; the stored order and the price on the last screen. */
async function send(page: Page, phone = PHONE) {
  await page.getByTestId("upload-step1-next").click();
  const crop = page.getByTestId("upload-crop-confirm");
  await expect(crop.or(page.getByTestId("upload-phone"))).toBeVisible();
  if (await crop.isVisible()) await crop.click();
  await page.getByTestId("upload-phone").fill(phone);
  await page.getByTestId("upload-step2-next").click();
  await page.getByTestId("upload-gdpr-checkbox").check();
  await page.getByTestId("upload-submit").click();
  await expect(page.getByTestId("upload-success")).toBeVisible({ timeout: 60_000 });
  const token = (await page.getByTestId("upload-track-link").getAttribute("href"))!.split("/").pop()!;
  const order = await prisma.order.findFirstOrThrow({ where: { publicToken: token }, include: { orderLines: { include: { files: true } } } });
  return { order, price: order.price === null ? null : Number(order.price), shown: page.getByTestId("upload-success-price") };
}

test.use({ viewport: { width: 375, height: 812 } });
test.beforeAll(async () => {
  dealerId = (await prisma.studioCustomer.create({ data: { kind: "INDIVIDUAL", phone: DEALER_PHONE, phoneNormalized: normalizedPhoneForDb(DEALER_PHONE), personName: `e2e dealer ${STAMP}`, isDealer: true } })).id;
});
test.afterAll(async () => {
  await prisma.order.deleteMany({ where: { phone: { in: [PHONE, DEALER_PHONE] } } });
  await prisma.studioCustomer.deleteMany({ where: { id: dealerId } });
  await prisma.$disconnect();
});

test("a TIFF of three pages: its pages as a document, no price as a photo", async ({ page }) => {
  await pick(page, [tif(3)]);
  await expect(page.getByTestId("upload-total")).toContainText(STUDIO);
  await page.getByTestId("upload-kind-doc").click();
  await expect(page.getByTestId("upload-total")).toContainText("15 лей");
  const { price, order, shown } = await send(page);
  expect([price, order.orderLines[0]!.files[0]!.pageCount]).toEqual([15, 3]);
  await expect(shown).toContainText("15 лей");
});

test("a TIFF of three pages sent as a photo has no price anywhere", async ({ page }) => {
  await pick(page, [tif(3)]);
  const { price, shown } = await send(page);
  expect(price).toBeNull();
  await expect(shown).toContainText(STUDIO);
});

for (const name of ["foto.jfif", "1000012345"]) {
  test(`${name}: a photo with its price in the form and in the order`, async ({ page }) => {
    await pick(page, [await jpeg(name)]);
    await expect(page.getByTestId("upload-total")).toContainText("6 лей");
    const { price, order } = await send(page);
    expect([price, order.orderLines[0]!.workPlace]).toEqual([6, "lab"]);
    expect(order.orderLines[0]!.files[0]!.fileName).toMatch(/\.jpg$/);
  });
}

test("the phone of a dealer: the order has no price and the last screen names none, nor the reason", async ({ page }) => {
  await pick(page, [await jpeg("a.jpg")]);
  const { price, order, shown } = await send(page, DEALER_PHONE);
  expect([price, order.clientId, order.orderLines[0]!.workPlace]).toEqual([null, dealerId, "lab"]);
  await expect(shown).toHaveText(STUDIO);
  await expect(page.getByTestId("upload-success")).not.toContainText(/дилер/i);
});

test("photo or document for all files: the copies stay as chosen", async ({ page }) => {
  await pick(page, [await jpeg("a.jpg")]);
  await page.getByRole("button", { name: "10", exact: true }).click();
  await page.getByTestId("upload-kind-doc").click();
  await expect(page.getByTestId("upload-total")).toContainText("50 лей");
  await page.getByRole("button", { name: "−1" }).click();
  await page.getByTestId("upload-kind-photo").click();
  await expect(page.getByTestId("upload-total")).toContainText("54 лея");
});

test("the title is whole next to the language button", async ({ page }) => {
  await pick(page, [await jpeg("a.jpg")]);
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Загрузка на печать");
  expect(await title.evaluate((e) => e.scrollWidth <= e.clientWidth && getComputedStyle(e).textOverflow !== "ellipsis")).toBe(true);
});
