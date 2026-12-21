/**
 * E2E: comment notices are calm and reach the right people.
 *
 * - a comment never moves a row, scrolls the page or opens anything by itself;
 * - the creator of the order gets the notice (author, order, text, why) and the
 *   red number; an admin who has nothing to do with the order gets neither;
 * - changing the page or a filter never shows a notice;
 * - «Ответить» opens the exact thread in «Входящие → Для меня»; over the order
 *   wizard it opens the window and the typed order stays;
 * - the window over the list closes by × / Esc only and leaves scroll and filters;
 * - an unsent message (text, line, photo, a changed comment) waits until it is
 *   sent or cleared, however its panel was closed;
 * - «Ответить» over an open window, «Back» and a page change close that window;
 * - at tablet widths the notice is seen beside an open conversation;
 * - Esc and Tab stay with the window over a form; viewers and menus take Esc first;
 * - one line's thread on screen reads and silences that thread only;
 * - what is typed while something is being sent, saved or loaded stays.
 *
 * Red numbers are compared with what the user had before: clients of the shared
 * database who wait longer than 30 minutes count for every admin.
 *
 * Works in the LOCAL database only; removes its fixtures. Needs the e2e users.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect as baseExpect, type Browser, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { ANNOUNCEMENTS } from "../../src/lib/announcements";

/** `next dev` builds a page or a route on its first request: wait longer than the default 5 s. */
const expect = baseExpect.configure({ timeout: 30_000 });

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
/** 1 × 1 pixel. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(DB_URL);

test.describe("comment notices", () => {
  test.skip(!isLocalDb, "local database only");
  test.setTimeout(180_000);
  test.use({ actionTimeout: 40_000 });

  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  const orderIds: string[] = [];
  const userIds: string[] = [];
  const digits = String(Date.now()).slice(-7);
  let creatorId = "";
  let strangerId = "";
  let coworkerId = "";
  let workshopToken = "";
  /** Older and newer order of the creator (both on the list). */
  let older = { id: "", orderNumber: 0, lineId: "", line2Id: "" };
  let newer = { id: "", orderNumber: 0, lineId: "", line2Id: "" };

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
    return { id: o.id, orderNumber: o.orderNumber, lineId: o.orderLines[0].id, line2Id: o.orderLines[1].id };
  }
  async function open(browser: Browser, userId: string, url: string, size = { width: 1512, height: 799 }): Promise<Page> {
    const ctx = await browser.newContext({ viewport: size });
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
  /** Orders with something unread for the user of this page, as the nav counter shows them. */
  const forMe = async (page: Page): Promise<number> =>
    ((await (await page.request.get("/api/inbox/counts")).json()) as { me: number }).me;
  async function expectNavBadge(page: Page, n: number) {
    const badge = page.getByTestId("admin-nav-inbox-badge");
    if (n === 0) await expect(badge).toHaveCount(0, { timeout: 40_000 });
    else await expect(badge).toHaveText(String(n), { timeout: 40_000 });
  }
  /** «#0003»: numbers of a fresh database are padded. */
  const shown = (n: number) => `#${String(n).padStart(4, "0")}`;
  const composer = (page: Page) => page.locator("[data-discussion-composer]");
  const commentsButton = (page: Page, id: string) =>
    page.locator(`tr[data-order-id="${id}"]`).getByRole("button", { name: /Внутренние комментарии/ });
  const rows = (page: Page) => page.$$eval("tr[data-order-id]", (r) => r.map((x) => (x as HTMLElement).dataset.orderId));

  test.beforeAll(async () => {
    creatorId = await staff("admin", "Анна Тест");
    strangerId = await staff("admin", "Мария Тест");
    coworkerId = await staff("admin", "Ольга Тест");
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
    const [had, strangerHad] = [await forMe(mine), await forMe(stranger)];

    await comment(baseURL!, older.id, "Кружка: логотип оставить на белом фоне?", older.lineId);

    const notice = mine.getByTestId("discussion-notice");
    await expect(notice).toBeVisible({ timeout: 40_000 });
    await expect(notice).toContainText("Виктор Тест");
    await expect(notice).toContainText("цех");
    await expect(notice).toContainText(shown(older.orderNumber));
    await expect(notice).toContainText("Кафе Лаванда");
    await expect(notice).toContainText("Кружка: логотип оставить на белом фоне?");
    await expect(notice).toContainText("Вы создали заказ");
    const badge = (p: Page) => p.locator(`tr[data-order-id="${older.id}"]`).getByTestId("discussion-count");
    await expect(badge(mine)).toHaveAttribute("data-tone", "unread", { timeout: 30_000 });
    expect(await rows(mine)).toEqual([newer.id, older.id]);
    expect(await mine.evaluate(() => window.scrollY)).toBe(0);
    await expectNavBadge(mine, had + 1);
    // Nothing on the page blinks because of it.
    expect(await mine.locator("main .animate-pulse, main .animate-bounce").count()).toBe(0);

    await expect(badge(stranger)).toHaveAttribute("data-tone", "total", { timeout: 40_000 });
    await expect(stranger.getByTestId("discussion-notice")).toHaveCount(0);
    await expectNavBadge(stranger, strangerHad);

    await mine.getByTestId("discussion-notice-reply").click();
    await expect(mine).toHaveURL(new RegExp(`/admin/inbox\\?tab=me&order=${older.id}&channel=comments&line=${older.lineId}`));
    await expect(mine.getByTestId("comment-panel")).toContainText("Кружка: логотип оставить на белом фоне?");
    await expect(mine.locator('[data-testid="order-context-line"][data-active="true"]')).toContainText("Кружка белая");
    await expect(mine.getByTestId("order-context-column")).toContainText("Кафе Лаванда");
    await expectNavBadge(mine, had);
    await mine.context().close();
    await stranger.context().close();
  });

  test("a filter or a fresh page with unread messages shows no notice", async ({ browser, baseURL }) => {
    await comment(baseURL!, newer.id, "уже ждёт");
    const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
    await expect(page.locator("tr[data-order-id]")).toHaveCount(2, { timeout: 60_000 });
    const waiting = await forMe(page);
    expect(waiting).toBeGreaterThan(0);
    await expectNavBadge(page, waiting);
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
    await expect(page.getByTestId("comment-panel")).toContainText(shown(older.orderNumber));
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

  // ── unsent messages ──

  test("× keeps the unsent text, its line and its photo; sending clears them", async ({ browser, baseURL }) => {
    const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
    await commentsButton(page, older.id).click();
    const win = page.getByTestId("discussion-window");
    await win.getByTestId("order-context-line").nth(1).click({ position: { x: 200, y: 12 } });
    await composer(page).fill("не потеряйся");
    await win.getByTestId("attach-photo-input").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
    await expect(win.getByTestId("photo-draft-strip").locator("img")).toHaveCount(1);
    // Closed at once, maybe in the middle of the upload.
    await win.getByTestId("discussion-close").click();
    await expect(win).toHaveCount(0);

    await commentsButton(page, older.id).click();
    await expect(composer(page)).toHaveValue("не потеряйся");
    await expect(win.getByTestId("photo-draft-strip").locator("img")).toHaveCount(1);
    await expect(win.getByTestId("thread-composer-row")).toContainText("Футболка");
    // The other conversation of the order and other orders have drafts of their own.
    await win.getByTestId("discussion-close").click();
    await commentsButton(page, newer.id).click();
    await expect(composer(page)).toHaveValue("");
    await win.getByTestId("discussion-close").click();

    await commentsButton(page, older.id).click();
    const sent = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/orders/${older.id}/comments`));
    await expect(win.getByRole("button", { name: "Отправить" })).toBeEnabled({ timeout: 30_000 });
    await composer(page).press("Enter");
    expect((await sent).status()).toBe(201);
    await expect(composer(page)).toHaveValue("");
    const last = await prisma.comment.findFirstOrThrow({
      where: { orderId: older.id, text: "не потеряйся" },
      include: { attachments: true, orderLine: true },
    });
    expect(last.attachments).toHaveLength(1);
    expect(last.orderLine?.sortOrder).toBe(1);
    await win.getByTestId("discussion-close").click();
    await commentsButton(page, older.id).click();
    await expect(composer(page)).toHaveValue("");
    await expect(win.getByTestId("photo-draft-strip")).toHaveCount(0);
    expect(await prisma.messageAttachment.count({ where: { orderId: older.id, commentId: null, clientMessageId: null } })).toBe(0);
    expect(baseURL).toBeTruthy();
    await page.context().close();
  });

  test("Esc never throws away a changed comment, inside its field or beside it", async ({ browser }) => {
    const mine = await prisma.comment.create({ data: { orderId: newer.id, userId: creatorId, text: "как было" } });
    const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
    await commentsButton(page, newer.id).click();
    const win = page.getByTestId("discussion-window");
    const bubble = win.locator(`[data-comment-id="${mine.id}"]`);
    await bubble.locator("xpath=..").getByRole("button", { name: "Изменить" }).click();
    const field = win.locator("textarea");
    await field.fill("как стало, но не дописано");
    await field.press("Escape");
    await expect(field).toHaveValue("как стало, но не дописано");
    await win.getByRole("heading").first().click();
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue("как стало, но не дописано");
    // × closes; the change waits.
    await win.getByTestId("discussion-close").click();
    await commentsButton(page, newer.id).click();
    await expect(field).toHaveValue("как стало, но не дописано");
    // An untouched edit is left by Esc as before.
    await field.fill("как было");
    await field.press("Escape");
    await expect(field).toHaveCount(0);
    await expect(win).toBeVisible();
    await page.context().close();
  });

  test("«Ответить» over the window of another order: that one closes, the right one opens, the text waits", async ({
    browser,
    baseURL,
  }) => {
    // Both orders have a row in «Для меня».
    await comment(baseURL!, older.id, "по первому заказу");
    const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
    await commentsButton(page, older.id).click();
    await composer(page).fill("пишу по первому");
    await comment(baseURL!, newer.id, "вопрос по второму");
    await expect(page.getByTestId("discussion-notice")).toContainText("вопрос по второму", { timeout: 40_000 });
    await page.getByTestId("discussion-notice-reply").click();
    await expect(page).toHaveURL(new RegExp(`/admin/inbox\\?.*order=${newer.id}`));
    await expect(page.getByTestId("discussion-window")).toHaveCount(0);
    await expect(page.getByTestId("comment-panel")).toContainText("вопрос по второму");
    await composer(page).fill("пишу по второму");
    // The row that is already open starts nothing over.
    await page.locator(`[data-inbox-row="me:${newer.id}"]`).click();
    await expect(composer(page)).toHaveValue("пишу по второму");
    // Another row and back.
    await page.goto(`/admin/inbox?order=${newer.id}`);
    await composer(page).fill("снова по второму");
    await page.locator(`[data-inbox-row="me:${older.id}"]`).click();
    await expect(page.getByTestId("comment-panel")).toContainText(shown(older.orderNumber));
    await expect(composer(page)).toHaveValue("");
    await composer(page).fill("по первому");
    await page.locator(`[data-inbox-row="me:${newer.id}"]`).click();
    await expect(composer(page)).toHaveValue("снова по второму");
    await page.locator(`[data-inbox-row="me:${older.id}"]`).click();
    await expect(composer(page)).toHaveValue("по первому");
    await page.context().close();
  });

  test("a notice for another order inside «Входящие» and a narrower window keep the text", async ({ browser, baseURL }) => {
    await comment(baseURL!, older.id, "по первому заказу");
    const page = await open(browser, creatorId, `/admin/inbox?order=${older.id}`, { width: 1100, height: 800 });
    await composer(page).fill("половина ответа");
    // Below 1024 px the panel becomes a window, above it a column again.
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(page.getByTestId("discussion-window")).toBeVisible();
    await expect(composer(page)).toHaveValue("половина ответа");
    await page.setViewportSize({ width: 1100, height: 800 });
    await expect(page.getByTestId("discussion-window")).toHaveCount(0);
    await expect(composer(page)).toHaveValue("половина ответа");

    // 1100 px, a conversation open in the page: the notice is on the screen.
    await comment(baseURL!, newer.id, "видно на планшете");
    await expect(page.getByTestId("discussion-notice")).toContainText("видно на планшете", { timeout: 40_000 });
    // …and off the field somebody is typing in.
    const [card, field] = [await page.getByTestId("discussion-notice").boundingBox(), await composer(page).boundingBox()];
    expect(card!.y + card!.height).toBeLessThanOrEqual(field!.y);
    await page.getByTestId("discussion-notice-reply").click();
    await expect(page.getByTestId("comment-panel")).toContainText("видно на планшете");
    await expect(composer(page)).toHaveValue("");
    await page.locator(`[data-inbox-row="me:${older.id}"]`).click();
    await expect(composer(page)).toHaveValue("половина ответа");
    await page.context().close();
  });

  test("a conversation left open reads nothing until somebody looks at it", async ({ browser, baseURL }) => {
    const page = await open(browser, creatorId, "/admin/clients");
    // Another window is in front: the page is visible, but not looked at.
    await page.addInitScript(() => {
      const w = window as unknown as { __away: boolean };
      w.__away = true;
      document.hasFocus = () => !w.__away;
    });
    await prisma.commentRead.deleteMany({ where: { orderId: older.id, userId: creatorId } });
    await comment(baseURL!, older.id, "пока меня нет");
    await page.goto(`/admin/inbox?order=${older.id}`);
    await expect(page.getByTestId("comment-panel")).toContainText("пока меня нет");
    // More than one background load later.
    await page.waitForTimeout(7_000);
    expect(await prisma.commentRead.count({ where: { orderId: older.id, userId: creatorId } })).toBe(0);
    await expect(page.locator(`[data-inbox-row="me:${older.id}"]`)).toHaveAttribute("data-unread", "true");
    await page.evaluate(() => ((window as unknown as { __away: boolean }).__away = false));
    await page.mouse.move(400, 400);
    await expect(page.locator(`[data-inbox-row="me:${older.id}"]`)).not.toHaveAttribute("data-unread", "true");
    expect(await prisma.commentRead.count({ where: { orderId: older.id, userId: creatorId } })).toBe(1);
    await page.context().close();
  });

  test("phone: a full-screen window holds the notice (and its sound) back until it is closed", async ({ browser, baseURL }) => {
    const page = await open(browser, creatorId, "/admin/clients", { width: 375, height: 812 });
    await page.addInitScript(() => {
      const w = window as unknown as { __rings: number };
      w.__rings = 0;
      window.AudioContext = new Proxy(window.AudioContext, {
        construct(Target) {
          const ctx = new Target();
          const make = ctx.createGain.bind(ctx);
          let gains = 0;
          // One ring makes two gains.
          ctx.createGain = () => {
            gains += 1;
            w.__rings = Math.ceil(gains / 2);
            return make();
          };
          return ctx;
        },
      });
    });
    const rings = () => page.evaluate(() => (window as unknown as { __rings: number }).__rings);
    await page.goto(`/admin/inbox?order=${older.id}`);
    await expect(composer(page)).toBeVisible();
    await page.waitForTimeout(3_000);
    await comment(baseURL!, newer.id, "подождёт");
    const heard = page.waitForResponse(
      async (r) => r.url().includes("/api/inbox/counts") && (await r.text()).includes("подождёт"),
      { timeout: 40_000 },
    );
    await heard;
    await page.waitForTimeout(500);
    await expect(page.getByTestId("discussion-notice")).toHaveCount(0);
    expect(await rings()).toBe(0);
    await page.getByTestId("discussion-close").click();
    await expect(page.getByTestId("discussion-notice")).toContainText("подождёт");
    expect(await rings()).toBe(1);
    await page.context().close();
  });

  // ── the window and the browser's history ──

  test("a page change and «Back» close the window; on a phone «Back» closes only the window", async ({ browser }) => {
    const page = await open(browser, creatorId, "/admin/clients");
    await page.waitForFunction(() => document.body.classList.contains("hydrated"));
    await page.locator('nav a[href="/admin/orders"]').first().click();
    await expect(page).toHaveURL(/\/admin\/orders/);
    await page.getByPlaceholder("Поиск по телефону или номеру заказа").fill(digits);
    await expect(page.locator("tr[data-order-id]")).toHaveCount(2, { timeout: 60_000 });
    await commentsButton(page, older.id).click();
    await expect(page.getByTestId("discussion-window")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/clients/);
    await expect(page.getByTestId("discussion-window")).toHaveCount(0);
    await page.context().close();

    const phone = await open(browser, creatorId, `/admin/orders?q=${digits}`, { width: 375, height: 812 });
    const card = phone.locator(`li[data-order-id="${older.id}"]`).getByRole("button", { name: /Внутренние комментарии/ });
    await expect(card).toBeVisible({ timeout: 60_000 });
    await card.scrollIntoViewIfNeeded();
    const y = await phone.evaluate(() => window.scrollY);
    const url = phone.url();
    const win = phone.getByTestId("discussion-window");
    await card.click();
    await composer(phone).fill("с телефона");
    await phone.goBack();
    await expect(win).toHaveCount(0);
    expect(phone.url()).toBe(url);
    await expect(phone.locator("li[data-order-id]")).toHaveCount(2);
    expect(Math.abs((await phone.evaluate(() => window.scrollY)) - y)).toBeLessThan(5);
    await card.click();
    await expect(composer(phone)).toHaveValue("с телефона");
    // × leaves no dead step behind: the next «Back» leaves the page.
    await win.getByTestId("discussion-close").click();
    await expect(win).toHaveCount(0);
    expect(phone.url()).toBe(url);
    expect(await phone.evaluate(() => Boolean((window.history.state as Record<string, unknown> | null)?.anviDiscussion))).toBe(false);
    await phone.context().close();
  });

  test("something typed on the page: «Ответить» opens over it", async ({ browser, baseURL }) => {
    const page = await open(browser, creatorId, "/admin/clients");
    await page.getByRole("button", { name: /Новый клиент|Добавить клиента/ }).first().click();
    const dialog = page.getByRole("dialog");
    const field = dialog.locator("input[type=text], input:not([type])").first();
    await field.fill("Новая фирма SRL");
    await page.waitForTimeout(4_000);
    await comment(baseURL!, older.id, "поверх формы");
    await expect(page.getByTestId("discussion-notice")).toBeVisible({ timeout: 40_000 });
    await page.getByTestId("discussion-notice-reply").click();
    const win = page.getByTestId("discussion-window");
    await expect(win).toContainText("поверх формы");
    expect(new URL(page.url()).pathname).toBe("/admin/clients");
    // Esc is for the window, not for the form under it.
    await composer(page).press("Escape");
    await expect(win).toHaveCount(0);
    await expect(field).toHaveValue("Новая фирма SRL");
    await page.context().close();
  });

  test("another user signed in without a reload does not get the unsent text", async ({ browser }) => {
    const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
    await commentsButton(page, older.id).click();
    await composer(page).fill("только моё");
    await page.getByTestId("discussion-close").click();
    // The session ends and another one starts in the same page (no reload in between).
    await page.locator('nav a[href="/admin/clients"]').first().click();
    await expect(page).toHaveURL(/\/admin\/clients/);
    const base = test.info().project.use.baseURL!;
    await page.context().addCookies([{ name: "admin_session", value: await session(coworkerId), url: base }]);
    await page.evaluate(() => (window as unknown as { next: { router: { refresh: () => void } } }).next.router.refresh());
    await expect(page.locator("header")).toContainText("Ольга Тест", { timeout: 30_000 });
    await page.locator('nav a[href="/admin/orders"]').first().click();
    await commentsButton(page, older.id).click();
    await expect(page.getByTestId("comment-panel")).toBeVisible();
    await expect(composer(page)).toHaveValue("");
    await page.context().close();
  });

  // ── the window over a form ──

  /** The shell's poll now, not in 20 s. */
  const pollNow = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event("focus")));
  const readAll = (page: Page) =>
    page.request.post("/api/orders/mark-all-read", { data: { before: new Date(Date.now() + 60_000).toISOString() } });
  const send = (page: Page) => page.getByTestId("comment-panel").getByRole("button", { name: "Отправить" });
  const posted = (page: Page, orderId: string) =>
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(`/orders/${orderId}/comments`));

  /** «Клиенты» with a half-filled form and the window of `older` over it. */
  async function windowOverForm(page: Page, baseURL: string, text: string) {
    await page.getByRole("button", { name: /Новый клиент|Добавить клиента/ }).first().click();
    const field = page.getByRole("dialog").locator("input[type=text], input:not([type])").first();
    await field.fill("Новая фирма SRL");
    await page.waitForTimeout(3_000);
    await comment(baseURL, older.id, text);
    await pollNow(page);
    await page.getByTestId("discussion-notice-reply").click();
    const win = page.getByTestId("discussion-window");
    await expect(win).toContainText(text);
    return { field, win };
  }

  test("over a form: after «Отправить» and a click beside Esc closes the window only; layers above it go first", async ({
    browser,
    baseURL,
  }) => {
    const page = await open(browser, creatorId, "/admin/clients");
    const { field, win } = await windowOverForm(page, baseURL!, "esc поверх формы");
    // Sent by the mouse: the caret is back in the field.
    await composer(page).fill("отправлено мышью");
    await win.getByTestId("attach-photo-input").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
    await expect(send(page)).toBeEnabled();
    const sent = posted(page, older.id);
    await send(page).click();
    expect((await sent).status()).toBe(201);
    await expect(composer(page)).toHaveValue("");
    await expect(composer(page)).toBeFocused();

    // A photo, a menu, the list of readers: each takes its own Esc.
    await win.getByRole("button", { name: "Открыть фото" }).last().click();
    await expect(page.getByTestId("photo-viewer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("photo-viewer")).toHaveCount(0);
    await win.getByTestId("thread-row").getByRole("combobox").click();
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await win.getByTestId("read-receipt").last().click();
    await expect(page.getByTestId("read-receipt-popover")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("read-receipt-popover")).toHaveCount(0);
    await expect(win).toBeVisible();

    // A changed comment is not dropped, wherever the focus is.
    const bubble = win.locator("[data-comment-id]", { hasText: "отправлено мышью" });
    await bubble.locator("xpath=..").getByRole("button", { name: "Изменить" }).click();
    await win.locator("textarea").fill("почти");
    await page.mouse.click(20, 500);
    await page.keyboard.press("Escape");
    await expect(win.locator("textarea")).toHaveValue("почти");
    await win.getByRole("button", { name: "Отмена" }).click();

    // The focus is nowhere: the window closes, the form does not.
    await page.mouse.click(20, 500);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(win).toHaveCount(0);
    await expect(field).toHaveValue("Новая фирма SRL");
    // Now it is the form's turn.
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
    await page.context().close();
  });

  test("over a form Tab stays in the window, and reaches a notice beside it", async ({ browser, baseURL }) => {
    const page = await open(browser, creatorId, "/admin/clients");
    await expect(page.getByTestId("discussion-notice-live")).toBeEmpty();
    const { win } = await windowOverForm(page, baseURL!, "tab поверх формы");
    await composer(page).focus();
    const where = () =>
      page.evaluate(() => {
        const el = document.activeElement;
        if (el?.closest('[data-testid="discussion-window"]')) return el.hasAttribute("data-discussion-composer") ? "composer" : "window";
        return el?.closest('[data-testid="discussion-notice"]') ? "notice" : "outside";
      });
    const round = async (key: string) => {
      const seen: string[] = [];
      for (let i = 0; i < 80; i++) {
        await page.keyboard.press(key);
        seen.push(await where());
        if (seen[i] === "composer") break;
      }
      return seen;
    };
    for (const key of ["Tab", "Shift+Tab"]) {
      const seen = await round(key);
      expect(seen.at(-1)).toBe("composer");
      expect(seen.length).toBeGreaterThan(3);
      expect(seen).not.toContain("outside");
    }
    await comment(baseURL!, newer.id, "сбоку от окна");
    await pollNow(page);
    await expect(page.getByTestId("discussion-notice")).toContainText("сбоку от окна");
    await expect(page.getByTestId("discussion-notice-live")).toContainText("сбоку от окна");
    await composer(page).focus();
    const seen = await round("Tab");
    expect(seen).toContain("notice");
    expect(seen).not.toContain("outside");
    await expect(win).toBeVisible();
    await page.context().close();
  });

  test("the window closes over a form: the caret is back in its field, never on ×", async ({
    browser,
    baseURL,
  }) => {
    const page = await open(browser, creatorId, "/admin/clients");
    const { field, win } = await windowOverForm(page, baseURL!, "вернуться в поле");
    await page.keyboard.press("Escape");
    await expect(win).toHaveCount(0);
    await expect(field).toBeFocused();

    // No field had the focus: Enter meant for nobody must not press the form's ×.
    await field.evaluate((el: HTMLElement) => el.blur());
    await comment(baseURL!, older.id, "фокуса не было");
    await pollNow(page);
    await page.getByTestId("discussion-notice-reply").click();
    await expect(win).toContainText("фокуса не было");
    await page.keyboard.press("Escape");
    await expect(win).toHaveCount(0);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    await expect(field).toHaveValue("Новая фирма SRL");

    await page.context().close();
  });

  test("a form that closes under the window (its save is done) does not take the caret", async ({ browser, baseURL }) => {
    const page = await open(browser, creatorId, "/admin/clients");
    await page.getByRole("button", { name: /Новый клиент|Добавить клиента/ }).first().click();
    const form = page.getByRole("dialog", { name: "Новый клиент" });
    const win = page.getByTestId("discussion-window");
    await page.waitForTimeout(3_000);
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/admin/clients", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await gate;
      await route.fulfill({ status: 201, json: { id: "00000000-0000-4000-8000-000000000000", kind: "INDIVIDUAL", phone: "+37369000999" } });
    });
    await form.locator("input[type=tel]").first().fill("+37369000999");
    await form.getByRole("button", { name: "Сохранить" }).click();
    await comment(baseURL!, older.id, "пока сохраняется");
    await pollNow(page);
    await page.getByTestId("discussion-notice-reply").click();
    await expect(win).toContainText("пока сохраняется");
    await composer(page).pressSequentially("пишу ");
    release();
    await expect(form).toHaveCount(0);
    await page.waitForTimeout(300);
    await expect(composer(page)).toBeFocused();
    await page.keyboard.type("дальше");
    await expect(composer(page)).toHaveValue("пишу дальше");
    await page.context().close();
  });

  // ── threads ──

  test("one line's thread on screen: a tag on another line rings, stays red, and «Ответить» switches to it", async ({
    browser,
    baseURL,
  }) => {
    const page = await open(browser, creatorId, "/admin/clients");
    await readAll(page);
    await page.goto(`/admin/inbox?tab=me&order=${older.id}&channel=comments&line=${older.lineId}`);
    const activeLine = page.locator('[data-testid="order-context-line"][data-active="true"]');
    const row = page.locator(`[data-inbox-row="me:${older.id}"]`);
    await expect(activeLine).toContainText("Кружка белая");
    await page.waitForTimeout(3_000);
    const had = await forMe(page);
    for (const text of ["про футболку", "и ещё про футболку", "строкой списка"]) {
      await comment(baseURL!, older.id, text, older.line2Id);
      // Loads of the open thread go on; none of them reads the other one.
      await page.waitForTimeout(6_000);
      await pollNow(page);
      await expect(page.getByTestId("discussion-notice")).toContainText(text);
      expect(await forMe(page)).toBe(had + 1);
      await expectNavBadge(page, had + 1);
      await expect(page.getByTestId("comment-panel")).not.toContainText(text);
      // The row that is already open brings the hidden thread too.
      await (text === "строкой списка" ? row : page.getByTestId("discussion-notice-reply")).click();
      await expect(activeLine).toContainText("Футболка");
      await expect(page.getByTestId("comment-panel")).toContainText(text);
      await expect(row).not.toHaveAttribute("data-unread", "true");
      await expectNavBadge(page, had);
      // Back to the first line by hand: the next notice about the second one works again.
      await page.getByTestId("order-context-line").nth(0).click({ position: { x: 200, y: 12 } });
      await expect(activeLine).toContainText("Кружка белая");
      await expect(page).toHaveURL(new RegExp(`line=${older.lineId}`));
    }
    // A message of the thread on screen: no notice.
    await comment(baseURL!, older.id, "про кружку", older.lineId);
    await pollNow(page);
    await expect(page.getByTestId("comment-panel")).toContainText("про кружку");
    await expect(page.getByTestId("discussion-notice")).toHaveCount(0);
    await page.context().close();
  });

  test("a row opens its line with «Новое» above the news; «Весь заказ» when another thread waits too", async ({
    browser,
    baseURL,
  }) => {
    const page = await open(browser, creatorId, "/admin/clients");
    await comment(baseURL!, older.id, "старое про кружку", older.lineId);
    await readAll(page);
    await comment(baseURL!, older.id, "новое про кружку", older.lineId);
    const row = page.locator(`[data-inbox-row="me:${older.id}"]`);
    const activeLine = page.locator('[data-testid="order-context-line"][data-active="true"]');
    const panel = page.getByTestId("comment-panel");
    await page.goto("/admin/inbox");
    await row.click();
    await expect(activeLine).toContainText("Кружка белая");
    await expect(panel.getByTestId("new-messages-divider")).toBeVisible();
    // The very panel that was opened, not a second one.
    await panel.evaluate((el) => el.setAttribute("data-same", "1"));
    await page.waitForTimeout(1_500);
    await expect(panel).toHaveAttribute("data-same", "1");
    await expect(panel.getByTestId("new-messages-divider")).toBeVisible();
    await expect(row).not.toHaveAttribute("data-unread", "true");

    // Nobody has the order open while both come.
    await page.goto("/admin/clients");
    await comment(baseURL!, older.id, "ждёт про футболку", older.line2Id);
    await comment(baseURL!, older.id, "ждёт про кружку", older.lineId);
    await page.goto("/admin/inbox");
    await expect(row).toContainText("ждёт про кружку");
    await row.click();
    await expect(panel).toContainText("ждёт про футболку");
    await expect(panel).toContainText("ждёт про кружку");
    await expect(activeLine).toHaveCount(0);
    await expect(row).not.toHaveAttribute("data-unread", "true");
    await page.context().close();
  });

  // ── typing while something is on its way ──

  test("new messages come during an edit; what is typed after Enter stays, in the edit and in a new message", async ({
    browser,
    baseURL,
  }) => {
    const mine = await prisma.comment.create({ data: { orderId: newer.id, userId: creatorId, text: "первая версия" } });
    const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
    await commentsButton(page, newer.id).click();
    const win = page.getByTestId("discussion-window");
    await win.locator(`[data-comment-id="${mine.id}"]`).locator("xpath=..").getByRole("button", { name: "Изменить" }).click();
    const edit = win.locator("textarea");
    await edit.fill("вторая");
    await comment(baseURL!, newer.id, "пришло во время правки");
    await expect(win).toContainText("пришло во время правки", { timeout: 12_000 });
    await expect(edit).toHaveValue("вторая");

    // The answers of the server are held until the text is typed on.
    let release = () => {};
    const held = async () => {
      let go = () => {};
      const gate = new Promise<void>((r) => (go = r));
      release = go;
      await page.route(/\/api\/orders\/[^/]+\/comments(\/[^/?]+)?$/, async (route) => {
        if (route.request().method() === "GET") return route.fallback();
        const res = await route.fetch();
        await gate;
        await route.fulfill({ response: res });
      });
    };
    await held();
    await edit.press("Enter");
    await edit.pressSequentially(" и третья");
    release();
    await expect(win.getByRole("button", { name: "Сохранить" })).toBeEnabled();
    await expect(edit).toHaveValue("вторая и третья");
    expect((await prisma.comment.findUniqueOrThrow({ where: { id: mine.id } })).text).toBe("вторая");
    await edit.press("Enter");
    await expect(edit).toHaveCount(0);
    expect((await prisma.comment.findUniqueOrThrow({ where: { id: mine.id } })).text).toBe("вторая и третья");

    await page.unrouteAll({ behavior: "wait" });
    await held();
    // How many times the message was ever on the screen.
    await page.evaluate(() => {
      const w = window as unknown as { __most: number };
      w.__most = 0;
      const count = () => {
        const n = [...document.querySelectorAll("[data-comment-id]")].filter((b) => b.textContent === "Привет").length;
        w.__most = Math.max(w.__most, n);
      };
      new MutationObserver(count).observe(document.body, { childList: true, subtree: true });
    });
    await composer(page).fill("Привет");
    await composer(page).press("Enter");
    await composer(page).pressSequentially("как дела");
    // A load brings the message before the answer to «Отправить» does.
    await expect(win.locator("[data-comment-id]", { hasText: "Привет" })).toHaveCount(1, { timeout: 12_000 });
    release();
    await expect(composer(page)).toHaveValue("как дела");
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __most: number }).__most)).toBe(1);
    await page.context().close();
  });

  for (const chat of ["comments", "client"] as const) {
    test(`${chat}: what is typed during a send is the next message; a refused one comes back before it, also with the window closed`, async ({
      browser,
    }) => {
      const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
      const button =
        chat === "comments"
          ? commentsButton(page, newer.id)
          : page.locator(`tr[data-order-id="${newer.id}"]`).getByRole("button", { name: "Чат с клиентом" });
      const count = (text: string) =>
        chat === "comments"
          ? prisma.comment.count({ where: { orderId: newer.id, text } })
          : prisma.clientMessage.count({ where: { orderId: newer.id, text } });
      const win = page.getByTestId("discussion-window");
      let answer = () => {};
      let posts = 0;
      const hold = async (refuse: boolean) => {
        await page.unrouteAll({ behavior: "wait" });
        const gate = new Promise<void>((r) => (answer = r));
        await page.route(/\/api\/orders\/[^/]+\/(comments|messages)$/, async (route) => {
          if (route.request().method() !== "POST") return route.fallback();
          posts += 1;
          const res = refuse ? null : await route.fetch();
          await gate;
          await (res ? route.fulfill({ response: res }) : route.fulfill({ status: 500, json: { error: "x" } }));
        });
      };
      await button.click();
      for (const [sent, typed] of [
        ["ок", "около пяти"],
        ["да", "Когда"],
      ]) {
        await hold(false);
        await composer(page).fill(sent);
        posts = 0;
        await composer(page).press("Enter");
        await composer(page).press("Enter");
        await composer(page).fill(typed);
        const done = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(newer.id));
        answer();
        await done;
        await page.waitForTimeout(300);
        await expect(composer(page)).toHaveValue(typed);
        expect(posts).toBe(1);
        expect(await count(sent)).toBe(1);
      }

      await hold(true);
      await composer(page).fill("не ушло");
      await composer(page).press("Enter");
      await composer(page).fill("а это потом");
      await win.getByTestId("discussion-close").click();
      await expect(win).toHaveCount(0);
      answer();
      await page.waitForTimeout(500);
      await button.click();
      await expect(composer(page)).toHaveValue("не ушло а это потом");
      expect(await count("не ушло")).toBe(0);
      await page.context().close();
    });
  }

  test("a deleted comment, a deleted line, a text too long: said clearly, the text stays", async ({ browser }) => {
    const answered = await prisma.comment.create({
      data: { orderId: newer.id, userId: creatorId, text: "спросить", orderLineId: newer.lineId },
    });
    const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
    await commentsButton(page, newer.id).click();
    const win = page.getByTestId("discussion-window");
    await win.locator(`[data-comment-id="${answered.id}"]`).locator("xpath=..").getByRole("button", { name: "Ответить" }).click();
    await composer(page).fill("ответ не пропадёт");
    // Deleted between two loads: the server refuses, the panel says why.
    await page.waitForResponse((r) => r.url().includes(`/orders/${newer.id}/comments?`));
    await prisma.comment.delete({ where: { id: answered.id } });
    const refused = posted(page, newer.id);
    await composer(page).press("Enter");
    expect((await refused).status()).toBe(400);
    await expect(win.getByRole("alert")).toContainText("Текст сохранён");
    await expect(composer(page)).toHaveValue("ответ не пропадёт");
    await expect(win.getByText("Ответ · Анна Тест")).toHaveCount(0);
    await expect(win.getByTestId("thread-composer-row")).toContainText("Кружка белая");

    await composer(page).fill("ы".repeat(1_001));
    await expect(win.getByTestId("send-blocked-hint")).toContainText("1001 из 1000");
    await expect(send(page)).toBeDisabled();
    await composer(page).fill("ответ не пропадёт");
    // The line goes too: the message is for the whole order.
    await prisma.orderLine.delete({ where: { id: newer.lineId } });
    await expect(win.getByTestId("thread-composer-row")).toContainText("Весь заказ", { timeout: 12_000 });
    const sent = posted(page, newer.id);
    await composer(page).press("Enter");
    expect((await sent).status()).toBe(201);
    expect(await prisma.comment.findFirst({ where: { orderId: newer.id, text: "ответ не пропадёт" } })).toMatchObject({ orderLineId: null });
    await page.context().close();
  });

  test("a logout that fails keeps the page and the unsent text", async ({ browser }) => {
    const page = await open(browser, creatorId, `/admin/orders?q=${digits}`);
    await commentsButton(page, older.id).click();
    await composer(page).fill("ещё не отправлено");
    await page.getByTestId("discussion-close").click();
    await page.route("**/api/auth/logout", (route) => route.fulfill({ status: 500, body: "{}" }));
    await page.locator('header button[title="Выйти"]').click();
    await expect(page.locator("[data-sonner-toast]")).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/orders/);
    await commentsButton(page, older.id).click();
    await expect(composer(page)).toHaveValue("ещё не отправлено");
    await page.context().close();
  });

  // ── phone: × and «Back» ──

  test("phone: a double press on × goes back once; turned sideways, × leaves nothing for «Back» to reopen", async ({
    browser,
    baseURL,
  }) => {
    await comment(baseURL!, older.id, "есть строка во «Входящих»");
    const page = await open(browser, creatorId, "/admin/clients", { width: 390, height: 844 });
    await page.goto(`/admin/orders?q=${digits}`);
    const win = page.getByTestId("discussion-window");
    const card = page.locator(`li[data-order-id="${older.id}"]`).getByRole("button", { name: /Внутренние комментарии/ });
    await card.click();
    await expect(composer(page)).toBeVisible();
    await win.getByTestId("discussion-close").evaluate((el: HTMLElement) => {
      el.click();
      el.click();
    });
    await expect(win).toHaveCount(0);
    await page.waitForTimeout(1_000);
    await expect(page).toHaveURL(/\/admin\/orders/);

    await page.goto("/admin/inbox");
    await page.locator(`[data-inbox-row="me:${older.id}"]`).click();
    await expect(composer(page)).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(composer(page)).toBeVisible();
    await win.getByTestId("discussion-close").click();
    await expect(win).toHaveCount(0);
    await page.goBack();
    await page.waitForTimeout(1_000);
    await expect(win).toHaveCount(0);
    await page.context().close();
  });
});
