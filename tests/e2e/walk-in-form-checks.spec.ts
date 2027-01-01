/**
 * E2E: what the walk-in form says about a file or a size that will not print
 * well, its settings, the keyboard and a 320 px phone. Nothing is ordered.
 * SHOTS=<folder> keeps pictures of the states.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

interface Picked {
  name: string;
  mimeType: string;
  buffer: Buffer;
}
type Lang = "ru" | "ro" | "en";
const jpeg = async (name: string, width = 1800, height = 1200): Promise<Picked> => ({
  name,
  mimeType: "image/jpeg",
  buffer: await sharp({ create: { width, height, channels: 3, background: "#3a7" } }).jpeg().toBuffer(),
});
const pdf = (name: string): Picked => ({ name, mimeType: "application/pdf", buffer: readFileSync(path.resolve(__dirname, "../fixtures/pdf", name)) });
const raw = (name: string, body: string | Buffer): Picked => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(body as string) });

async function open(page: Page, files: Picked[], section: "photo" | "doc" = "photo", { lang = "ru" as Lang, width = 375 } = {}): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript((l) => localStorage.setItem("print-upload-lang", l), lang);
  await page.goto("/");
  await expect(page.getByTestId("upload-step1-next")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId(`upload-section-${section}`).click();
  await add(page, files);
}
async function add(page: Page, files: Picked[]): Promise<void> {
  await page.getByTestId("upload-file-input-mobile").setInputFiles(files);
  await expect(page.getByTestId("upload-file-list")).toContainText(files.at(-1)!.name);
}
const row = (page: Page, name: string) => page.getByTestId("upload-file-list").locator("> div").filter({ hasText: name });
const next = (page: Page) => page.getByTestId("upload-step1-next");
async function toPhone(page: Page): Promise<void> {
  await expect(async () => {
    await next(page).click({ timeout: 2000 });
    await expect(page.getByTestId("upload-phone")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
}
async function size(page: Page, option: RegExp): Promise<void> {
  await page.getByRole("combobox", { name: /^Размер/ }).click();
  await page.getByRole("option", { name: option }).click();
}
const shot = async (page: Page, name: string): Promise<void> => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};
const sideways = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.setTimeout(90_000);

test("a PDF with a password: no price and what to do; restrictions of the owner change nothing", async ({ page }) => {
  await open(page, [pdf("password-128.pdf"), pdf("owner-only-128.pdf")], "doc");
  await expect(row(page, "password-128.pdf")).toContainText("Файл закрыт паролем");
  await expect(row(page, "password-128.pdf")).not.toContainText(/\d лей|\d лея/);
  await expect(row(page, "owner-only-128.pdf")).toContainText("4 лея");
  await expect(page.getByTestId("upload-locked")).toContainText("нужен пароль: password-128.pdf. Пришлите файл без пароля или напишите пароль в заметках");
  await page.getByTestId("upload-locked").scrollIntoViewIfNeeded();
  await shot(page, "10-pdf-password");
  await toPhone(page);
});

test("an empty or damaged picture has to go; one the browser cannot show may stay", async ({ page }) => {
  const whole = (await jpeg("x.jpg")).buffer;
  // HEIC under another name and a real one: accepted as before.
  const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic"), Buffer.alloc(40)]);
  await open(page, [raw("zero.jpg", ""), raw("bad.png", "not a picture"), raw("cut.webp", "RIFF0000WEBP"), raw("iphone.heic", heic), raw("renamed.jpg", heic), await jpeg("good.jpg")]);
  const note = page.getByTestId("upload-broken");
  await expect(note).toContainText("Не открываются: zero.jpg, bad.png, cut.webp");
  await expect(note).not.toContainText(/iphone|renamed|good/);
  await expect(row(page, "zero.jpg")).toContainText("Файл пустой или повреждён");
  await expect(row(page, "zero.jpg")).not.toContainText("лей");
  await expect(row(page, "iphone.heic")).toContainText("Напечатаем");
  await expect(row(page, "renamed.jpg")).toContainText("Напечатаем");
  await expect(next(page)).toBeDisabled();
  await shot(page, "11-broken-picture");
  for (const name of ["zero.jpg", "bad.png", "cut.webp"]) await page.getByRole("button", { name: `Убрать файл ${name}` }).click();
  await expect(note).toHaveCount(0);
  await toPhone(page);
  // A damaged one with the head of a good JPEG.
  await page.getByRole("button", { name: /Назад/ }).first().click();
  await add(page, [raw("half.jpg", Buffer.concat([whole.subarray(0, 20), Buffer.alloc(300)]))]);
  await expect(note).toContainText("half.jpg");
});

test("a picture that came only in part has to go; one without an end, or with more behind it, may stay", async ({ page }) => {
  const noise = Buffer.from(Array.from({ length: 1200 * 1800 * 3 }, (_, i) => (i * 7919 + (i >> 7) * 31) % 256));
  const picture = () => sharp(noise, { raw: { width: 1800, height: 1200, channels: 3 } });
  const [jpg, png] = [await picture().jpeg().toBuffer(), await picture().png().toBuffer()];
  const part = (b: Buffer, share: number): Buffer => b.subarray(0, Math.floor(b.length * share));
  await open(page, [
    raw("half.jpg", part(jpg, 0.5)),
    raw("zeros.jpg", Buffer.concat([part(jpg, 0.6), Buffer.alloc(50_000)])),
    raw("half.png", part(png, 0.5)),
    raw("no-end.jpg", jpg.subarray(0, -2)),
    raw("motion.jpg", Buffer.concat([jpg, Buffer.from("\0\0\0\x18ftypmp42"), Buffer.alloc(90_000, 7)])),
    raw("mpf.jpg", Buffer.concat([jpg, part(jpg, 0.3)])),
    raw("good.png", png),
    raw("good.jpg", jpg),
  ]);
  const note = page.getByTestId("upload-broken");
  await expect(note).toContainText("Не открываются: half.jpg, zeros.jpg, half.png.", { timeout: 30_000 });
  await expect(row(page, "no-end.jpg")).toContainText("Файл мог скачаться не полностью");
  for (const name of ["motion.jpg", "mpf.jpg", "good.png", "good.jpg"]) {
    await expect(row(page, name)).toContainText("6 лей");
    await expect(row(page, name)).not.toContainText(/не полностью|повреждён/);
  }
  await expect(next(page)).toBeDisabled();
  await row(page, "half.jpg").scrollIntoViewIfNeeded();
  await shot(page, "22-cut-picture");
  for (const name of ["half.jpg", "zeros.jpg", "half.png"]) await page.getByRole("button", { name: `Убрать файл ${name}` }).click();
  await toPhone(page);
});

for (const lang of ["ru", "ro", "en"] as const)
  test(`320 px: the buttons of the phone step stay on the card (${lang})`, async ({ page }) => {
    await open(page, [await jpeg("a.jpg")], "photo", { lang, width: 320 });
    await toPhone(page);
    const button = page.getByTestId("upload-step2-next");
    const edge = (sel: typeof button) => sel.evaluate((e) => e.getBoundingClientRect().right);
    expect(await edge(button)).toBeLessThanOrEqual((await edge(page.locator("#upload-notes"))) + 0.5);
    expect(await button.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    await button.scrollIntoViewIfNeeded();
    await shot(page, `23-320-phone-step-${lang}`);
  });

test("low resolution is said, of a size of the list and a typed one, and stops nobody", async ({ page }) => {
  await open(page, [await jpeg("tiny.jpg", 300, 200), await jpeg("fine.jpg", 5400, 3600)]);
  await size(page, /^30×45/);
  await expect(row(page, "tiny.jpg").getByTestId("upload-file-note")).toContainText("Низкое разрешение для 30×45");
  await expect(row(page, "tiny.jpg")).toContainText("17 dpi");
  await expect(row(page, "fine.jpg").getByTestId("upload-file-note")).toHaveCount(0);
  await expect(page.getByTestId("upload-low-res")).toContainText("1 файл");
  await page.getByTestId("upload-low-res").scrollIntoViewIfNeeded();
  await shot(page, "12-low-resolution");
  await toPhone(page);
  await page.getByRole("button", { name: /Назад/ }).first().click();
  await size(page, /Другой/);
  await page.getByPlaceholder(/Ширина/).fill("32");
  await page.getByPlaceholder(/Высота/).fill("48");
  await expect(row(page, "tiny.jpg").getByTestId("upload-file-note")).toContainText("32");
  await toPhone(page);
});

test("a typed size is asked for before going on", async ({ page }) => {
  await open(page, [await jpeg("a.jpg")]);
  await size(page, /Другой/);
  await expect(row(page, "a.jpg")).toContainText("размер не указан");
  const [width, height] = [page.getByPlaceholder(/Ширина/), page.getByPlaceholder(/Высота/)];
  const missing = page.getByTestId("upload-size-missing");
  for (const [w, h] of [["", ""], ["0", "0"], ["900", "900"]] as const) {
    await width.fill(w);
    await height.fill(h);
    await next(page).click();
    await expect(missing).toContainText("Укажите размер фото");
    await expect(page.getByTestId("upload-phone")).toHaveCount(0);
  }
  await expect(page.getByTestId("upload-size-hint")).toContainText("не больше 160 × 500 см");
  await shot(page, "13-size-too-big");
  await width.fill("12");
  await height.fill("17");
  await expect(missing).toHaveCount(0);
  await toPhone(page);
});

test("a document's typed size is asked for from the photos too", async ({ page }) => {
  await open(page, [pdf("owner-only-40.pdf")], "doc");
  await page.getByRole("combobox", { name: "Размер" }).click();
  await page.getByRole("option", { name: /Друг/ }).click();
  await page.getByTestId("upload-section-photo").click();
  await next(page).click();
  await expect(page.getByTestId("upload-size-missing")).toContainText("Укажите размер документа");
  await expect(page.getByPlaceholder(/Ширина/)).toBeVisible();
});

test("back to «same for all»: every file the same, as the form shows", async ({ page }) => {
  await open(page, [raw("a.docx", "x"), raw("b.docx", "x")], "doc");
  await page.getByRole("button", { name: /^Разные параметры/ }).click();
  await page.getByTestId("upload-file-settings").first().getByRole("button", { name: "Цвет", exact: true }).click();
  await expect(page.getByTestId("upload-file-settings").first()).toContainText("цветная печать");
  await page.getByRole("button", { name: /^Одинаковые параметры/ }).click();
  for (const name of ["a.docx", "b.docx"]) await expect(row(page, name)).toContainText("чёрно-белая печать");
  await expect(page.getByRole("button", { name: "Ч/Б", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("the same file may be chosen again after it was removed", async ({ page }) => {
  await open(page, [await jpeg("a.jpg")]);
  await expect.poll(() => page.getByTestId("upload-file-input-mobile").evaluate((e) => (e as HTMLInputElement).value)).toBe("");
  await page.getByRole("button", { name: "Убрать файл a.jpg" }).click();
  await add(page, [await jpeg("a.jpg")]);
  await expect(row(page, "a.jpg")).toHaveCount(1);
});

test("keyboard and labels: the file button, the phone with its error, the notes", async ({ page }) => {
  await open(page, [await jpeg("a.jpg")]);
  await page.getByTestId("upload-section-photo").focus();
  const reached: string[] = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    reached.push(await page.evaluate(() => (document.activeElement as HTMLInputElement).type ?? ""));
  }
  expect(reached).toContain("file");
  await toPhone(page);
  await page.getByTestId("upload-step2-next").click();
  const phone = page.getByLabel(/Номер телефона/);
  await expect(phone).toBeFocused();
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await expect(phone).toHaveAccessibleDescription(/номер|телефон/i);
  await expect(page.getByLabel("Заметки к печати")).toBeVisible();
});

test("the last step says what happens to photos and to documents", async ({ page }) => {
  await open(page, [await jpeg("square.jpg", 1200, 1200)]);
  await expect(page.getByText("выберите файлы")).toHaveCount(0);
  const confirm = async () => {
    await toPhone(page);
    await page.getByTestId("upload-phone").fill("+37360000001");
    await page.getByTestId("upload-step2-next").click();
    await expect(page.getByTestId("upload-gdpr-checkbox")).toBeVisible();
  };
  await confirm();
  await expect(page.getByText(/Фото подгоняем под размер бумаги/)).toContainText("Кадрировать фото");
  await expect(page.getByText(/Документы печатаем как есть/)).toHaveCount(0);
  await expect(page.getByText(/· 1 копия/)).toBeVisible();
  await expect(page.getByText(/по 1 копии/)).toHaveCount(0);
  await shot(page, "14-confirm-photos");
});

for (const lang of ["ru", "ro", "en"] as const) {
  test(`320 px, ${lang}: no label under a button, nothing sideways, the framing button whole`, async ({ page }) => {
    // Labels of a row against its buttons, and buttons past the edge or wider than their box.
    const faults = () =>
      page.evaluate(() => {
        const out: string[] = [];
        for (const span of document.querySelectorAll("span")) {
          const group = span.nextElementSibling;
          if (!span.textContent || group?.getAttribute("role") !== "group" || !(group as HTMLElement).offsetParent) continue;
          const range = document.createRange();
          range.selectNodeContents(span);
          const [a, b] = [range.getBoundingClientRect(), group.getBoundingClientRect()];
          if (a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1) out.push(span.textContent);
        }
        for (const b of document.querySelectorAll("button")) if (b.offsetParent && b.getBoundingClientRect().right > window.innerWidth) out.push(`out: ${b.textContent}`);
        return out;
      });
    await open(page, [await jpeg("a.jpg", 1200, 1200)], "photo", { lang, width: 320 });
    await expect(page.getByTestId("upload-crop-photos")).toBeVisible();
    expect([await faults(), await sideways(page)]).toEqual([[], 0]);
    await shot(page, `15-320-photo-${lang}`);
    await page.getByTestId("upload-crop-photos").click();
    await expect(page.getByTestId("upload-crop-photos")).toHaveCount(0);
    expect([await faults(), await sideways(page)]).toEqual([[], 0]);
    await shot(page, `16-320-framing-${lang}`);
    await page.goto("/");
    await page.getByTestId("upload-section-doc").click();
    await add(page, [pdf("owner-only-40.pdf")]);
    expect([await faults(), await sideways(page)]).toEqual([[], 0]);
  });
}
