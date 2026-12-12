import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import {
  baseUrl,
  login,
  TEST_ADMIN,
  TEST_WORKSHOP,
  testUploadKey,
  guestOrderRow,
} from "./helpers";
import { seedOrderWithFiles } from "./orderSeed";
import type { Prisma } from "@prisma/client";

const shouldRun = Boolean(
  process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL,
);

describe.skipIf(!shouldRun)("integration: HTTP API", () => {
  let adminCookie: string;
  let workshopCookie: string;
  let adminUserId: string;

  beforeAll(async () => {
    const a = await login(TEST_ADMIN.name, TEST_ADMIN.password);
    adminCookie = a.cookie;
    const w = await login(TEST_WORKSHOP.name, TEST_WORKSHOP.password);
    workshopCookie = w.cookie;

    const adminUser = await prisma.user.findFirst({
      where: { name: TEST_ADMIN.name },
    });
    if (!adminUser) throw new Error("Test admin user missing — run prisma/seed-test-users");
    adminUserId = adminUser.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("GET /api/orders without session returns 401", async () => {
    const res = await fetch(`${baseUrl()}/api/orders`);
    expect(res.status).toBe(401);
  });

  it("POST /api/orders creates order with NEW status", async () => {
    const phone = `+3737${Date.now().toString().slice(-8)}`;
    const res = await fetch(`${baseUrl()}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone,
        notes: "integration test",
        files: [
          {
            fileName: "test.pdf",
            fileUrl: testUploadKey("integration-test-key"),
            copies: 1,
            color: "bw",
            paperType: "A4",
          },
        ],
      }),
    });
    expect(res.status).toBe(201);
    const order = await guestOrderRow(res);
    expect(order.status).toBe("NEW");
    expect(order.isWorkshop).toBe(false);
    expect(order.phone).toBe(phone);

    await prisma.order.delete({ where: { id: order.id } });
  });

  it("GET /api/track/:token returns not_found for unknown token", async () => {
    const res = await fetch(`${baseUrl()}/api/track/${nanoid(21)}`);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error).toBe("not_found");
  });

  it("GET /api/track/:token returns expired for past expiresAt", async () => {
    const token = nanoid(21);
    const order = await seedOrderWithFiles(
      {
        phone: "+37371234567",
        publicToken: token,
        expiresAt: new Date(Date.now() - 86_400_000),
        status: "NEW",
      },
      [
        {
          fileName: "expired.pdf",
          fileUrl: testUploadKey("expired-key"),
          copies: 1,
          color: "bw",
        },
      ],
    );

    const res = await fetch(`${baseUrl()}/api/track/${token}`);
    expect(res.status).toBe(410);
    const body = await res.json();
    expect(body.error).toBe("expired");

    await prisma.order.delete({ where: { id: order.id } });
  });

  it("admin PATCH SENT_TO_WORKSHOP sets isWorkshop and sentToWorkshopBy", async () => {
    const order = await seedOrderWithFiles(
      {
        phone: "+37379998877",
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "NEW",
      },
      [
        {
          fileName: "w.pdf",
          fileUrl: testUploadKey("w-key"),
          copies: 1,
          color: "color",
        },
      ],
    );

    const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
      },
      body: JSON.stringify({ status: "SENT_TO_WORKSHOP" }),
    });
    expect(patch.status).toBe(200);
    const updated = await patch.json();
    expect(updated.status).toBe("SENT_TO_WORKSHOP");
    expect(updated.isWorkshop).toBe(true);
    expect(updated.sentToWorkshopBy).toBe(adminUserId);

    await prisma.order.delete({ where: { id: order.id } });
  });

  it("workshop can PATCH phone (studio-admin parity)", async () => {
    const order = await seedOrderWithFiles(
      {
        phone: "+37371112233",
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
      },
      [
        {
          fileName: "p.pdf",
          fileUrl: testUploadKey("p-key"),
          copies: 1,
          color: "bw",
        },
      ],
    );

    const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: workshopCookie,
      },
      body: JSON.stringify({ phone: "+37379999999" }),
    });
    expect(patch.status).toBe(200);
    const updated = await patch.json();
    expect(updated.phone).toBe("+37379999999");

    await prisma.order.delete({ where: { id: order.id } });
  });

  it("workshop can PATCH allowed status on workshop order", async () => {
    const order = await seedOrderWithFiles(
      {
        phone: "+37374445566",
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
      },
      [
        {
          fileName: "q.pdf",
          fileUrl: testUploadKey("q-key"),
          copies: 1,
          color: "bw",
        },
      ],
    );

    const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: workshopCookie,
      },
      body: JSON.stringify({ status: "WORKSHOP_PRINTING" }),
    });
    expect(patch.status).toBe(200);
    const updated = await patch.json();
    expect(updated.status).toBe("WORKSHOP_PRINTING");

    await prisma.order.delete({ where: { id: order.id } });
  });

  it("admin PATCH IN_PROGRESS clears isWorkshop", async () => {
    const order = await seedOrderWithFiles(
      {
        phone: "+37376667788",
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
      },
      [
        {
          fileName: "r.pdf",
          fileUrl: testUploadKey("r-key"),
          copies: 1,
          color: "bw",
        },
      ],
    );

    const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
      },
      body: JSON.stringify({ status: "IN_PROGRESS" }),
    });
    expect(patch.status).toBe(200);
    const updated = await patch.json();
    expect(updated.isWorkshop).toBe(false);

    await prisma.order.delete({ where: { id: order.id } });
  });

  // ── Workshop sidebar & pagination ────────────────────────────

  describe("GET /api/orders — pagination & workshopOrders", () => {
    const testPhone = `+37399${Date.now().toString().slice(-7)}`;
    const createdIds: string[] = [];

    async function createTestOrder(
      overrides: Partial<{
        status: string;
        isWorkshop: boolean;
        phone: string;
        createdBy: string;
      }> = {},
    ) {
      const order = await seedOrderWithFiles(
        {
          phone: overrides.phone ?? testPhone,
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: overrides.status ?? "NEW",
          isWorkshop: overrides.isWorkshop ?? false,
          createdBy: overrides.createdBy ?? undefined,
        },
        [{ fileName: "t.pdf", fileUrl: testUploadKey("t-key"), copies: 1, color: "bw" }],
      );
      createdIds.push(order.id);
      return order;
    }

    afterAll(async () => {
      if (createdIds.length > 0) {
        await prisma.order.deleteMany({ where: { id: { in: createdIds } } });
      }
    });

    it("response contains pagination metadata", async () => {
      const res = await fetch(`${baseUrl()}/api/orders?limit=15`, {
        headers: { Cookie: adminCookie },
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toHaveProperty("page");
      expect(body).toHaveProperty("totalPages");
      expect(body).toHaveProperty("totalCount");
      expect(typeof body.totalCountCapped).toBe("boolean");
      expect(body).toHaveProperty("orders");
      expect(Array.isArray(body.orders)).toBe(true);
      expect(body.page).toBe(1);
      // A capped count («1000+») is a round lower bound and always has a full page.
      if (body.totalCountCapped) {
        expect(body.totalCount % 1000).toBe(0);
        expect(body.orders.length).toBe(15);
        expect(body.totalPages).toBe(Math.ceil(body.totalCount / 15));
      } else {
        expect(body.totalPages).toBe(body.totalCount > 0 ? Math.ceil(body.totalCount / 15) : 0);
      }
    });

    it("limit param caps number of orders returned", async () => {
      const res = await fetch(`${baseUrl()}/api/orders?limit=15`, {
        headers: { Cookie: adminCookie },
      });
      const body = await res.json();
      expect(body.orders.length).toBeLessThanOrEqual(15);
    });

    it("invalid limit falls back to default page size", async () => {
      const res = await fetch(`${baseUrl()}/api/orders?limit=7`, {
        headers: { Cookie: adminCookie },
      });
      const body = await res.json();
      expect(body.orders.length).toBeLessThanOrEqual(15);
    });

    it("admin response includes workshopOrders field", async () => {
      const res = await fetch(`${baseUrl()}/api/orders`, {
        headers: { Cookie: adminCookie },
      });
      const body = await res.json();
      expect(body).toHaveProperty("workshopOrders");
      expect(Array.isArray(body.workshopOrders)).toBe(true);
    });

    it("workshop response includes workshopOrders field (studio-admin parity)", async () => {
      const res = await fetch(`${baseUrl()}/api/orders`, {
        headers: { Cookie: workshopCookie },
      });
      const body = await res.json();
      expect(body).toHaveProperty("workshopOrders");
      expect(Array.isArray(body.workshopOrders)).toBe(true);
    });

    it("workshopOrders only contains the 3 workshop statuses", async () => {
      await createTestOrder({ status: "SENT_TO_WORKSHOP", isWorkshop: true });
      await createTestOrder({ status: "WORKSHOP_PRINTING", isWorkshop: true });
      await createTestOrder({ status: "WORKSHOP_READY", isWorkshop: true });
      await createTestOrder({ status: "RETURNED_TO_STUDIO", isWorkshop: true });
      await createTestOrder({ status: "DELIVERED", isWorkshop: true });
      await createTestOrder({ status: "NEW", isWorkshop: false });

      const res = await fetch(`${baseUrl()}/api/orders`, {
        headers: { Cookie: adminCookie },
      });
      const body = await res.json();
      const wsStatuses = body.workshopOrders.map(
        (o: { status: string }) => o.status,
      );
      const allowed = new Set([
        "SENT_TO_WORKSHOP",
        "WORKSHOP_PRINTING",
        "WORKSHOP_READY",
      ]);
      for (const s of wsStatuses) {
        expect(allowed.has(s)).toBe(true);
      }
      const testIds = new Set(createdIds);
      const testWsOrders = body.workshopOrders.filter(
        (o: { id: string }) => testIds.has(o.id),
      );
      expect(testWsOrders.length).toBe(3);
    });

    it("workshopOrders excludes RETURNED_TO_STUDIO and DELIVERED", async () => {
      const returned = await createTestOrder({
        status: "RETURNED_TO_STUDIO",
        isWorkshop: true,
        phone: `+37388${Date.now().toString().slice(-7)}`,
      });
      const delivered = await createTestOrder({
        status: "DELIVERED",
        isWorkshop: true,
        phone: `+37388${Date.now().toString().slice(-7)}`,
      });

      const res = await fetch(`${baseUrl()}/api/orders`, {
        headers: { Cookie: adminCookie },
      });
      const body = await res.json();
      const wsIds = body.workshopOrders.map((o: { id: string }) => o.id);
      expect(wsIds).not.toContain(returned.id);
      expect(wsIds).not.toContain(delivered.id);
    });

    it("workshopOrders respects search filter", async () => {
      const uniquePhone = `+37377${Date.now().toString().slice(-7)}`;
      await createTestOrder({
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
        phone: uniquePhone,
      });
      await createTestOrder({
        status: "WORKSHOP_PRINTING",
        isWorkshop: true,
        phone: "+37300000001",
      });

      const res = await fetch(
        `${baseUrl()}/api/orders?search=${uniquePhone}`,
        { headers: { Cookie: adminCookie } },
      );
      const body = await res.json();
      for (const o of body.workshopOrders) {
        expect((o as { phone: string }).phone).toContain(
          uniquePhone.slice(1),
        );
      }
    });

    it("workshopOrders respects onlyMine filter", async () => {
      await createTestOrder({
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
        createdBy: adminUserId,
      });
      await createTestOrder({
        status: "WORKSHOP_READY",
        isWorkshop: true,
      });

      const res = await fetch(
        `${baseUrl()}/api/orders?onlyMine=true`,
        { headers: { Cookie: adminCookie } },
      );
      const body = await res.json();
      for (const o of body.workshopOrders) {
        expect((o as { createdBy: string | null }).createdBy).toBe(
          adminUserId,
        );
      }
    });

    it("page=2 returns different orders than page=1", async () => {
      const res1 = await fetch(`${baseUrl()}/api/orders?page=1&limit=15`, {
        headers: { Cookie: adminCookie },
      });
      const body1 = await res1.json();
      if (body1.totalPages < 2) return;

      const res2 = await fetch(`${baseUrl()}/api/orders?page=2&limit=15`, {
        headers: { Cookie: adminCookie },
      });
      const body2 = await res2.json();
      expect(body2.page).toBe(2);

      const ids1 = new Set(body1.orders.map((o: { id: string }) => o.id));
      for (const o of body2.orders) {
        expect(ids1.has((o as { id: string }).id)).toBe(false);
      }
    });

    it("out-of-range page returns empty orders with correct totalPages", async () => {
      const res = await fetch(`${baseUrl()}/api/orders?page=9999&limit=30`, {
        headers: { Cookie: adminCookie },
      });
      const body = await res.json();
      expect(body.orders.length).toBe(0);
      expect(body.totalPages).toBeGreaterThanOrEqual(0);
    });
  });

  // ── Search by order number ────────────────────────────────

  describe("GET /api/orders — search by order number", () => {
    it("finds order by its order number", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000001",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
        },
        [{ fileName: "s.pdf", fileUrl: testUploadKey("s-key"), copies: 1, color: "bw" }],
      );

      const res = await fetch(
        `${baseUrl()}/api/orders?search=${order.orderNumber}`,
        { headers: { Cookie: adminCookie } },
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      const ids = body.orders.map((o: { id: string }) => o.id);
      expect(ids).toContain(order.id);

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("numeric search also matches phone numbers containing digits", async () => {
      const uniqueDigits = Date.now().toString().slice(-7);
      const order = await seedOrderWithFiles(
        {
          phone: `+37399${uniqueDigits}`,
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
        },
        [{ fileName: "s2.pdf", fileUrl: testUploadKey("s2-key"), copies: 1, color: "bw" }],
      );

      const res = await fetch(
        `${baseUrl()}/api/orders?search=${uniqueDigits}`,
        { headers: { Cookie: adminCookie } },
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      const ids = body.orders.map((o: { id: string }) => o.id);
      expect(ids).toContain(order.id);

      await prisma.order.delete({ where: { id: order.id } });
    });
  });

  // ── Order number beats the filters; search matches hidden by filters ──

  describe("GET /api/orders — order-number search ignores the filters; hidden-by-filters count", () => {
    const seeded: string[] = [];
    afterAll(async () => {
      await prisma.order.deleteMany({ where: { id: { in: seeded } } });
    });

    async function seed(data: Partial<Prisma.OrderUncheckedCreateInput> & { phone: string }) {
      const o = await seedOrderWithFiles(
        {
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
          ...data,
        },
        [{ fileName: "pin.pdf", fileUrl: testUploadKey("pin-key"), copies: 1, color: "bw" }],
      );
      seeded.push(o.id);
      return o;
    }
    const get = async (path: string) => {
      const res = await fetch(`${baseUrl()}${path}`, { headers: { Cookie: adminCookie } });
      expect(res.status, path).toBe(200);
      return res.json();
    };
    /** A digit run no other order's phone holds (so counts over it are exact). */
    async function freeDigits(): Promise<string> {
      for (let attempt = 0; attempt < 20; attempt++) {
        const d = `8${Math.floor(100000 + Math.random() * 900000)}`;
        const [{ cnt }] = await prisma.$queryRaw<Array<{ cnt: bigint }>>`
          SELECT COUNT(*)::bigint AS cnt FROM orders
          WHERE regexp_replace(phone, '[^0-9]', '', 'g') LIKE ${`%${d}%`} OR order_number = ${Number(d)}`;
        if (cnt === BigInt(0)) return d;
      }
      throw new Error("No free digit run");
    }

    it("a delivered workshop-less guest order is found by number under owner + extra + status filters, first", async () => {
      // A guest order (no creator), delivered, unpaid: hidden by «Мои», «Оплачен», «В работе».
      const order = await seed({ phone: `+3736${Date.now().toString().slice(-7)}`, status: "DELIVERED", isPaid: false });
      const filters = "createdBy=mine&paid=paid&hideDelivered=true&statuses=NEW";
      for (const q of [`${order.orderNumber}`, `%23${order.orderNumber}`, `%20${order.orderNumber}%20`]) {
        const body = await get(`/api/orders?search=${q}&${filters}`);
        expect(body.orders[0]?.id).toBe(order.id);
        expect(body.pinnedOrderId).toBe(order.id);
        expect(body.totalCount).toBeGreaterThanOrEqual(1);
      }
      // Without the number the filters apply as usual.
      const plain = await get(`/api/orders?search=${encodeURIComponent(order.phone)}&${filters}`);
      expect(plain.orders.map((o: { id: string }) => o.id)).not.toContain(order.id);
      expect(plain.pinnedOrderId).toBeUndefined();
    });

    it("a workshop order found by number is in the ЦЕХ panel whatever the filters", async () => {
      const order = await seed({
        phone: `+3736${Date.now().toString().slice(-7)}`,
        status: "SENT_TO_WORKSHOP",
        isWorkshop: true,
      });
      const body = await get(`/api/orders/workshop-sidebar?search=${order.orderNumber}&createdBy=mine&statuses=NEW`);
      expect(body.workshopOrders.map((o: { id: string }) => o.id)).toEqual([order.id]);
      const list = await get(`/api/orders?search=${order.orderNumber}&createdBy=mine&includeWorkshop=false`);
      expect(list.orders[0]?.id).toBe(order.id);
    });

    it("phone matches respect the filters; the hidden ones are counted apart", async () => {
      const digits = await freeDigits();
      const mine = await seed({ phone: `+37369${digits}1`, createdBy: adminUserId });
      const guest1 = await seed({ phone: `+37369${digits}2` });
      const guest2 = await seed({ phone: `+37369${digits}3`, status: "DELIVERED" });

      const list = await get(`/api/orders?search=${digits}&createdBy=mine`);
      const ids = list.orders.map((o: { id: string }) => o.id);
      expect(ids).toEqual([mine.id]);
      expect(ids).not.toContain(guest1.id);
      expect(list.pinnedOrderId).toBeUndefined();
      // The list answer itself never carries the hidden count.
      expect(list.hiddenByFilters).toBeUndefined();

      expect(await get(`/api/orders/search-hidden-count?search=${digits}&createdBy=mine`)).toEqual({ hiddenByFilters: 2 });
      expect(await get(`/api/orders/search-hidden-count?search=${digits}&createdBy=mine&hideDelivered=true`)).toEqual({
        hiddenByFilters: 2,
      });
      expect(await get(`/api/orders/search-hidden-count?search=${digits}&hideDelivered=true`)).toEqual({
        hiddenByFilters: 1,
      });
      // No filter or no search → 0.
      expect(await get(`/api/orders/search-hidden-count?search=${digits}`)).toEqual({ hiddenByFilters: 0 });
      expect(await get(`/api/orders/search-hidden-count?createdBy=mine`)).toEqual({ hiddenByFilters: 0 });
      void guest2;
    });

    it("the order pinned by number is not counted as hidden", async () => {
      const order = await seed({ phone: `+3736${Date.now().toString().slice(-7)}`, status: "DELIVERED" });
      const body = await get(`/api/orders/search-hidden-count?search=${order.orderNumber}&hideDelivered=true`);
      // Only other delivered orders whose phone holds those digits are hidden — never the pinned one.
      const n = `%${order.orderNumber}%`;
      const [{ cnt }] = await prisma.$queryRaw<Array<{ cnt: bigint }>>`
        SELECT COUNT(*)::bigint AS cnt FROM orders
        WHERE deleted_at IS NULL AND status = 'DELIVERED' AND id <> ${order.id}
          AND (phone LIKE ${n} OR regexp_replace(phone, '[^0-9]', '', 'g') LIKE ${n})`;
      expect(body.hiddenByFilters).toBe(Number(cnt));
    });

    it("«Нужна закупка» together with each «Ещё фильтры» option: ЦЕХ panel, list and hidden count", async () => {
      const digits = await freeDigits();
      const inWorkshop = { status: "SENT_TO_WORKSHOP", isWorkshop: true } as const;
      const picked = {
        ...inWorkshop,
        productType: "mug",
        isPrio: true,
        isPaid: true,
        deliveryMethod: "courier_moldova",
        sentToWorkshopBy: adminUserId,
      };
      const match = await seed({ phone: `+37369${digits}1`, needsProcurement: true, ...picked });
      const other = await seed({ phone: `+37369${digits}2`, needsProcurement: true, ...inWorkshop });
      // Passes every extra filter, but needs no procurement: never shown.
      await seed({ phone: `+37369${digits}3`, needsProcurement: false, ...picked });

      const cases: Array<[extra: string, expected: string]> = [
        ["types=mug", match.id],
        ["types=mug,uv_print", match.id],
        ["types=paper_print", other.id],
        ["urgent=1", match.id],
        ["paid=paid", match.id],
        ["paid=unpaid", other.id],
        ["delivery=courier_moldova", match.id],
        ["delivery=pickup", other.id],
        ["sentBy=mine", match.id],
        [`sentBy=${adminUserId}`, match.id],
        ["types=mug&urgent=1&paid=paid&delivery=courier_moldova&sentBy=mine", match.id],
      ];
      const ids = (rows: Array<{ id: string }>) => rows.map((o) => o.id);
      for (const [extra, expected] of cases) {
        const q = `search=${digits}&needsProcurement=true&${extra}`;
        const list = await get(`/api/orders?${q}&includeWorkshop=false`);
        expect(ids(list.orders), `list ${extra}`).toEqual([expected]);
        expect(await get(`/api/orders/search-hidden-count?${q}`), `hidden ${extra}`).toEqual({ hiddenByFilters: 2 });
        const panel = await get(`/api/orders/workshop-sidebar?${q}`);
        expect(ids(panel.workshopOrders), `ЦЕХ ${extra}`).toEqual([expected]);
        // Without a search too (the usual way to use the filters).
        const noSearch = await get(`/api/orders/workshop-sidebar?needsProcurement=true&${extra}`);
        expect(ids(noSearch.workshopOrders), `ЦЕХ, no search ${extra}`).toContain(expected);
      }
    });

    it("search-hidden-count needs a staff session", async () => {
      const res = await fetch(`${baseUrl()}/api/orders/search-hidden-count?search=1&createdBy=mine`);
      expect(res.status).toBe(401);
    });
  });

  // ── File operations on PATCH ────────────────────────────────

  describe("PATCH /api/orders/:id — file operations", () => {
    it("admin can add new files to an order", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000010",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
        },
        [{ fileName: "orig.pdf", fileUrl: testUploadKey("orig-key"), copies: 1, color: "bw" }],
      );

      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({
          addFiles: [
            { fileName: "added.pdf", fileUrl: testUploadKey("added-key"), copies: 2, color: "color", paperType: "A3" },
          ],
        }),
      });
      expect(patch.status).toBe(200);
      const updated = await patch.json();
      expect(updated.files.length).toBe(2);
      const added = updated.files.find((f: { fileName: string }) => f.fileName === "added.pdf");
      expect(added).toBeTruthy();
      expect(added.copies).toBe(2);
      expect(added.color).toBe("color");
      expect(added.paperType).toBe("A3");

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("admin can remove files from an order", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000020",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
        },
        [
          { fileName: "keep.pdf", fileUrl: testUploadKey("keep"), copies: 1, color: "bw" },
          { fileName: "remove.pdf", fileUrl: testUploadKey("remove"), copies: 1, color: "bw" },
        ],
      );

      const fileToRemove = order.files.find((f) => f.fileName === "remove.pdf")!;
      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ removeFileIds: [fileToRemove.id] }),
      });
      expect(patch.status).toBe(200);
      const updated = await patch.json();
      expect(updated.files.length).toBe(1);
      expect(updated.files[0].fileName).toBe("keep.pdf");

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("admin can update file properties (copies, color, paperType)", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000030",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
        },
        [{ fileName: "upd.pdf", fileUrl: testUploadKey("upd"), copies: 1, color: "bw", paperType: "A4" }],
      );

      const fileId = order.files[0].id;
      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({
          updateFiles: [{ id: fileId, copies: 50, color: "color", paperType: "A0" }],
        }),
      });
      expect(patch.status).toBe(200);
      const updated = await patch.json();
      const updatedFile = updated.files.find((f: { id: string }) => f.id === fileId);
      expect(updatedFile.copies).toBe(50);
      expect(updatedFile.color).toBe("color");
      expect(updatedFile.paperType).toBe("A0");

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("admin can combine add, remove, update files in one PATCH", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000040",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
        },
        [
          { fileName: "stay.pdf", fileUrl: testUploadKey("stay"), copies: 1, color: "bw" },
          { fileName: "gone.pdf", fileUrl: testUploadKey("gone"), copies: 1, color: "bw" },
        ],
      );

      const stayFile = order.files.find((f) => f.fileName === "stay.pdf")!;
      const goneFile = order.files.find((f) => f.fileName === "gone.pdf")!;

      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({
          removeFileIds: [goneFile.id],
          updateFiles: [{ id: stayFile.id, copies: 10 }],
          addFiles: [
            { fileName: "brand-new.pdf", fileUrl: testUploadKey("brand-new"), copies: 5, color: "color" },
          ],
        }),
      });
      expect(patch.status).toBe(200);
      const updated = await patch.json();
      expect(updated.files.length).toBe(2);

      const names = updated.files.map((f: { fileName: string }) => f.fileName).sort();
      expect(names).toEqual(["brand-new.pdf", "stay.pdf"]);

      const stayUpdated = updated.files.find((f: { id: string }) => f.id === stayFile.id);
      expect(stayUpdated.copies).toBe(10);

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("admin can update order fields and files simultaneously", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000050",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
        },
        [{ fileName: "combo.pdf", fileUrl: testUploadKey("combo"), copies: 1, color: "bw" }],
      );

      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({
          phone: "+37379999111",
          clientName: "Updated Name",
          price: 500,
          notes: "updated notes",
          updateFiles: [{ id: order.files[0].id, copies: 3, color: "color" }],
        }),
      });
      expect(patch.status).toBe(200);
      const updated = await patch.json();
      expect(updated.phone).toBe("+37379999111");
      expect(updated.clientName).toBe("Updated Name");
      expect(updated.price).toBe(500);
      expect(updated.notes).toBe("updated notes");
      expect(updated.files[0].copies).toBe(3);
      expect(updated.files[0].color).toBe("color");

      await prisma.order.delete({ where: { id: order.id } });
    });
  });

  // ── Workshop restrictions on file ops ────────────────────────

  describe("workshop can perform file operations (studio-admin parity)", () => {
    it("workshop can add files", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000060",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "SENT_TO_WORKSHOP",
          isWorkshop: true,
        },
        [{ fileName: "ws.pdf", fileUrl: testUploadKey("ws"), copies: 1, color: "bw" }],
      );

      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: workshopCookie },
        body: JSON.stringify({
          addFiles: [{ fileName: "hack.pdf", fileUrl: testUploadKey("hack"), copies: 1, color: "bw" }],
        }),
      });
      expect(patch.status).toBe(200);
      const updated = await patch.json();
      expect(updated.files.some((f: { fileName: string }) => f.fileName === "hack.pdf")).toBe(
        true,
      );

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("workshop can remove files", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000070",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "SENT_TO_WORKSHOP",
          isWorkshop: true,
        },
        [{ fileName: "ws2.pdf", fileUrl: testUploadKey("ws2"), copies: 1, color: "bw" }],
      );

      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: workshopCookie },
        body: JSON.stringify({ removeFileIds: [order.files[0].id] }),
      });
      expect(patch.status).toBe(200);
      const updated = await patch.json();
      expect(updated.files.every((f: { id: string }) => f.id !== order.files[0].id)).toBe(
        true,
      );

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("workshop can update file properties", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000080",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "SENT_TO_WORKSHOP",
          isWorkshop: true,
        },
        [{ fileName: "ws3.pdf", fileUrl: testUploadKey("ws3"), copies: 1, color: "bw" }],
      );

      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: workshopCookie },
        body: JSON.stringify({
          updateFiles: [{ id: order.files[0].id, copies: 999 }],
        }),
      });
      expect(patch.status).toBe(200);
      const updated = await patch.json();
      const file = updated.files.find((f: { id: string }) => f.id === order.files[0].id);
      expect(file?.copies).toBe(999);

      await prisma.order.delete({ where: { id: order.id } });
    });
  });

  // ── Price & payment ────────────────────────────────────────

  describe("PATCH /api/orders/:id — price and isPaid", () => {
    it("admin can set price on an order", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000090",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
        },
        [{ fileName: "pr.pdf", fileUrl: testUploadKey("pr"), copies: 1, color: "bw" }],
      );

      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ price: 350 }),
      });
      expect(patch.status).toBe(200);
      const updated = await patch.json();
      expect(updated.price).toBe(350);

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("admin can toggle isPaid", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000100",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
          isPaid: false,
        },
        [{ fileName: "pay.pdf", fileUrl: testUploadKey("pay"), copies: 1, color: "bw" }],
      );

      const patch1 = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ isPaid: true }),
      });
      expect(patch1.status).toBe(200);
      expect((await patch1.json()).isPaid).toBe(true);

      const patch2 = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ isPaid: false }),
      });
      expect(patch2.status).toBe(200);
      expect((await patch2.json()).isPaid).toBe(false);

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("admin can set price to null (clear it)", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000110",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
          price: 100,
        },
        [{ fileName: "clr.pdf", fileUrl: testUploadKey("clr"), copies: 1, color: "bw" }],
      );

      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ price: null }),
      });
      expect(patch.status).toBe(200);
      expect((await patch.json()).price).toBeNull();

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("workshop can set price or isPaid (studio-admin parity)", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000120",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "SENT_TO_WORKSHOP",
          isWorkshop: true,
        },
        [{ fileName: "wp.pdf", fileUrl: testUploadKey("wp"), copies: 1, color: "bw" }],
      );

      const patch1 = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: workshopCookie },
        body: JSON.stringify({ price: 999 }),
      });
      expect(patch1.status).toBe(200);
      expect((await patch1.json()).price).toBe(999);

      const patch2 = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: workshopCookie },
        body: JSON.stringify({ isPaid: true }),
      });
      expect(patch2.status).toBe(200);
      expect((await patch2.json()).isPaid).toBe(true);

      await prisma.order.delete({ where: { id: order.id } });
    });

    it("workshop CAN flag/unflag isPrio on its own workshop order", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000121",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "SENT_TO_WORKSHOP",
          isWorkshop: true,
          isPrio: false,
        },
        [{ fileName: "wp.pdf", fileUrl: testUploadKey("wp"), copies: 1, color: "bw" }],
      );

      // Flag as urgent
      const flag = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: workshopCookie },
        body: JSON.stringify({ isPrio: true }),
      });
      expect(flag.status).toBe(200);
      const flagged = await flag.json();
      expect(flagged.isPrio).toBe(true);

      // Clear the urgency flag
      const unflag = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: workshopCookie },
        body: JSON.stringify({ isPrio: false }),
      });
      expect(unflag.status).toBe(200);
      const unflagged = await unflag.json();
      expect(unflagged.isPrio).toBe(false);

      // Both toggles must be auditable under the workshop user.
      const logs = await prisma.orderLog.findMany({
        where: { orderId: order.id, field: "isPrio" },
        orderBy: { createdAt: "asc" },
      });
      expect(logs).toHaveLength(2);
      expect(logs[0].newValue).toBe("true");
      expect(logs[1].newValue).toBe("false");

      await prisma.orderLog.deleteMany({ where: { orderId: order.id } });
      await prisma.order.delete({ where: { id: order.id } });
    });

    it("workshop can toggle isPrio on a non-workshop order (studio-admin parity)", async () => {
      const order = await seedOrderWithFiles(
        {
          phone: "+37370000122",
          publicToken: nanoid(21),
          expiresAt: new Date(Date.now() + 86_400_000),
          status: "NEW",
          isWorkshop: false,
          isPrio: false,
        },
        [{ fileName: "wp.pdf", fileUrl: testUploadKey("wp"), copies: 1, color: "bw" }],
      );

      const res = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: workshopCookie },
        body: JSON.stringify({ isPrio: true }),
      });
      expect(res.status).toBe(200);
      expect((await res.json()).isPrio).toBe(true);

      await prisma.order.delete({ where: { id: order.id } });
    });
  });

  it("admin PATCH DELIVERED clears isPrio", async () => {
    const order = await seedOrderWithFiles(
      {
        phone: "+37378889900",
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "RETURNED_TO_STUDIO",
        isPrio: true,
      },
      [
        {
          fileName: "prio.pdf",
          fileUrl: testUploadKey("prio-key"),
          copies: 1,
          color: "bw",
        },
      ],
    );

    const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
      },
      body: JSON.stringify({ status: "DELIVERED" }),
    });
    expect(patch.status).toBe(200);
    const updated = await patch.json();
    expect(updated.status).toBe("DELIVERED");
    expect(updated.isPrio).toBe(false);

    await prisma.order.delete({ where: { id: order.id } });
  });

  it.each([
    { isDealer: true, expectPaid: false },
    { isDealer: false, expectPaid: true },
  ])("admin PATCH DELIVERED: client isDealer=$isDealer → isPaid=$expectPaid", async ({ isDealer, expectPaid }) => {
    const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-8);
    const client = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3736${stamp}`, personName: `IT delivered ${stamp}`, isDealer },
    });
    const order = await seedOrderWithFiles(
      {
        phone: client.phone!,
        clientId: client.id,
        publicToken: nanoid(21),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: "READY_IN_STUDIO",
        isPaid: false,
        // A dealer order needs a price before it is handed over («Ждёт цены» guard).
        price: 150,
      },
      [{ fileName: "dlv.pdf", fileUrl: testUploadKey(`dlv-${stamp}`), copies: 1, color: "bw" }],
    );
    try {
      const patch = await fetch(`${baseUrl()}/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: adminCookie },
        body: JSON.stringify({ status: "DELIVERED" }),
      });
      expect(patch.status).toBe(200);
      const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, select: { status: true, isPaid: true, paidAt: true } });
      expect(row.status).toBe("DELIVERED");
      expect(row.isPaid).toBe(expectPaid);
      expect(row.paidAt != null).toBe(expectPaid);
    } finally {
      await prisma.order.delete({ where: { id: order.id } });
      await prisma.studioCustomer.delete({ where: { id: client.id } });
    }
  });
});
