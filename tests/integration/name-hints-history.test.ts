/**
 * Order history «оставил(а) 1 шт, хотя в имени файла указано больше»: the
 * server works it out from the stored lines on every wizard save — one entry
 * per save, none when an edit changes nothing about it.
 *
 * Route handlers run in-process with real sessions against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { testUploadKey } from "./helpers";

vi.mock("server-only", () => ({}));

const cookieJar = vi.hoisted(() => ({ customer: null as string | null, admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value =
        name === "customer_session" ? cookieJar.customer : name === "admin_session" ? cookieJar.admin : null;
      return value ? { name, value } : undefined;
    },
  }),
  headers: async () => new Headers(),
}));

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const env = readFileSync(path.resolve(__dirname, "../../.env"), "utf8");
    return /^DATABASE_URL="?([^"\n]+)"?/m.exec(env)?.[1] ?? "";
  } catch {
    return "";
  }
}
const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(databaseUrl());

import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";

const req = (url: string, method: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const stamp = `${Date.now()}`.slice(-7);
const paperLine = (fileName: string, copies: number) => ({
  productType: "paper_print",
  files: [{ fileName, fileUrl: testUploadKey(fileName.replace(/[^\w.]/g, "_")), copies, color: "color", paperType: "A4" }],
});

describe.skipIf(!isLocalDb)("integration: name hints in the order history", () => {
  let customerId: string;
  let dealerUserId: string;
  let staffId: string;
  let dealerToken: string;
  let staffToken: string;

  beforeAll(async () => {
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3739${stamp}7`, personName: `IT hints ${stamp}`, isDealer: true },
    });
    customerId = customer.id;
    const dealer = await prisma.user.create({
      data: { name: `it-hints-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: customerId },
    });
    dealerUserId = dealer.id;
    dealerToken = await createSession(dealer.id);
    const staff = await prisma.user.create({
      data: { name: `it-hints-staff-${stamp}@anvi.test`, role: "admin", password: hashPassword("x") },
    });
    staffId = staff.id;
    staffToken = await createSession(staff.id);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { clientId: customerId } });
    await prisma.user.deleteMany({ where: { id: { in: [dealerUserId, staffId] } } });
    await prisma.studioCustomer.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    cookieJar.customer = null;
    cookieJar.admin = null;
  });

  const findings = async (orderId: string) =>
    (
      await prisma.orderLog.findMany({
        where: { orderId, action: "name_hints_left" },
        orderBy: { createdAt: "asc" },
      })
    ).map((l) => (l.metadata as { findings: unknown[] }).findings);

  it("staff: one entry per save, silent on an edit that changes nothing about it", async () => {
    cookieJar.admin = staffToken;
    const created = await createAdminOrder(
      req("/api/admin/orders", "POST", {
        phone: `+3739${stamp}7`,
        clientId: customerId,
        lines: [paperLine("Vizitka 48 buc.jpg", 1), paperLine("A4 37 buc.jpg", 37), paperLine("A4 5 buc.jpg", 1)],
      }),
    );
    const body = (await created.json()) as { id: string };
    expect(created.status, JSON.stringify(body)).toBe(201);
    const first = [
      { kind: "quantity", file: "Vizitka 48 buc.jpg", named: 48 },
      { kind: "type", file: "Vizitka 48 buc.jpg", target: "business_card" },
      { kind: "quantity", file: "A4 5 buc.jpg", named: 5 },
    ];
    expect(await findings(body.id)).toEqual([first]);

    const save = async (copies: number[], notes: string) => {
      const lines = await prisma.orderLine.findMany({
        where: { orderId: body.id },
        orderBy: { sortOrder: "asc" },
        include: { files: true },
      });
      const res = await patchAdminOrder(
        req(`/api/admin/orders/${body.id}`, "PATCH", {
          phone: `+3739${stamp}7`,
          clientId: customerId,
          notes,
          price: null,
          lines: lines.map((l, i) => ({
            orderLineId: l.id,
            productType: "paper_print",
            files: l.files.map((f) => ({ fileId: f.id, copies: copies[i], color: "color", paperType: "A4" })),
          })),
        }),
        { params: Promise.resolve({ id: body.id }) },
      );
      expect(res.status, await res.clone().text()).toBe(200);
    };
    // Other things changed, the same hints still open: nothing new to tell.
    await save([1, 37, 1], "call before delivery");
    expect(await findings(body.id)).toHaveLength(1);
    // 37 → 1 in spite of the name: told, and only that.
    await save([1, 1, 5], "call before delivery");
    expect((await findings(body.id))[1]).toEqual([{ kind: "quantity", file: "A4 37 buc.jpg", named: 37 }]);
    // Fixed: no entry.
    await save([48, 37, 5], "call before delivery");
    expect(await findings(body.id)).toHaveLength(2);
  });

  it("dealer: the cabinet order is traced too, a clean one is not", async () => {
    cookieJar.customer = dealerToken;
    const create = async (name: string, copies: number) => {
      const res = await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [paperLine(name, copies)] }));
      const body = (await res.json()) as { id: string };
      expect(res.status, JSON.stringify(body)).toBe(201);
      return findings(body.id);
    };
    expect(await create("A4 12 buc.jpg", 1)).toEqual([[{ kind: "quantity", file: "A4 12 buc.jpg", named: 12 }]]);
    expect(await create("A4 13 buc.jpg", 13)).toEqual([]);
  });
});
