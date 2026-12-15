/**
 * A stock thermos takes its print size only: a file of another size or other
 * proportions is refused (422 `artwork_size`, `lineArtwork.ts`) wherever it is attached —
 * staff and dealer create, edit, «Заменить файл», added files. An old order whose
 * file and size were not touched still saves; a client's own thermos takes any size.
 *
 * Route handlers run in-process against a LOCAL database, files in `.local-uploads`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.hoisted(() => {
  process.env.R2_ACCOUNT_ID = "local-dev";
});
const cookieJar = vi.hoisted(() => ({ customer: null as string | null, admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = name === "customer_session" ? cookieJar.customer : name === "admin_session" ? cookieJar.admin : null;
      return value ? { name, value } : undefined;
    },
  }),
  headers: async () => new Headers(),
}));

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    return /^DATABASE_URL="?([^"\n]+)"?/m.exec(readFileSync(path.resolve(__dirname, "../../.env"), "utf8"))?.[1] ?? "";
  } catch {
    return "";
  }
}
const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(databaseUrl());

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { deleteLocalFile, saveLocalFile } from "@/lib/local-storage";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as editAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { PUT as editCabinetOrder } from "@/app/api/cabinet/orders/[id]/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { POST as staffReplace } from "@/app/api/orders/[id]/lines/[lineId]/replace-file/route";
import { POST as ownerReplace } from "@/app/api/cabinet/orders/[id]/lines/[lineId]/replace-file/route";

const req = (url: string, method: string, body: unknown): NextRequest =>
  new NextRequest(`http://localhost${url}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const lineCtx = (id: string, lineId: string) => ({ params: Promise.resolve({ id, lineId }) });
const stamp = `${Date.now()}`.slice(-7);
const PHONE = `+3736${stamp}2`;
const FILES = { good: [17, 2.5], turned: [2.5, 17], wrong: [10, 5], big: [30, 6], fits10: [10, 3.5] } as const;
type FileKind = keyof typeof FILES | "missing";
const keyOf = (kind: FileKind): string => `uploads/1762250${stamp.slice(-6)}-abcdefgh-size-${kind}.png`;

describe.skipIf(!isLocalDb)("integration: thermos artwork size", () => {
  let staffToken: string;
  let dealerToken: string;
  let clientId: string;
  let categoryCreated = false;
  const userIds: string[] = [];
  const itemIds: string[] = [];
  const variant: Record<"thermos" | "red" | "bottle", string> = { thermos: "", red: "", bottle: "" };
  let otherCategoryId = "";

  const file = (kind: FileKind, paperType?: string) => ({
    fileName: `${kind}.png`, fileUrl: keyOf(kind), copies: 1, color: "color", ...(paperType ? { paperType } : {}),
  });
  const line = (variantId: string, files: object[], size: readonly [number, number] = [17, 2.5]) => ({
    productType: "uv_print",
    uv: {
      source: "stock", variantId, quantity: 1,
      zones: [{ id: "main", placement: "front", widthCm: size[0], heightCm: size[1], whiteLayers: 1, varnish: false, primer: false }],
    },
    files,
  });
  const as = (who: "staff" | "dealer"): void => {
    cookieJar.admin = who === "staff" ? staffToken : null;
    cookieJar.customer = who === "dealer" ? dealerToken : null;
  };
  const create = (who: "staff" | "dealer", lines: object[]) => {
    as(who);
    return who === "staff"
      ? createAdminOrder(req("/api/admin/orders", "POST", { phone: PHONE, lines }))
      : createCabinetOrder(req("/api/cabinet/orders", "POST", { lines }));
  };
  const save = (who: "staff" | "dealer", id: string, lines: object[]) => {
    as(who);
    return who === "staff"
      ? editAdminOrder(req(`/api/admin/orders/${id}`, "PATCH", { phone: PHONE, lines }), ctx(id))
      : editCabinetOrder(req(`/api/cabinet/orders/${id}`, "PUT", { lines }), ctx(id));
  };
  const created = async (res: Response) => {
    expect(res.status, await res.clone().text()).toBe(201);
    const { id } = (await res.json()) as { id: string };
    return prisma.order.findUniqueOrThrow({ where: { id }, include: { orderLines: { include: { files: true } } } });
  };
  /** Pictures are judged by their proportions: the answer names the size needed, not the file's. */
  const refused = async (res: Response) => {
    const body = (await res.json()) as { code?: string; artwork?: { needed: unknown; actual: unknown; reason?: string } };
    expect(res.status, JSON.stringify(body)).toBe(422);
    expect(body.code).toBe("artwork_size");
    expect(body.artwork!.needed).toEqual({ widthCm: 17, heightCm: 2.5 });
    expect(body.artwork).toMatchObject({ actual: null, reason: "proportions" });
  };
  /** The order as one placed before the rule: its file is of the wrong size. */
  const makeOld = async (who: "staff" | "dealer", size?: readonly [number, number]) => {
    const order = await created(await create(who, [line(variant.thermos, [file("good")])]));
    const l = order.orderLines[0]!;
    await prisma.file.update({ where: { id: l.files[0]!.id }, data: { fileUrl: keyOf("wrong") } });
    if (size) {
      const data = l.uvLineData as { zones: { widthCm: number; heightCm: number }[] };
      Object.assign(data.zones[0]!, { widthCm: size[0], heightCm: size[1] });
      await prisma.orderLine.update({ where: { id: l.id }, data: { uvLineData: data as unknown as Prisma.InputJsonValue } });
    }
    return { id: order.id, lineId: l.id, fileId: l.files[0]!.id };
  };
  const setEditable = (on: boolean) =>
    prisma.stockItem.update({
      where: { id: itemIds[0]! },
      data: { attributes: { printWidthCm: 17, printHeightCm: 2.5, uvWhiteLayers: 1, ...(on ? { printSizeEditable: true } : {}) } },
    });

  beforeAll(async () => {
    for (const [kind, [w, h]] of Object.entries(FILES)) {
      const px = (cm: number): number => Math.round((cm / 2.54) * 300);
      await saveLocalFile(
        keyOf(kind as FileKind),
        await sharp({ create: { width: px(w), height: px(h), channels: 3, background: "#fff" } }).withMetadata({ density: 300 }).png().toBuffer(),
      );
    }
    let thermoses = await prisma.stockCategory.findUnique({ where: { code: "thermoses" } });
    if (!thermoses) {
      categoryCreated = true;
      thermoses = await prisma.stockCategory.create({
        data: { code: "thermoses", kind: "product", nameRu: "Термосы", nameRo: "Termosuri", nameEn: "Thermoses", unit: "pcs", printMethods: ["uv"] },
      });
    }
    const other = await prisma.stockCategory.create({
      data: { code: `it-size-${stamp}`, kind: "product", nameRu: "Бутылки", nameRo: "Sticle", nameEn: "Bottles", unit: "pcs", printMethods: ["uv"] },
    });
    otherCategoryId = other.id;
    const item = (categoryId: string, sku: string, variants: string[]) =>
      prisma.stockItem.create({
        data: {
          categoryId, sku, nameRu: sku, nameRo: sku, nameEn: sku,
          attributes: { printWidthCm: 17, printHeightCm: 2.5, uvWhiteLayers: 1 },
          variants: { create: variants.map((v, i) => ({ sku: v, sellPrice: 220, dealerPrice: 170, stockQuantity: 500, sortOrder: i })) },
        },
        include: { variants: { orderBy: { sortOrder: "asc" } } },
      });
    const t = await item(thermoses.id, `IT-TS-${stamp}`, [`IT-TS-${stamp}-W`, `IT-TS-${stamp}-R`]);
    const b = await item(other.id, `IT-BS-${stamp}`, [`IT-BS-${stamp}`]);
    itemIds.push(t.id, b.id);
    variant.thermos = t.variants[0]!.id;
    variant.red = t.variants[1]!.id;
    variant.bottle = b.variants[0]!.id;
    const client = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3739${stamp}7`, personName: `IT size ${stamp}`, isDealer: true },
    });
    clientId = client.id;
    const dealer = await prisma.user.create({
      data: { name: `it-size-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: client.id },
    });
    const staff = await prisma.user.create({ data: { name: `it-size-staff-${stamp}@anvi.test`, role: "admin", password: hashPassword("x") } });
    userIds.push(dealer.id, staff.id);
    dealerToken = await createSession(dealer.id);
    staffToken = await createSession(staff.id);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { OR: [{ clientId }, { createdBy: { in: userIds } }] } });
    await prisma.stockMovement.deleteMany({ where: { variantId: { in: Object.values(variant) } } });
    await prisma.stockItem.deleteMany({ where: { id: { in: itemIds } } });
    await prisma.stockCategory.deleteMany({ where: { id: otherCategoryId } });
    if (categoryCreated) await prisma.stockCategory.deleteMany({ where: { code: "thermoses", items: { none: {} } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.studioCustomer.deleteMany({ where: { id: clientId } });
    for (const kind of Object.keys(FILES)) await deleteLocalFile(keyOf(kind as FileKind));
    await prisma.$disconnect();
  });

  it.each(["staff", "dealer"] as const)("%s create: the print size passes, also turned or unreadable; another size creates nothing", async (who) => {
    const before = await prisma.order.count();
    const stock = async () => Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id: variant.thermos } })).stockQuantity);
    const had = await stock();
    await refused(await create(who, [line(variant.thermos, [file("wrong")])]));
    await refused(await create(who, [line(variant.thermos, [file("good")]), line(variant.thermos, [file("big")])]));
    // Typing the file's size does not help: the card's size is fixed.
    await refused(await create(who, [line(variant.thermos, [file("wrong")], [10, 5])]));
    expect(await prisma.order.count()).toBe(before);
    expect(await stock()).toBe(had);
    for (const kind of ["good", "turned", "missing"] as const) await created(await create(who, [line(variant.thermos, [file(kind)])]));
  });

  it("a price preview of a dealer does not read files", async () => {
    as("dealer");
    const res = await createCabinetOrder(req("/api/cabinet/orders", "POST", { dryRun: true, lines: [line(variant.thermos, [file("wrong")])] }));
    expect(res.status).toBe(200);
  });

  it("another UV item whose card fixes the print is held to it too; a client's own thermos takes any size", async () => {
    await refused(await create("staff", [line(variant.bottle, [file("wrong")])]));
    await created(await create("staff", [line(variant.bottle, [file("good")])]));
    const own = line(variant.thermos, [file("wrong")]);
    const uv = { ...own.uv, source: "client", variantId: undefined, clientItem: { description: "Термос" } };
    const before = await prisma.printMethod.findUniqueOrThrow({ where: { code: "uv" } });
    await prisma.printMethod.update({
      where: { code: "uv" },
      data: { settings: { ...(before.settings as object), retailPricePerSqmMdl: 600, minimumZonePriceRetailMdl: 15 } },
    });
    try {
      await created(await create("staff", [{ ...own, uv }]));
    } finally {
      await prisma.printMethod.update({ where: { code: "uv" }, data: { settings: before.settings as Prisma.InputJsonValue } });
    }
  });

  it("while the card lets the order change the size, the file follows the line's size", async () => {
    await setEditable(true);
    try {
      await created(await create("staff", [line(variant.thermos, [file("fits10")], [10, 3.5])]));
      const res = await create("staff", [line(variant.thermos, [file("good")], [10, 3.5])]);
      expect(res.status).toBe(422);
      expect(((await res.json()) as { artwork: { needed: unknown } }).artwork.needed).toEqual({ widthCm: 10, heightCm: 3.5 });
    } finally {
      await setEditable(false);
    }
  });

  it.each(["staff", "dealer"] as const)("%s edit: an untouched old file saves, a new wrong one does not", async (who) => {
    const old = await makeOld(who);
    const kept = { fileId: old.fileId, copies: 1, color: "color" };
    const edited = (files: object[], v = variant.thermos, size?: readonly [number, number]) => [{ ...line(v, files, size), orderLineId: old.lineId }];
    await refused(await save(who, old.id, edited([file("wrong")])));
    // The same file on a line that is new to the order counts as attached now.
    await refused(await save(who, old.id, [line(variant.thermos, [kept])]));
    const ok = await save(who, old.id, edited([kept]));
    expect(ok.status, await ok.clone().text()).toBe(200);
    // Another colour of the same thermos: size and file are as they were.
    const red = await save(who, old.id, edited([kept], variant.red));
    expect(red.status, await red.clone().text()).toBe(200);
    const good = await save(who, old.id, edited([file("good")]));
    expect(good.status, await good.clone().text()).toBe(200);
  });

  it("an old order with a size of its own saves after the card's size was fixed", async () => {
    const old = await makeOld("staff", [10, 5]);
    const kept = { fileId: old.fileId, copies: 1, color: "color" };
    const res = await save("staff", old.id, [{ ...line(variant.thermos, [kept], [10, 5]), orderLineId: old.lineId }]);
    expect(res.status, await res.clone().text()).toBe(200);
    const now = await prisma.orderLine.findFirstOrThrow({ where: { orderId: old.id } });
    expect(parseUvLineData(now.uvLineData)!.zones[0]).toMatchObject({ widthCm: 17, heightCm: 2.5 });
  });

  it("a kept file is checked when its line becomes another item", async () => {
    const order = await created(await create("staff", [line(variant.bottle, [file("good")])]));
    const l = order.orderLines[0]!;
    // Placed before the rule: the file is of another shape.
    await prisma.file.update({ where: { id: l.files[0]!.id }, data: { fileUrl: keyOf("wrong") } });
    await refused(
      await save("staff", order.id, [{ ...line(variant.thermos, [{ fileId: l.files[0]!.id, copies: 1, color: "color" }]), orderLineId: l.id }]),
    );
  });

  it("«Заменить файл»: staff and dealer", async () => {
    const old = await makeOld("dealer");
    const url = `/api/cabinet/orders/${old.id}/lines/${old.lineId}/replace-file`;
    const swap = (kind: FileKind, extra: object = {}) => ({ files: [{ fileName: `${kind}.png`, fileUrl: keyOf(kind) }], ...extra });
    as("dealer");
    await refused(await ownerReplace(req(url, "POST", swap("wrong", { kind: "replace", fileId: old.fileId })), lineCtx(old.id, old.lineId)));
    const ok = await ownerReplace(req(url, "POST", swap("turned", { kind: "replace", fileId: old.fileId })), lineCtx(old.id, old.lineId));
    expect(ok.status, await ok.clone().text()).toBe(200);

    const flag = () => prisma.orderLine.update({ where: { id: old.lineId }, data: { productionStatus: "NEEDS_LAYOUT", layoutIssueReason: "wrong_size" } });
    await flag();
    await refused(await ownerReplace(req(url, "POST", swap("wrong")), lineCtx(old.id, old.lineId)));
    as("staff");
    await refused(await staffReplace(req(url, "POST", swap("wrong")), lineCtx(old.id, old.lineId)));
    const fixed = await staffReplace(req(url, "POST", swap("good")), lineCtx(old.id, old.lineId));
    expect(fixed.status, await fixed.clone().text()).toBe(200);
  });

  it("the file of an extra zone may be replaced by any size", async () => {
    const order = await created(await create("staff", [line(variant.thermos, [file("good", "uv:main")])]));
    const l = order.orderLines[0]!;
    const data = l.uvLineData as { zones: Record<string, unknown>[] };
    data.zones.push({ ...data.zones[0]!, id: "z2", placement: "back", widthCm: 5, heightCm: 5 });
    await prisma.orderLine.update({ where: { id: l.id }, data: { uvLineData: data as unknown as Prisma.InputJsonValue, productionStatus: "NEEDS_LAYOUT" } });
    const second = await prisma.file.create({
      data: { orderId: order.id, orderLineId: l.id, fileName: "z2.png", fileUrl: keyOf("wrong"), copies: 1, color: "color", paperType: "uv:z2" },
    });
    const post = (fileId: string) =>
      staffReplace(req("/x", "POST", { fileId, files: [{ fileName: "wrong.png", fileUrl: keyOf("wrong") }] }), lineCtx(order.id, l.id));
    await refused(await post(l.files[0]!.id));
    const ok = await post(second.id);
    expect(ok.status, await ok.clone().text()).toBe(200);
  });

  it("files added to an order by the plain order route", async () => {
    const order = await created(await create("staff", [line(variant.thermos, [file("good")])]));
    const add = (kind: FileKind) => patchOrder(req(`/api/orders/${order.id}`, "PATCH", { addFiles: [file(kind)] }), ctx(order.id));
    await refused(await add("wrong"));
    expect(await prisma.file.count({ where: { orderId: order.id } })).toBe(1);
    const ok = await add("good");
    expect(ok.status, await ok.clone().text()).toBe(200);
  });
});
