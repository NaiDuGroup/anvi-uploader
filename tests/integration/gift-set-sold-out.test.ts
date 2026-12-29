/**
 * «Нет в наличии» on a colour of a ready gift set, end to end on a real
 * database: the staff and cabinet order routes run in-process with real
 * sessions (only the request cookies are injected). A sold-out colour is
 * refused on create and on a switch; an order saved in it stays editable.
 *
 * Needs a LOCAL database (refuses any other DATABASE_URL). No app server is needed.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const cookieJar = vi.hoisted(() => ({ customer: null as string | null, staff: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = name === "customer_session" ? cookieJar.customer : name === "admin_session" ? cookieJar.staff : null;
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
import { invalidateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { DEFAULT_GIFT_SET_TEMPLATES, type GiftSetTemplate } from "@/lib/giftSet/giftSet";
import { createReadyGiftSetStockItem, saveGiftSetTemplates } from "@/lib/giftSet/giftSetServer";
import { giftSetRowPlans, withGiftSetBoxLines, type GiftSetRowAssign } from "@/lib/giftSet/giftSetWizard";
import { readySetRowLine } from "@/app/admin/(protected)/orders/new/giftSetLines";
import { POST as staffCreate } from "@/app/api/admin/orders/route";
import { PATCH as staffEdit } from "@/app/api/admin/orders/[id]/route";
import { POST as dealerCreate } from "@/app/api/cabinet/orders/route";
import { PUT as dealerEdit } from "@/app/api/cabinet/orders/[id]/route";

const stamp = `${Date.now()}`.slice(-7);
const base = DEFAULT_GIFT_SET_TEMPLATES.find((t) => t.kind === "ready")!;
/** Own template and stock item: nothing of the database's real sets is touched. */
const template: GiftSetTemplate = { ...structuredClone(base), id: `it_sold_out_${stamp}`, readyItemSku: `GIFT-SET-IT${stamp}` };
const sku = (colour: string): string => `${template.readyItemSku}-${colour}`;

function req(method: string, body: unknown): NextRequest {
  return new NextRequest("http://localhost/x", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe.skipIf(!isLocalDb)("integration: sold-out colour of a ready gift set", () => {
  let templatesBefore: Prisma.JsonValue | null = null;
  let itemId = "";
  let customerId = "";
  const userIds: string[] = [];
  const orderIds: string[] = [];
  const variant: Record<string, string> = {};

  /** Marks these colours «Нет в наличии» (none = everything on sale). */
  const sellOut = (...colours: string[]): Promise<void> =>
    saveGiftSetTemplates([...structuredClone(DEFAULT_GIFT_SET_TEMPLATES), { ...template, soldOutSkus: colours.map(sku) }]);

  /** The lines the wizard sends for one set; `stored` = the saved order being edited. */
  async function setLines(colour: string, quantity: number, customerType: "retail" | "dealer", orderId?: string) {
    const stored = orderId
      ? await prisma.orderLine.findMany({ where: { orderId }, include: { files: true }, orderBy: { sortOrder: "asc" } })
      : [];
    const groupId = stored[0]?.setGroupId ?? `it-${stamp}-${Math.random().toString(36).slice(2, 8)}`;
    const zoneOf = (l: (typeof stored)[number]): string | undefined => (l.setData as { zoneId?: string } | null)?.zoneId;
    const plans = giftSetRowPlans(template, {
      templateId: template.id,
      quantity,
      variants: {},
      readyVariantId: variant[colour]!,
      manualUnitPriceMdl: null,
    });
    const lines = plans.map((p) => {
      const gs: GiftSetRowAssign = {
        groupId,
        templateId: template.id,
        role: "ready",
        zoneId: p.zoneId,
        readyVariantId: p.variantId,
        quantity,
        manualUnitPriceMdl: null,
      };
      const { line, paperType } = readySetRowLine(template, gs, customerType, colour);
      const old = stored.find((l) => zoneOf(l) === p.zoneId);
      const file = old
        ? { fileId: old.files[0]!.id, copies: quantity, ...(paperType ? { paperType } : {}) }
        : {
            fileName: `${p.zoneId}.png`,
            fileUrl: `uploads/1700000000000-itTestK0-${p.zoneId}.png`,
            copies: quantity,
            color: "color",
            ...(paperType ? { paperType } : {}),
          };
      return { ...line, ...(old ? { orderLineId: old.id } : {}), files: [file] };
    });
    const box = stored.find((l) => l.productType === "set_box");
    return withGiftSetBoxLines(lines, [template], box ? new Map([[groupId, box.id]]) : undefined);
  }

  const call = async (res: Response): Promise<{ status: number; error?: string; id?: string }> => {
    const body = (await res.json()) as { error?: string; id?: string };
    if (res.status === 201 && body.id) orderIds.push(body.id);
    return { status: res.status, error: body.error, id: body.id };
  };
  const who = {
    staff: {
      create: async (colour: string, n: number) =>
        call(await staffCreate(req("POST", { phone: `+3736${stamp}1`, clientId: customerId, lines: await setLines(colour, n, "retail") }))),
      edit: async (id: string, colour: string, n: number) =>
        call(await staffEdit(req("PATCH", { phone: `+3736${stamp}1`, clientId: customerId, lines: await setLines(colour, n, "retail", id) }), ctx(id))),
    },
    dealer: {
      create: async (colour: string, n: number) => call(await dealerCreate(req("POST", { lines: await setLines(colour, n, "dealer") }))),
      edit: async (id: string, colour: string, n: number) =>
        call(await dealerEdit(req("PUT", { notes: null, lines: await setLines(colour, n, "dealer", id) }), ctx(id))),
    },
  };

  beforeAll(async () => {
    templatesBefore = (await prisma.accountingSettings.findUnique({ where: { id: "default" } }))?.giftSetTemplates ?? null;
    itemId = (await createReadyGiftSetStockItem({ ...template, dealerPriceMdl: 310 })).itemId;
    for (const v of await prisma.stockVariant.findMany({ where: { itemId } })) variant[v.sku.split("-").pop()!] = v.id;
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3736${stamp}1`, personName: `IT sold out ${stamp}`, isDealer: true },
    });
    customerId = customer.id;
    const user = (name: string, role: "admin" | "customer") =>
      prisma.user.create({
        data: { name: `it-sold-out-${name}-${stamp}@anvi.test`, role, password: hashPassword("x"), ...(role === "customer" ? { studioCustomerId: customer.id } : {}) },
      });
    const [staff, dealer] = [await user("staff", "admin"), await user("dealer", "customer")];
    userIds.push(staff.id, dealer.id);
    cookieJar.staff = await createSession(staff.id);
    cookieJar.customer = await createSession(dealer.id);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.stockMovement.deleteMany({ where: { variant: { itemId } } });
    await prisma.stockItem.deleteMany({ where: { id: itemId } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.studioCustomer.deleteMany({ where: { id: customerId } });
    await prisma.accountingSettings.update({
      where: { id: "default" },
      data: { giftSetTemplates: templatesBefore === null ? Prisma.DbNull : (templatesBefore as Prisma.InputJsonValue) },
    });
    invalidateAccountingSettings();
    await prisma.$disconnect();
  });

  it.each(["staff", "dealer"] as const)("%s: new / switched / more sets refused, the saved colour stays editable", async (role) => {
    const api = who[role];
    await sellOut();
    const black = await api.create("BLACK", 3);
    const blue = await api.create("BLUE", 1);
    expect([black, blue]).toMatchObject([{ status: 201 }, { status: 201 }]);

    await sellOut("BLACK", "GREEN", "GOLD");
    const ordersBefore = await prisma.order.count({ where: { clientId: customerId } });
    for (const colour of ["BLACK", "GREEN", "GOLD"]) {
      expect(await api.create(colour, 1)).toMatchObject({ status: 400, error: "gift_set_colour_sold_out" });
    }
    expect(await prisma.order.count({ where: { clientId: customerId } })).toBe(ordersBefore);
    expect(await api.create("BLUE", 2)).toMatchObject({ status: 201 });

    // The saved black set: as it is, fewer, not more than saved.
    expect(await api.edit(black.id!, "BLACK", 3)).toMatchObject({ status: 200 });
    expect(await api.edit(black.id!, "BLACK", 4)).toMatchObject({ status: 400, error: "gift_set_sold_out_quantity" });
    expect(await api.edit(black.id!, "BLACK", 2)).toMatchObject({ status: 200 });
    // Another sold-out colour is a new choice; a blue order cannot become black.
    expect(await api.edit(black.id!, "GOLD", 2)).toMatchObject({ status: 400, error: "gift_set_colour_sold_out" });
    expect(await api.edit(blue.id!, "BLACK", 1)).toMatchObject({ status: 400, error: "gift_set_colour_sold_out" });
    expect(await api.edit(blue.id!, "RED", 5)).toMatchObject({ status: 200 });
  });
});
