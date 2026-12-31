/**
 * E2E: the shop Studio (`/shop/studio/<kind>`) in the steps of the
 * constructor on a phone — Дизайн → Оформление → Проверка → Корзина, the
 * browser's «back» inside it, and drafts / cart lines saved before the steps.
 * Makes its thermos and pen in the LOCAL database when they are not there and
 * removes them after.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { expectNarrowLayoutFits, widerFont } from "./narrowLayout";

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const env = readFileSync(path.resolve(__dirname, "../../.env"), "utf8");
    return /^DATABASE_URL="?([^"\n]+)"?/m.exec(env)?.[1] ?? "";
  } catch {
    return "";
  }
}
const DB_URL = databaseUrl();
const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(DB_URL);
const THERMOS = "VR-TERMOS-TEMP";
const PEN = "ARDENES_BLUE";
const SLUG = "termos-afisaj-temperatura";
const CART = "anvi_shop_cart_v1";

let prisma: PrismaClient;
const items: string[] = [];
const categories: string[] = [];
let variantId = "";

async function category(code: string, name: string): Promise<string> {
  const there = await prisma.stockCategory.findUnique({ where: { code } });
  if (there) return there.id;
  const made = await prisma.stockCategory.create({ data: { code, kind: "product", nameRu: name, nameRo: name, nameEn: name, unit: "pcs", sortOrder: 9, printMethods: ["uv"] } });
  categories.push(made.id);
  return made.id;
}

test.use({ viewport: { width: 375, height: 780 }, hasTouch: true, isMobile: true });

test.beforeAll(async () => {
  test.skip(!isLocalDb || process.env.SHOP_STUDIO_EDITOR !== "1", "local database and SHOP_STUDIO_EDITOR=1 only");
  prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  if (!(await prisma.stockItem.findUnique({ where: { sku: THERMOS } }))) {
    const item = await prisma.stockItem.create({
      data: {
        categoryId: await category("thermoses", "Термосы"),
        sku: THERMOS,
        nameRu: "Термос",
        nameRo: "Termos",
        nameEn: "Thermos",
        attributes: { uvPrimer: false, uvVarnish: false, printWidthCm: 17, printHeightCm: 2.5, uvWhiteLayers: 1, printSizeEditable: true },
        variants: { create: { sku: `${THERMOS}-WHITE`, options: { color: "белый", colorHex: "#ffffff" }, sellPrice: 220, stockQuantity: 10 } },
      },
    });
    items.push(item.id);
  }
  if (!(await prisma.stockItem.findUnique({ where: { sku: PEN } }))) {
    const item = await prisma.stockItem.create({
      data: {
        categoryId: await category("pens", "Ручки"),
        sku: PEN,
        nameRu: "Ручка",
        nameRo: "Pix",
        nameEn: "Pen",
        attributes: { printWidthCm: 5, printHeightCm: 0.6, printDpi: 300, bodyColorHex: "#1d4f9c" },
        variants: { create: { sku: PEN, sellPrice: 100, stockQuantity: 500, priceTiers: [{ minQty: 1, priceMdl: 100 }, { minQty: 50, priceMdl: 30 }] } },
      },
    });
    items.push(item.id);
  }
  variantId = (await prisma.stockVariant.findUniqueOrThrow({ where: { sku: `${THERMOS}-WHITE` } })).id;
});

test.afterAll(async () => {
  if (!prisma) return;
  await prisma.stockItem.deleteMany({ where: { id: { in: items } } });
  await prisma.stockCategory.deleteMany({ where: { id: { in: categories }, items: { none: {} } } });
  await prisma.$disconnect();
});

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: "shop_lang", value: "ru", url: baseURL! }]);
});

interface Line {
  id: string;
  quote: { quantity: number };
  files: { fileKey: string }[];
  design: { layout: { text: string } };
}
const step = (page: Page) => page.locator('[data-constructor-steps] [aria-current="step"]');
const next = (page: Page) => page.locator("[data-constructor-next]");
const name = (page: Page) => page.locator('[data-studio-slot-text="name"]');
const lines = (page: Page): Promise<Line[]> => page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '{"lines":[]}') as { lines: Line[] }).lines, CART);
const studio = `/shop/studio/thermos?slug=${SLUG}`;

/** Puts the approved design into the cart. */
async function toCart(page: Page) {
  await page.locator("[data-studio-approve]").check();
  await next(page).tap();
  await expect(page.locator("[data-studio-added]")).toBeVisible({ timeout: 45_000 });
  await expect(step(page)).toHaveText("Корзина");
}

test("fonts: a pair is one undo step, the picker finds a font by its mood and applies it", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(`${studio}&new=1`);
  await page.locator('[data-studio-template="band-name"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await page.locator("[data-studio-personalise-edit]").tap();
  await page.getByRole("button", { name: "Текст", exact: true }).tap();
  await page.getByRole("button", { name: /Unbounded \+ Rubik/ }).tap();
  const undo = page.getByRole("button", { name: "Отменить", exact: true });
  await expect(undo).toBeEnabled();
  await undo.tap();
  await expect(undo).toBeDisabled();
  await page.getByRole("button", { name: "Повторить", exact: true }).tap();
  // The heading of a new pair is selected.
  await page.getByRole("button", { name: "Текст", exact: true }).tap();
  await page.getByRole("button", { name: /Comforter \+ Forum/ }).tap();
  await page.getByRole("toolbar").getByRole("button", { name: /Изменить/ }).tap();
  const picker = page.locator("[data-font-picker]:visible");
  await picker.getByRole("button", { name: "Шрифт: Comforter" }).tap();
  await picker.getByRole("searchbox").fill("детские");
  await expect(picker.getByRole("group").getByRole("button")).toHaveCount(7);
  await picker.getByRole("button", { name: "Playpen Sans", exact: true }).tap();
  await expect(picker.getByRole("button", { name: "Шрифт: Playpen Sans" })).toBeVisible();
});

test("graphics: a lost file can be asked for again; a drawing is found, kept in the draft and in the cart line", async ({ page }) => {
  test.setTimeout(120_000);
  const drawings = (): Promise<string[]> =>
    page.evaluate(
      async () => {
        // Opened before the page has made it, the store would be left empty for good.
        if (!(await indexedDB.databases()).some((d) => d.name === "anvi_studio")) return [];
        return new Promise<string[]>((resolve) => {
          const open = indexedDB.open("anvi_studio");
          open.onsuccess = () => {
            const all = open.result.transaction("docs").objectStore("docs").getAll();
            all.onsuccess = () => {
              const last = (all.result as { at: number; doc: { surfaces: { layers: { kind: string; name?: string }[] }[] } }[]).sort((a, b) => b.at - a.at)[0];
              open.result.close();
              resolve((last?.doc.surfaces ?? []).flatMap((s) => s.layers).filter((l) => l.kind === "art").map((l) => l.name ?? ""));
            };
          };
        });
      },
    );
  // The flat picture in place of the 3D preview: without a graphics card (CI) its first frames are drawn by the
  // processor and hold the page for 5–9 s, longer than the check for the alert waits.
  await page.addInitScript(() => {
    const own = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return /webgl/.test(kind) ? null : (own as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof own;
  });
  let lost = true;
  await page.route("**/studio/graphics/*.json*", (r) => (lost ? r.abort() : r.continue()));
  await page.goto(`${studio}&new=1`);
  await page.locator("[data-studio-start-name]").fill("Анна");
  await page.locator('[data-studio-template="band-name"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await page.locator("[data-studio-personalise-edit]").tap();
  const library = page.locator("[data-studio-graphics]:visible");
  await page.getByRole("button", { name: "Элементы", exact: true }).tap();
  await expect(library.getByRole("alert")).toBeVisible();
  lost = false;
  await library.getByRole("button", { name: "Попробовать ещё раз" }).tap();
  await expect(library.locator("[data-graphic]:enabled").first()).toBeVisible();
  await library.getByRole("searchbox").fill("inima rosie");
  await library.locator('[data-graphic="red-heart"]').tap();
  await expect.poll(drawings).toEqual(["Красное сердце"]);

  // Left and opened again: the draft has the drawing, and so has the line of the cart.
  await page.goto(studio);
  await page.getByRole("button", { name: "Да, продолжить" }).tap();
  const done = page.getByRole("button", { name: /^Готово/ });
  await expect(done.or(next(page)).first()).toBeVisible();
  // «Готово» of the editor leads to the words, and those to the check.
  if (await done.isVisible()) await done.tap();
  await next(page).tap();
  await toCart(page);
  await page.locator("[data-studio-added-edit]").tap();
  await expect(page.locator("[data-studio-personalise-edit]")).toBeVisible();
  await expect.poll(drawings).toEqual(["Красное сердце"]);
});

test("several elements: picked by taps, grouped, lined up; the group is kept in the draft, one undo takes a step back", async ({ page }) => {
  test.setTimeout(120_000);
  type L = { id: string; kind: string; group?: string; y: number; h: number; text?: string };
  const layers = (): Promise<L[]> =>
    page.evaluate(async () => {
      if (!(await indexedDB.databases()).some((d) => d.name === "anvi_studio")) return [];
      return new Promise<L[]>((resolve) => {
        const open = indexedDB.open("anvi_studio");
        open.onsuccess = () => {
          const all = open.result.transaction("docs").objectStore("docs").getAll();
          all.onsuccess = () => {
            const last = (all.result as { at: number; doc: { surfaces: { layers: L[] }[] } }[]).sort((a, b) => b.at - a.at)[0];
            open.result.close();
            resolve(last?.doc.surfaces[0]!.layers ?? []);
          };
        };
      });
    });
  const grouped = async () => (await layers()).filter((l) => l.group).length;
  await page.goto(`${studio}&new=1`);
  await page.locator("[data-studio-start-name]").fill("Анна");
  await page.locator('[data-studio-template="band-name"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await page.locator("[data-studio-personalise-edit]").tap();
  await page.getByRole("button", { name: "Элементы", exact: true }).tap();
  await page.locator('[data-studio-graphics]:visible [data-graphic="red-heart"]:enabled').tap();
  await expect.poll(async () => (await layers()).some((l) => l.kind === "art")).toBe(true);

  const bar = page.getByRole("toolbar");
  await bar.getByRole("button", { name: "Выбрать ещё" }).tap();
  const text = (await layers()).find((l) => l.kind === "text")!;
  const at = await page.evaluate((id) => {
    const stage = (window as unknown as { Konva: { stages: { container(): HTMLElement; findOne(s: string): { getClientRect(): { x: number; y: number; width: number; height: number } } | undefined }[] } }).Konva.stages.find((s) => s.findOne(`#${id}`))!;
    const [r, box] = [stage.findOne(`#${id}`)!.getClientRect(), stage.container().getBoundingClientRect()];
    return { x: box.x + r.x + r.width / 2, y: box.y + r.y + r.height / 2 };
  }, text.id);
  await page.touchscreen.tap(at.x, at.y);
  await expect(page.getByRole("toolbar", { name: "Выбрано: 2" })).toBeVisible();
  await bar.getByRole("button", { name: "Сгруппировать" }).tap();
  await expect(page.getByRole("toolbar", { name: "Группа: 2" })).toBeVisible();
  await expect.poll(grouped).toBe(2);

  await bar.getByRole("button", { name: "Выровнять" }).tap();
  await expect(page.getByRole("button", { name: "По нижнему краю" })).toBeInViewport();
  const was = await layers();
  await page.getByRole("button", { name: "По нижнему краю" }).tap();
  const moved = async () => (await layers()).filter((l) => l.group).map((l) => Math.round((l.y - was.find((x) => x.id === l.id)!.y) * 100) / 100);
  await expect.poll(async () => new Set(await moved()).size === 1 && (await moved())[0] !== 0).toBe(true);
  await page.getByRole("button", { name: "Отменить", exact: true }).tap();
  await expect.poll(moved).toEqual([0, 0]);

  // Opened again: still one group.
  await page.goto(studio);
  await page.getByRole("button", { name: "Да, продолжить" }).tap();
  await expect.poll(grouped).toBe(2);
});

// A slow phone: the last letters reach the design after «Назад» has opened «Дизайн» (it showed the name of before).
test("thermos: «back» right after typing keeps the new name on a slow phone", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(`${studio}&new=1`);
  await page.locator("[data-studio-start-name]").fill("Анна");
  await page.locator('[data-studio-template="band-name"]').tap({ timeout: 30_000 });
  await next(page).tap();
  await expect(name(page)).toHaveValue("Анна");
  const cpu = await page.context().newCDPSession(page);
  await cpu.send("Emulation.setCPUThrottlingRate", { rate: 12 });
  await name(page).fill("Мария");
  await page.goBack();
  await expect(step(page)).toHaveText("Дизайн");
  await cpu.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await expect(page.locator("[data-studio-start-name]")).toHaveValue("Мария");
  // Typed here, it is the design's: «Далее» goes on with it.
  await page.locator("[data-studio-start-name]").fill("Ион");
  await next(page).tap();
  await expect(name(page)).toHaveValue("Ион");
});

test("thermos: four steps, «back» one at a time, the line added is opened again and not added twice", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto(`/shop/p/${SLUG}`);
  await page.goto(`${studio}&new=1`);
  await expect(page.locator("[data-constructor-steps] li")).toHaveText(["Дизайн", "Оформление", "Проверка", "Корзина"]);
  await page.locator("[data-studio-start-name]").fill("Анна");
  await page.locator('[data-studio-template="band-name"]').tap({ timeout: 30_000 });
  await expect(next(page)).toHaveText(/Далее · /);
  await next(page).tap();
  await expect(step(page)).toHaveText("Оформление");
  await name(page).fill("Мария");
  // The browser's «back» and «forward»: the design stays.
  await page.goBack();
  await expect(step(page)).toHaveText("Дизайн");
  await expect(page.locator("[data-studio-start-name]")).toHaveValue("Мария");
  await page.goForward();
  await expect(name(page)).toHaveValue("Мария");
  // The advanced editor is a part of this step.
  await page.locator("[data-studio-personalise-edit]").tap();
  await expect(page.locator("[data-studio-continue]")).toContainText("Готово");
  await expect(step(page)).toHaveText("Оформление");
  await page.goBack();
  await expect(name(page)).toHaveValue("Мария");
  await page.locator("[data-studio-personalise-edit]").tap();
  await page.locator("[data-studio-continue]").tap();
  await expect(name(page)).toHaveValue("Мария");

  await next(page).tap();
  await expect(step(page)).toHaveText("Проверка");
  await expect(page.locator("[data-constructor-choice]")).toContainText("изменить");
  await page.getByLabel("Количество", { exact: true }).fill("3");
  // One step back and here again: the pieces are asked once.
  await page.locator("[data-constructor-back]").tap();
  await next(page).tap();
  await expect(page.getByLabel("Количество", { exact: true })).toHaveValue("3");
  await toCart(page);
  const [line] = await lines(page);
  expect(line).toMatchObject({ quote: { quantity: 3 }, design: { layout: { text: "Мария" } } });

  // «Back» from the cart step: that line again, to be updated.
  await page.goBack();
  await expect(step(page)).toHaveText("Проверка");
  await expect(next(page)).toHaveText("Обновить в корзине");
  await toCart(page);
  expect((await lines(page)).map((l) => l.id)).toEqual([line!.id]);
  // Another one: a new design from the first step.
  await page.locator("[data-studio-added-again]").tap();
  await expect(step(page)).toHaveText("Дизайн");
  await expect(page.locator("[data-studio-start-name]")).toHaveValue("");
});

test("left right after the last letter: the draft has it; the arrow of the first step leads to the product", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(`${studio}&new=1`);
  await page.locator("[data-studio-start-name]").fill("Анна");
  await next(page).tap();
  await name(page).fill("Последнее");
  await expect(name(page)).toHaveValue("Последнее");
  await page.locator('[data-constructor] header a[href$="/cos"]').first().tap();
  await page.waitForURL(/\/cos/);
  await page.goto(studio);
  await page.getByRole("button", { name: "Да, продолжить" }).tap();
  await expect(step(page)).toHaveText("Оформление");
  await expect(name(page)).toHaveValue("Последнее");
  await page.goBack();
  await expect(step(page)).toHaveText("Дизайн");
  await page.locator("[data-constructor] header button").first().tap();
  await page.waitForURL(new RegExp(`/p/${SLUG}`));
});

/** A document as the Studio saved it before the steps (and before the marks of who wrote the words). */
const oldDoc = (id: string, text: string) => ({
  v: 1,
  id,
  kind: "thermos",
  templateId: "band-name",
  surfaces: [
    {
      id: "band",
      widthMm: 170,
      heightMm: 25,
      bleedMm: 0.3,
      safeMm: 1.5,
      background: null,
      layers: [{ id: "l1", kind: "text", x: 60.1, y: 0.9, w: 49.8, h: 23.1, rotation: 0, text, fontFamily: "Lobster", bold: false, sizePt: 48.2, color: "#14213d", align: "center", lineHeight: 1.2, bind: "name", placeholder: false }],
    },
  ],
  updatedAt: 1,
});

/** What the live version left in the browser: designs (IndexedDB) and the cart. */
async function keep(page: Page, rows: object[], cart: object[]) {
  await page.evaluate(
    async (kept) => {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const q = indexedDB.open("anvi_studio", 1);
        q.onupgradeneeded = () => {
          for (const n of ["blobs", "docs"]) if (!q.result.objectStoreNames.contains(n)) q.result.createObjectStore(n, { keyPath: "id" });
        };
        q.onsuccess = () => ok(q.result);
        q.onerror = () => no(q.error);
      });
      await new Promise((ok) => {
        const tx = db.transaction("docs", "readwrite");
        for (const r of kept.rows) tx.objectStore("docs").put(r);
        tx.oncomplete = ok;
      });
      db.close();
      localStorage.setItem(kept.key, JSON.stringify({ v: 1, lines: kept.cart }));
    },
    { rows, cart, key: CART },
  );
}

test("a draft and a cart line saved before the steps open with their words; the line is updated, not added", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/shop/cos");
  const at = Date.now() - 60_000;
  const quote = { kind: "uv", source: "stock", variantId, quantity: 2, zones: [{ id: "main", placement: "front", widthCm: 17, heightCm: 2.5, whiteLayers: 1, varnish: false, primer: false }] };
  const line = {
    id: "old-line",
    slug: SLUG,
    title: "Термос",
    optionsText: "Белый",
    image: null,
    quote,
    files: [{ fileKey: "uploads/1797290422945-NUDzoN3p-old.png", fileName: "old.png", sizeBytes: 1000 }],
    lastTotal: 440,
    addedAt: at,
    design: {
      editor: "thermos",
      layout: { templateId: "studio:band-name", text: "Из корзины", fontFamily: "Lobster", textColor: "#14213d", backgroundColor: "transparent", photoUrls: [], photoSettings: [] },
      studio: { v: 1, docId: "dcart", approvedAt: "2026-12-01T10:00:00.000Z", checks: ["text", "edges", "quality", "product"], variantId },
    },
  };
  await keep(
    page,
    [
      { id: "dcart", kind: "thermos", doc: oldDoc("dcart", "Из корзины"), slug: SLUG, variantId, cartedAt: at, at },
      { id: "ddraft", kind: "thermos", doc: oldDoc("ddraft", "Черновик"), slug: SLUG, variantId, step: "verify", at },
    ],
    [line],
  );
  await page.goto(studio);
  await page.getByRole("button", { name: "Да, продолжить" }).tap();
  await expect(step(page)).toHaveText("Оформление");
  await expect(name(page)).toHaveValue("Черновик");

  await page.goto(`${studio}&variant=${variantId}&edit=old-line`);
  await expect(step(page)).toHaveText("Оформление");
  await expect(name(page)).toHaveValue("Из корзины");
  await next(page).tap();
  await expect(page.getByLabel("Количество", { exact: true })).toHaveValue("2");
  await expect(next(page)).toHaveText("Обновить в корзине");
  await toCart(page);
  const after = await lines(page);
  expect(after).toHaveLength(1);
  expect(after[0]).toMatchObject({ id: "old-line", quote, design: { layout: { text: "Из корзины" } } });
  expect(after[0]!.files[0]!.fileKey).not.toBe(line.files[0]!.fileKey);

  // Another colour picked on the product page or in the cart: straight to the check.
  await page.goto(`${studio}&variant=${variantId}&edit=old-line&step=verify`);
  await expect(step(page)).toHaveText("Проверка");
  // Opened on a later step: «back» goes through the ones before it, then to where the buyer came from.
  await page.goBack();
  await expect(step(page)).toHaveText("Оформление");
  await page.goBack();
  await expect(step(page)).toHaveText("Дизайн");
  await page.goBack();
  await expect(page.locator("[data-constructor-steps]")).toHaveCount(page.url().includes("/studio/") ? 1 : 0);
});

test("pen: no «Дизайн»; the run-size prices are on the check, the words stay in the form", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/shop/studio/pen?slug=pix-ardenes&new=1");
  await expect(page.locator("[data-constructor-steps] li")).toHaveText(["Оформление", "Проверка", "Корзина"]);
  await page.locator("[data-studio-pen-line1]").fill("ANVI");
  await next(page).tap();
  await expect(step(page)).toHaveText("Проверка");
  await page.locator("[data-studio-pen-price]").getByRole("button", { name: "50", exact: true }).tap();
  await expect(page.locator("[data-studio-pen-total]")).toHaveText(/\d/);
  await page.goBack();
  await expect(page.locator("[data-studio-pen-line1]")).toHaveValue("ANVI");
  await next(page).tap();
  await toCart(page);
  expect((await lines(page))[0]!.quote.quantity).toBe(50);
});

test.describe("a 320 px phone", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const lang of ["ru", "ro", "en"] as const) {
    test(`${lang}: the steps, the long names and the editor's tabs fit`, async ({ page, context, baseURL }) => {
      test.setTimeout(90_000);
      await context.addCookies([{ name: "shop_lang", value: lang, url: baseURL! }]);
      await page.goto("/shop/studio/pen?slug=pix-ardenes&new=1");
      await expect(page.locator("[data-studio-pen-form]")).toBeVisible();
      await expectNarrowLayoutFits(page);
      await page.goto(`${studio}&new=1`);
      await page.locator("[data-studio-template]").first().waitFor();
      await expectNarrowLayoutFits(page);
      await next(page).tap();
      await expect(page.locator("[data-studio-personalise]")).toBeVisible();
      await expectNarrowLayoutFits(page);
      await page.locator("[data-studio-personalise-edit]").tap();
      await expect(page.locator("[data-studio-continue]")).toBeVisible();
      await expectNarrowLayoutFits(page);
    });
  }
});

test.describe("a 320 px phone with a wider font", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  test("the editor's tabs still fit: their labels get smaller, not cut", async ({ page }) => {
    test.setTimeout(60_000);
    await widerFont(page);
    await page.goto("/shop/studio/pen?slug=pix-ardenes&new=1");
    await page.locator("[data-studio-pen-advanced]").tap();
    await expect(page.locator("[data-studio-continue]")).toBeVisible();
    await expectNarrowLayoutFits(page);
  });
});
