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

async function pick(page: Page, files: Picked[], section: "photo" | "doc" = "photo") {
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  await page.goto("/");
  await expect(page.getByTestId("upload-step1-next")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId(`upload-section-${section}`).click();
  await page.getByTestId("upload-file-input-mobile").setInputFiles(files);
  await expect(page.getByTestId("upload-total")).toBeVisible();
}

/** Sends what is in the form; the stored order and the price on the last screen. */
async function send(page: Page, phone = PHONE) {
  await page.getByTestId("upload-step1-next").click();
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
  await pick(page, [tif(3)], "doc");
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

test("photo printing asks for the size, the finish and the copies, and nothing of magnets", async ({ page }) => {
  await pick(page, [await jpeg("a.jpg")]);
  const fields = page.getByTestId("upload-photo-fields");
  await expect(fields.getByRole("combobox")).toHaveCount(1);
  await expect(fields.getByRole("group")).toHaveCount(2);
  await expect(page.locator("body")).not.toContainText(/магнит/i, { useInnerText: true });
  await fields.getByRole("button", { name: "Матовая" }).click();
  await fields.getByRole("button", { name: "10", exact: true }).click();
  await expect(page.getByTestId("upload-total")).toContainText("60 лей");
});

test("polaroid and matte photos go to the lab, framed or not", async ({ page }) => {
  await pick(page, [await jpeg("wide.jpg", 3000, 1200)]);
  // Framing is offered, never required.
  await expect(page.getByTestId("upload-crop-photos")).toBeVisible();
  await page.getByRole("button", { name: "Матовая" }).click();
  const plain = await send(page);
  expect(plain.order.orderLines.map((l) => l.workPlace)).toEqual(["lab"]);
  expect(plain.order.orderLines[0]!.files[0]!.fileName).toBe("wide_10x15.jpg");

  await pick(page, [await jpeg("card.jpg")]);
  await page.getByRole("combobox", { name: /^Размер/ }).click();
  await page.getByRole("option", { name: /Polaroid/i }).click();
  await expect(page.getByTestId("upload-crop-photos")).toHaveCount(0);
  const card = await send(page);
  expect(card.order.orderLines.map((l) => l.workPlace)).toEqual(["lab"]);
  expect(card.order.orderLines[0]!.shopLineData).toMatchObject({ quote: { mode: "photo", items: [{ size: "polaroid", finish: "glossy" }] } });
  expect(card.price).not.toBeNull();
});

test("pictures among the documents: one button makes them photos, the copies stay; both parts are one order", async ({ page }) => {
  await pick(page, [await jpeg("a.jpg"), tif(1)], "doc");
  await page.getByRole("button", { name: "10", exact: true }).click();
  await page.getByTestId("upload-are-photos").getByRole("button").click();
  await expect(page.getByTestId("upload-section-photo")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("upload-file-list")).toContainText("a.jpg");
  await expect(page.getByTestId("upload-file-list")).not.toContainText("scan.tif");
  await expect(page.getByTestId("upload-elsewhere")).toContainText("документы: 1 файл");
  // 10 photos and 10 colour pages.
  await expect(page.getByTestId("upload-total")).toContainText("110 лей");
  const { price, order } = await send(page);
  expect([price, order.orderLines.map((l) => l.workPlace).sort()]).toEqual([110, ["lab", "workshop"]]);
});

test("a document picked in photo printing goes to the documents, and the page says so", async ({ page }) => {
  await pick(page, [await jpeg("a.jpg"), { name: "contract.txt", mimeType: "text/plain", buffer: Buffer.from("x") }]);
  await expect(page.getByTestId("upload-not-pictures")).toContainText("1 файл");
  await expect(page.getByTestId("upload-file-list")).not.toContainText("contract.txt");
  await page.getByTestId("upload-elsewhere").getByRole("button").click();
  await expect(page.getByTestId("upload-file-list")).toContainText("contract.txt");
});

test("the title is whole next to the language button", async ({ page }) => {
  await pick(page, [await jpeg("a.jpg")]);
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Загрузка на печать");
  expect(await title.evaluate((e) => e.scrollWidth <= e.clientWidth && getComputedStyle(e).textOverflow !== "ellipsis")).toBe(true);
});
