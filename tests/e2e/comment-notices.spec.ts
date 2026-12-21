/**
 * E2E: comment notices are calm and reach the right people.
 *
 * - a comment never moves a row, scrolls the page or opens anything by itself;
 * - the creator of the order gets the notice (author, order, text, why) and the
 *   red number; an admin who has nothing to do with the order gets neither;
 * - changing the page or a filter never shows a notice;
 * - «Ответить» opens the exact thread in «Входящие → Для меня»; over the order
 *   wizard it opens the window and the typed order stays;
 * - the window over the list closes by × / Esc only and leaves scroll and filters.
 *
 * Works in the LOCAL database only; removes its fixtures. Needs the e2e users.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Browser, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { ANNOUNCEMENTS } from "../../src/lib/announcements";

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

test.describe("comment notices", () => {
  test.skip(!isLocalDb, "local database only");
  test.setTimeout(120_000);

  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  const orderIds: string[] = [];
  const userIds: string[] = [];
  const digits = String(Date.now()).slice(-7);
  let creatorId = "";
  let strangerId = "";
  let workshopToken = "";
  /** Older and newer order of the creator (both on the list). */
  let older = { id: "", orderNumber: 0, lineId: "" };
  let newer = { id: "", orderNumber: 0, lineId: "" };

  async function session(userId: string): Promise<string> {
    const token = randomBytes(32).toString("hex");
    await prisma.session.create({ data: { userId, token, expiresAt: new Date(Date.now() + 86_400_000) } });
    return token;
  }
  async function staff(role: string, name: string): Promise<string> {
    const u = await prisma.user.create({
      data: { name: `cn-${role}-${digits}-${name}@anvi.test`, displayName: name, role, password: "x", seenAnnouncements: [] },
    });
    userIds.push(u.id);
    return u.id;
  }
  async function order(createdBy: string) {
    const o = await prisma.order.create({
      data: {
        phone: `+3736${digits}`,
        clientName: "Кафе Лаванда",
        publicToken: randomBytes(12).toString("hex"),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
        productType: "custom_item",
        createdBy,
        orderLines: {
          create: ["Кружка белая", "Футболка"].map((name, i) => ({
            sortOrder: i,
            productType: "custom_item",
            customItemData: { name, quantity: 10 },
          })),
        },
      },
      include: { orderLines: { orderBy: { sortOrder: "asc" } } },
    });
    orderIds.push(o.id);
    return { id: o.id, orderNumber: o.orderNumber, lineId: o.orderLines[0].id };
  }
  async function open(browser: Browser, userId: string, url: string): Promise<Page> {
    const ctx = await browser.newContext({ viewport: { width: 1512, height: 799 } });
    await ctx.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
    const page = await ctx.newPage();
    const base = test.info().project.use.baseURL!;
    await ctx.addCookies([{ name: "admin_session", value: await session(userId), url: base }]);
    await page.goto(url, { waitUntil: "load" });
    return page;
  }
  async function comment(baseURL: string, orderId: string, text: string, orderLineId: string | null = null) {
    const res = await fetch(`${baseURL}/api/orders/${orderId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: `admin_session=${workshopToken}` },
      body: JSON.stringify({ text, orderLineId }),
    });
    expect(res.status).toBe(201);
  }
  const rows = (page: Page) => page.$$eval("tr[data-order-id]", (r) => r.map((x) => (x as HTMLElement).dataset.orderId));

  test.beforeAll(async () => {
    creatorId = await staff("admin", "Анна Тест");
    strangerId = await staff("admin", "Мария Тест");
    const ws = await staff("workshop", "Виктор Тест");
    // «Что нового» would cover the page.
    await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { seenAnnouncements: ANNOUNCEMENTS.map((a) => a.id) } });
    workshopToken = await session(ws);
    older = await order(creatorId);
    newer = await order(creatorId);
  });

  test.afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  test("the creator gets a calm notice, a stranger nothing; the list does not move", async ({ browser, baseURL }) => {
    const list = `/admin/orders?q=${digits}`;
    const mine = await open(browser, creatorId, list);
    const stranger = await open(browser, strangerId, list);
    for (const p of [mine, stranger]) await expect(p.locator("tr[data-order-id]")).toHaveCount(2, { timeout: 60_000 });
    expect(await rows(mine)).toEqual([newer.id, older.id]);
    // The first poll is behind both pages.
    await mine.waitForTimeout(3_000);

    await comment(baseURL!, older.id, "Кружка: логотип оставить на белом фоне?", older.lineId);

    const notice = mine.getByTestId("discussion-notice");
    await expect(notice).toBeVisible({ timeout: 40_000 });
    await expect(notice).toContainText("Виктор Тест");
    await expect(notice).toContainText("цех");
    await expect(notice).toContainText(`#${older.orderNumber}`);
    await expect(notice).toContainText("Кафе Лаванда");
    await expect(notice).toContainText("Кружка: логотип оставить на белом фоне?");
    await expect(notice).toContainText("Вы создали заказ");
    const badge = (p: Page) => p.locator(`tr[data-order-id="${older.id}"]`).getByTestId("discussion-count");
    await expect(badge(mine)).toHaveAttribute("data-tone", "unread", { timeout: 30_000 });
    expect(await rows(mine)).toEqual([newer.id, older.id]);
    expect(await mine.evaluate(() => window.scrollY)).toBe(0);
    await expect(mine.getByTestId("admin-nav-inbox-badge")).toHaveText("1");
    // Nothing on the page blinks because of it.
    expect(await mine.locator("main .animate-pulse, main .animate-bounce").count()).toBe(0);

    await expect(badge(stranger)).toHaveAttribute("data-tone", "total", { timeout: 40_000 });
    await expect(stranger.getByTestId("discussion-notice")).toHaveCount(0);
    await expect(stranger.getByTestId("admin-nav-inbox-badge")).toHaveCount(0);

    await mine.getByTestId("discussion-notice-reply").click();
    await expect(mine).toHaveURL(new RegExp(`/admin/inbox\\?tab=me&order=${older.id}&channel=comments&line=${older.lineId}`));
    await expect(mine.getByTestId("comment-panel")).toContainText("Кружка: логотип оставить на белом фоне?");
    await expect(mine.locator('[data-testid="order-context-line"][data-active="true"]')).toContainText("Кружка белая");
    await expect(mine.getByTestId("order-context-column")).toContainText("Кафе Лаванда");
    await expect(mine.getByTestId("admin-nav-inbox-badge")).toHaveCount(0, { timeout: 30_000 });
    await mine.context().close();
    await stranger.context().close();
  });

  test("a filter or a fresh page with unread messages shows no notice", async ({ browser, baseURL }) => {
    await comment(baseURL!, newer.id, "уже ждёт");
    const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
    await expect(page.locator("tr[data-order-id]")).toHaveCount(2, { timeout: 60_000 });
    await expect(page.getByTestId("admin-nav-inbox-badge")).toHaveText("1", { timeout: 30_000 });
    await page.getByPlaceholder("Поиск по телефону или номеру заказа").fill(String(older.orderNumber));
    await expect(page.locator("tr[data-order-id]").first()).toHaveAttribute("data-order-id", older.id, { timeout: 30_000 });
    await page.getByPlaceholder("Поиск по телефону или номеру заказа").fill(digits);
    await expect(page.locator("tr[data-order-id]")).toHaveCount(2, { timeout: 30_000 });
    // More than one whole poll later: still nothing.
    await page.waitForTimeout(25_000);
    await expect(page.getByTestId("discussion-notice")).toHaveCount(0);
    await page.context().close();
  });

  test("the window over the list: order beside, × / Esc only, the list stays where it was", async ({ browser }) => {
    const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
    await expect(page.locator("tr[data-order-id]")).toHaveCount(2, { timeout: 60_000 });
    await page.evaluate(() => window.scrollTo(0, 120));
    const y = await page.evaluate(() => window.scrollY);
    const url = page.url();
    const button = page.locator(`tr[data-order-id="${older.id}"]`).getByRole("button", { name: /Внутренние комментарии/ });
    await button.click();
    const win = page.getByTestId("discussion-window");
    await expect(win.getByTestId("order-context-column")).toContainText("Кружка белая", { timeout: 30_000 });
    // A line of the order switches the thread.
    await win.getByTestId("order-context-line").nth(1).click({ position: { x: 200, y: 12 } });
    await expect(win.locator('[data-testid="order-context-line"][data-active="true"]')).toContainText("Футболка");
    // «Получат»: whoever the rule says, and a tag adds a person.
    await expect(win.getByTestId("recipients-line")).toContainText("Получат");
    const field = win.locator("[data-discussion-composer]");
    await field.fill("@Мария Тест глянь");
    await expect(win.getByTestId("recipients-line")).toContainText("Мария Тест");
    // An unsent text is not lost by Esc or a click beside the window.
    await page.keyboard.press("Escape");
    await page.mouse.click(20, 500);
    await expect(win).toBeVisible();
    await expect(field).toHaveValue("@Мария Тест глянь");
    await field.fill("");
    await page.keyboard.press("Escape");
    await expect(win).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(y);
    expect(page.url()).toBe(url);
    await expect(button).toBeFocused();
    await page.context().close();
  });

  test("a link with the order alone opens it once; a list refresh keeps the half-written text", async ({ browser, baseURL }) => {
    const page = await open(browser, creatorId, `/admin/inbox?order=${older.id}`);
    const field = page.locator("[data-discussion-composer]");
    await expect(field).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("inbox-tab-me")).toHaveAttribute("aria-selected", "true");
    await field.fill("пишу ответ");
    // Another order gets a message: the list reloads and a row goes to the top.
    await comment(baseURL!, newer.id, "обновите список");
    await expect(page.locator("[data-inbox-row]").first()).toContainText("обновите список", { timeout: 40_000 });
    await expect(field).toHaveValue("пишу ответ");
    await expect(page.getByTestId("comment-panel")).toContainText(`#${older.orderNumber}`);
    await page.context().close();
  });

  test("over the order wizard «Ответить» opens the window, the page stays", async ({ browser, baseURL }) => {
    const page = await open(browser, creatorId, "/admin/orders/new");
    // Something typed in the wizard must survive the notice.
    const typed = page.locator("input[type=tel]:visible, input[type=text]:visible, textarea:visible").first();
    await expect(typed).toBeVisible({ timeout: 60_000 });
    await typed.fill("069111222");
    const value = await typed.inputValue();
    await page.waitForTimeout(4_000);
    await comment(baseURL!, older.id, "Вопрос во время оформления");
    await expect(page.getByTestId("discussion-notice")).toBeVisible({ timeout: 40_000 });
    await page.getByTestId("discussion-notice-reply").click();
    await expect(page.getByTestId("discussion-window")).toContainText("Вопрос во время оформления", { timeout: 30_000 });
    expect(new URL(page.url()).pathname).toBe("/admin/orders/new");
    await page.getByTestId("discussion-close").click();
    await expect(page.getByTestId("discussion-window")).toHaveCount(0);
    await expect(typed).toHaveValue(value);
    await page.context().close();
  });
});
