/**
 * E2E: numbered cards (prod #12543, #12560) — an archive with one front and
 * many backs becomes a design per back; an archive whose backs belong to
 * nobody does not get past «Далее».
 */
import { PrismaClient } from "@prisma/client";
import { test, expect } from "@playwright/test";
import { zipSync } from "fflate";
import sharp from "sharp";

const prisma = new PrismaClient();
const orderIds: string[] = [];
let paperId = "";
const BACKS = 23;

test.afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  const items = await prisma.stockItem.findMany({ where: { legacyKind: "sheet_paper", legacyId: paperId }, select: { id: true } });
  await prisma.stockMovement.deleteMany({ where: { variant: { itemId: { in: items.map((i) => i.id) } } } });
  await prisma.sheetPaper.deleteMany({ where: { id: paperId } });
  await prisma.stockItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } });
  await prisma.$disconnect();
});

const jpg = async (colour: string): Promise<Uint8Array> =>
  new Uint8Array(await sharp({ create: { width: 1819, height: 933, channels: 3, background: colour } }).withMetadata({ density: 300 }).jpeg().toBuffer());

test("one front and many backs: a card per back, saved and opened again", async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  const login = await page.request.post("/api/auth/login", { data: { name: "e2e-superadmin@anvi.test", password: "testpass123" } });
  expect(login.ok()).toBe(true);
  const paper = await page.request.post("/api/admin/sheet-papers", {
    data: { name: `E2E numbered A4+ 300gr ${Date.now()}`, gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 8 },
  });
  paperId = ((await paper.json()) as { item: { id: string } }).item.id;

  const zip = (entries: Record<string, Uint8Array>) => ({ name: "carduri_pe_ambele_parti_15x7,5_cm_300_gr.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(entries)) });
  const [front, back] = [await jpg("#a33"), await jpg("#33a")];
  const input = page.getByTestId("card-pack-pick").locator("input");
  const editor = page.getByTestId("card-pack-editor");

  // Backs that belong to nobody: said in red, and the order does not go on.
  await page.goto("/admin/orders/new");
  await input.setInputFiles([zip({ "1.jpg": front, "2.jpg": front, "back 5.jpg": back, "back 6.jpg": back, "back 7.jpg": back })]);
  await expect(editor.getByTestId("card-pack-unused")).toContainText("3 из 5 файлов не попадут в заказ", { timeout: 30_000 });
  await page.getByPlaceholder(/Телефон/).fill(`+3736${Date.now().toString().slice(-7)}`);
  await expect(page.getByText("3 из 5 файлов не попадут в заказ — разберитесь с ними под строкой").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Далее" })).toBeDisabled();
  await editor.getByTestId("card-pack-remove-unused").click();
  await expect(editor.getByTestId("card-pack-unused")).toHaveCount(0);

  await page.goto("/admin/orders/new");
  const names = Array.from({ length: BACKS }, (_, i) => (i === 0 ? "Back.jpg" : `Back (${i + 1}).jpg`));
  await input.setInputFiles([zip({ ...Object.fromEntries(names.map((n) => [n, back])), "fata .jpg": front })]);
  await expect(page.getByTestId("card-pack-summary")).toContainText(`${BACKS} макета · ${BACKS} шт`, { timeout: 30_000 });
  await expect(editor).toContainText(`Лицо одно на всех, оборотов ${BACKS}`);
  await expect(editor.getByTestId("card-pack-unused")).toHaveCount(0);
  await editor.getByRole("button", { name: "Всё верно" }).click();
  await page.getByPlaceholder(/Телефон/).fill(`+3736${Date.now().toString().slice(-7)}`);
  await page.getByRole("button", { name: "Далее" }).click();
  const created = page.waitForResponse((r) => r.url().endsWith("/api/admin/orders") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Создать заказ" }).click();
  const res = await created;
  expect(res.status()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  orderIds.push(id);

  const line = await prisma.orderLine.findFirstOrThrow({ where: { orderId: id }, include: { files: true } });
  const { quantity, sides, postcard } = line.businessCardLineData as { quantity: number; sides: string; postcard: { pack: { cards: { front: string; back: string }[] } } };
  const nameOf = new Map(line.files.map((f) => [f.fileUrl, f.fileName]));
  expect([quantity, sides, line.files.length]).toEqual([BACKS, "two", BACKS + 1]);
  expect(postcard.pack.cards.map((c) => [nameOf.get(c.front), nameOf.get(c.back)])).toEqual(names.map((n) => ["fata .jpg", n]));

  await page.goto(`/admin/orders/${id}/edit`);
  await expect(page.getByTestId("card-pack-summary")).toContainText(`${BACKS} макета · ${BACKS} шт`, { timeout: 30_000 });
});
