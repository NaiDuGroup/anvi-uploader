/**
 * E2E: admin orders list filters («Создал», «Клиент / дилер», «Ещё фильтры»),
 * active chips, «Сбросить всё», a shared URL and the ЦЕХ panel.
 *
 * Seeds five orders in the LOCAL database (refuses any other DATABASE_URL)
 * whose phones share a unique digit run; every page is opened with that run in
 * the search box (`?q=`), so the list and the ЦЕХ panel only ever show the
 * fixtures and the expected counts do not depend on the rest of the data.
 * The last test covers the order-number pin (board / invoice links with saved
 * filters) and the «скрыты фильтрами — показать» hint.
 * Removes the fixtures afterwards. Needs the e2e users (`prisma/seed-test-users.ts`).
 *
 *   #  creator      client   line              paid  workshop (ЦЕХ)              price
 *   1  admin        dealer   paper_print       no    —                           —
 *   2  admin        —        notebook          yes   —                           100
 *   3  superadmin   dealer   paper_print       yes   —                           —
 *   4  superadmin   —        uv_print transfer no    SENT_TO_WORKSHOP (UV-DTF)   100
 *   5  admin        dealer   uv_print          no    WORKSHOP_PRINTING           —
 *
 * #2 and #4 are priced: a staff goods order without a price is «Без цены» too.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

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

const ADMIN = { name: "e2e-admin@anvi.test", password: "testpass123" };
const SUPERADMIN_NAME = "e2e-superadmin@anvi.test";

async function loginAs(page: Page, user: { name: string; password: string }) {
  await page.context().clearCookies();
  // Russian UI (labels below are the ru ones).
  await page.addInitScript(() => localStorage.setItem("print-upload-lang", "ru"));
  await page.goto("/admin/login", { waitUntil: "load", timeout: 90_000 });
  await page
    .waitForFunction(() => document.body.classList.contains("hydrated"), { timeout: 60_000, polling: 500 })
    .catch(() => page.evaluate(() => document.body.classList.add("hydrated")));
  await page.getByTestId("login-staff-toggle").click();
  await page.getByTestId("admin-login-name").fill(user.name);
  await page.getByTestId("admin-login-password").fill(user.password);
  await page.getByTestId("admin-login-submit").click();
  await expect(page).not.toHaveURL(/\/admin\/login/, { timeout: 20_000 });
}

/** «Все заказы (N)» and «Цех (N)» headers (desktop layout, ЦЕХ panel open). */
async function expectCounts(page: Page, list: number, workshop: number) {
  await expect(page.locator("h2", { hasText: "Все заказы" })).toContainText(`(${list})`, { timeout: 75_000 });
  await expect(page.locator("h2", { hasText: /^Цех/ })).toContainText(`(${workshop})`, { timeout: 30_000 });
}

/** Opens a filter menu and clicks the option whose label matches. */
async function pick(page: Page, menuTestId: string, option: string | RegExp) {
  await page.getByTestId(menuTestId).click();
  await page.getByRole("option", { name: option }).first().click();
}

async function closeMenu(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

function chip(page: Page, text: string | RegExp) {
  return page.getByTestId("admin-filter-chips").locator("span.rounded-full", { hasText: text });
}

test.describe("admin orders filters", () => {
  test.skip(!isLocalDb, "local database only");
  test.setTimeout(180_000);

  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  const orderIds: string[] = [];
  const orderNumbers: number[] = [];
  let createdDealerId = "";
  let superadminId = "";
  /** Unique digit run in every fixture phone, typed into the search. */
  let run = "";

  test.beforeAll(async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { name: ADMIN.name } });
    const superadmin = await prisma.user.findFirstOrThrow({ where: { name: SUPERADMIN_NAME } });
    superadminId = superadmin.id;

    // A dealer client: an existing one (already in the 60 s dealer-ids cache) or a new one.
    let dealer = await prisma.studioCustomer.findFirst({ where: { isDealer: true }, select: { id: true } });
    if (!dealer) {
      dealer = await prisma.studioCustomer.create({
        data: { kind: "company", companyName: "E2E фильтры дилер", isDealer: true },
        select: { id: true },
      });
      createdDealerId = dealer.id;
    }

    for (let attempt = 0; ; attempt++) {
      run = `9${Math.floor(100000 + Math.random() * 900000)}`;
      const clash = await prisma.order.count({ where: { phone: { contains: run } } });
      if (clash === 0) break;
      if (attempt > 20) throw new Error("no free phone digit run");
    }

    const rows: Array<{
      creator: string;
      clientId: string | null;
      productType: string;
      uvLineData?: object;
      isPaid: boolean;
      status: string;
      isWorkshop: boolean;
      sentToWorkshopBy?: string;
      price?: number;
    }> = [
      { creator: admin.id, clientId: dealer.id, productType: "paper_print", isPaid: false, status: "NEW", isWorkshop: false },
      { creator: admin.id, clientId: null, productType: "notebook", isPaid: true, status: "NEW", isWorkshop: false, price: 100 },
      { creator: superadmin.id, clientId: dealer.id, productType: "paper_print", isPaid: true, status: "NEW", isWorkshop: false },
      {
        creator: superadmin.id,
        clientId: null,
        productType: "uv_print",
        uvLineData: { technique: "transfer" },
        isPaid: false,
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
        sentToWorkshopBy: admin.id,
        price: 100,
      },
      {
        creator: admin.id,
        clientId: dealer.id,
        productType: "uv_print",
        uvLineData: { technique: "direct" },
        isPaid: false,
        status: "WORKSHOP_PRINTING",
        isWorkshop: true,
        sentToWorkshopBy: superadmin.id,
      },
    ];
    for (const [i, r] of rows.entries()) {
      const order = await prisma.order.create({
        data: {
          phone: `+373${run}${i}`,
          clientName: `E2E фильтры ${run}-${i + 1}`,
          productType: r.productType,
          status: r.status,
          isWorkshop: r.isWorkshop,
          isPaid: r.isPaid,
          price: r.price ?? null,
          createdBy: r.creator,
          clientId: r.clientId,
          sentToWorkshopBy: r.sentToWorkshopBy ?? null,
          publicToken: `e2e-filters-${run}-${i}-${Math.random().toString(36).slice(2)}`,
          expiresAt: new Date(Date.now() + 7 * 86_400_000),
        },
      });
      orderIds.push(order.id);
      orderNumbers.push(order.orderNumber);
      await prisma.orderLine.create({
        data: { orderId: order.id, sortOrder: 0, productType: r.productType, uvLineData: r.uvLineData },
      });
    }
  });

  test.afterAll(async () => {
    for (const id of orderIds) {
      await prisma.order
        .delete({ where: { id } })
        .catch(() => prisma.order.update({ where: { id }, data: { deletedAt: new Date() } }))
        .catch(() => {});
    }
    if (createdDealerId) await prisma.studioCustomer.delete({ where: { id: createdDealerId } }).catch(() => {});
    await prisma.$disconnect();
  });

  test("creator, dealer, type and payment filters narrow the list and the ЦЕХ panel; chips and reset", async ({
    page,
  }) => {
    await loginAs(page, ADMIN);
    await page.goto(`/admin/orders?q=${run}`);
    await expectCounts(page, 5, 2);

    // «Создал» = Мои → #1 #2 #5 (ЦЕХ: #5).
    await pick(page, "admin-filter-created-by", "Мои заказы");
    await expect(chip(page, "Кто создал")).toBeVisible();
    await expect(page).toHaveURL(/createdBy=mine/);
    await expectCounts(page, 3, 1);

    // «Создал» = a staff user → #3 #4 (ЦЕХ: #4). The creators list is cached for
    // 5 minutes server-side; when that user is not in it yet, set it by link.
    await page.getByTestId("admin-filter-created-by").click();
    await page.keyboard.type("e2e-superadmin");
    const staffOption = page.getByRole("option", { name: SUPERADMIN_NAME });
    if (await staffOption.isVisible().catch(() => false)) {
      await staffOption.click();
    } else {
      await closeMenu(page);
      await page.goto(`/admin/orders?q=${run}&createdBy=${superadminId}`);
    }
    await expect(page).toHaveURL(new RegExp(`createdBy=${superadminId}`));
    await expect(chip(page, SUPERADMIN_NAME)).toBeVisible({ timeout: 30_000 });
    await expectCounts(page, 2, 1);

    // Back to all creators via the chip ×.
    await chip(page, "Кто создал").getByRole("button").click();
    await expect(page).not.toHaveURL(/createdBy=/);
    await expectCounts(page, 5, 2);

    // «Клиент / дилер» = Все дилеры → #1 #3 #5 (ЦЕХ: #5).
    await pick(page, "admin-filter-client", "Все дилеры");
    await expect(page).toHaveURL(/client=dealers/);
    // A brand-new dealer reaches the dealer-ids cache within 60 s.
    await expectCounts(page, 3, 1);

    // «Ещё фильтры»: Оплата = Не оплачен → #1 #5 (ЦЕХ: #5); badge shows 1.
    await page.getByTestId("admin-filter-more").click();
    await expect(page.getByTestId("admin-filter-more-panel")).toBeVisible();
    await pick(page, "admin-filter-paid", "Не оплачен");
    await expect(page.getByTestId("admin-filter-more")).toContainText("1");
    await expect(page).toHaveURL(/paid=unpaid/);
    await expectCounts(page, 2, 1);

    // Removing the dealer chip keeps «Не оплачен» → #1 #4 #5 (ЦЕХ: #4 #5).
    await chip(page, "Клиент / дилер").getByRole("button").click();
    await expect(page).not.toHaveURL(/client=/);
    await expectCounts(page, 3, 2);

    // Тип продукции (multi-select, menu stays open): UV-DTF → #4; + Блокнот → #4 (#2 is paid).
    await page.getByTestId("admin-filter-type").click();
    await page.getByRole("option", { name: /UV-DTF/ }).click();
    await expect(page.getByRole("option", { name: /UV-DTF/ })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("option", { name: "Блокнот" }).click();
    await expect(page.getByRole("option", { name: "Блокнот" })).toHaveAttribute("aria-selected", "true");
    await closeMenu(page);
    await expect(page).toHaveURL(/types=/);
    // Badge: payment + type (all picked types count as one filter).
    await expect(page.getByTestId("admin-filter-more")).toContainText("2");
    await expectCounts(page, 1, 1);

    // Payment chip off → both types: #2 #4 (ЦЕХ: #4).
    await chip(page, "Оплата").getByRole("button").click();
    await expectCounts(page, 2, 1);

    // «Сбросить всё» clears every filter (the search stays) and the URL keys.
    await page.getByTestId("admin-filter-reset-all").click();
    await expect(page.getByTestId("admin-filter-chips")).toHaveCount(0);
    await expect(page).not.toHaveURL(/types=|paid=|client=|createdBy=/);
    await expectCounts(page, 5, 2);
  });

  test("a shared link restores the filters, chips and counts", async ({ page }) => {
    await loginAs(page, ADMIN);
    // UV print (not UV-DTF) + unpaid + dealers → #5 only, in the ЦЕХ panel.
    await page.goto(`/admin/orders?q=${run}&client=dealers&paid=unpaid&types=uv_print`);
    await expect(chip(page, "Все дилеры")).toBeVisible({ timeout: 60_000 });
    await expect(chip(page, "Не оплачен")).toBeVisible();
    await expect(chip(page, "Тип продукции")).toHaveCount(1);
    await expect(page.getByTestId("admin-filter-more")).toContainText("2");
    await expectCounts(page, 1, 1);

    // The same link as UV-DTF instead → #4 is not a dealer order → nothing.
    await page.goto(`/admin/orders?q=${run}&client=dealers&paid=unpaid&types=uv_dtf`);
    await expectCounts(page, 0, 0);

    // A reload keeps what the URL says.
    await page.reload();
    await expect(page).toHaveURL(/types=uv_dtf/);
    await expectCounts(page, 0, 0);

    // The link opened the «Ещё фильтры» row; once closed, a reload of the same URL keeps it closed.
    await expect(page.getByTestId("admin-filter-more-panel")).toBeVisible();
    await page.getByTestId("admin-filter-more").click();
    await expect(page.getByTestId("admin-filter-more-panel")).toHaveCount(0);
    await page.reload();
    await expectCounts(page, 0, 0);
    await expect(page.getByTestId("admin-filter-more")).toContainText("2");
    await expect(page.getByTestId("admin-filter-more-panel")).toHaveCount(0);
  });

  test("«Без цены» works by link together with «Ещё фильтры»; its chip and checkbox", async ({ page }) => {
    await loginAs(page, ADMIN);
    // Dealer orders without a price: #1 #3 #5; unpaid of them: #1 #5. The ЦЕХ panel
    // follows «Оплата» only (#4 #5), as with the other checkbox filters.
    await page.goto(`/admin/orders?q=${run}&noPrice=1&paid=unpaid`);
    await expect(chip(page, "Без цены")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("admin-filter-no-price")).toBeChecked();
    await expect(page.getByTestId("admin-filter-more")).toContainText("1");
    await expectCounts(page, 2, 2);

    await chip(page, "Оплата").getByRole("button").click();
    await expect(page).toHaveURL(/noPrice=1/);
    await expectCounts(page, 3, 2);

    await page.getByTestId("admin-filter-reset-all").click();
    await expect(page).not.toHaveURL(/noPrice=/);
    await expect(page.getByTestId("admin-filter-no-price")).not.toBeChecked();
    await expectCounts(page, 5, 2);
  });

  test("board / invoice link with saved filters shows the order; «скрыты фильтрами — показать»", async ({ page }) => {
    await loginAs(page, ADMIN);
    // Saved filters: created by superadmin + paid → #3 only; the hint counts the other 4.
    await page.goto(`/admin/orders?q=${run}&createdBy=${superadminId}&paid=paid`);
    await expectCounts(page, 1, 0);
    await expect(page.getByTestId("orders-search-hidden-hint")).toContainText(
      "Ещё 4 заказа по этому поиску скрыты фильтрами",
      { timeout: 30_000 },
    );

    // The workshop board's «Открыть в списке заказов» (?q=<number>) for #5 (admin, unpaid, in ЦЕХ):
    // the saved filters stay, the order is still shown — first, with the quiet note — and in the ЦЕХ panel.
    await page.goto(`/admin/orders?q=${orderNumbers[4]}`);
    await expect(chip(page, SUPERADMIN_NAME)).toBeVisible({ timeout: 60_000 });
    await expectCounts(page, 1, 1);
    await expect(page.getByTestId("orders-search-pinned-note")).toContainText(
      `Заказ #${orderNumbers[4]} найден по номеру — фильтры к нему не применяются`,
    );
    await expect(page.getByText(`E2E фильтры ${run}-5`).locator("visible=true").first()).toBeVisible();

    // An invoice line link (?search=<number>) for #2 (admin, notebook, paid).
    await page.goto(`/admin/orders?search=${orderNumbers[1]}`);
    await expectCounts(page, 1, 0);
    await expect(page.getByText(`E2E фильтры ${run}-2`).locator("visible=true").first()).toBeVisible();
    await expect(page.getByTestId("orders-search-pinned-note")).toContainText(`#${orderNumbers[1]}`);

    // Back to the phone search: «показать» clears the filters (chips + URL), keeps the search.
    await page.goto(`/admin/orders?q=${run}`);
    await expectCounts(page, 1, 0);
    await page.getByTestId("orders-search-hidden-show").click();
    await expect(page.getByTestId("admin-filter-chips")).toHaveCount(0);
    await expect(page).not.toHaveURL(/createdBy=|paid=/);
    await expect(page).toHaveURL(new RegExp(`q=${run}`));
    await expectCounts(page, 5, 2);
    await expect(page.getByTestId("orders-search-hidden-hint")).toHaveCount(0);

    // A reload keeps the cleared filters.
    await page.reload();
    await expectCounts(page, 5, 2);
    await expect(page.getByTestId("admin-filter-chips")).toHaveCount(0);
  });
});
