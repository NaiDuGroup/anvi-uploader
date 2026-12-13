/**
 * Generated layouts (`uploads/…-notebook-layout-<ms>.png`) are named
 * `<order>-<line>_<item>_<SKU>[_<side>][_<n>].png` in `File.fileName`
 * (`renameGeneratedLayoutsInTx`): on create (public form, cabinet, staff,
 * storefront), on a repeat, when the line's item, file or position changes, on
 * a file replace and after a trip through the library. Uploaded files keep
 * their names.
 *
 * Route handlers run in-process against a LOCAL database (refuses any other
 * DATABASE_URL). Run with
 * `npx vitest run --config vitest.integration.config.ts tests/integration/generated-layout-names.test.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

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
import { POST as createPublicOrder } from "@/app/api/orders/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as editAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { PATCH as patchNotebookLayout } from "@/app/api/admin/orders/[id]/notebook-layout/route";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { PUT as putCabinetOrder } from "@/app/api/cabinet/orders/[id]/route";
import { POST as ownerReplace } from "@/app/api/cabinet/orders/[id]/lines/[lineId]/replace-file/route";
import { createOrderWithResolvedLines } from "@/lib/orderCreate/orderLines";
import { saveOrderFileToLibrary } from "@/lib/library/libraryService";
import { deleteLocalFile, saveLocalFile } from "@/lib/local-storage";
import { createPenCatalogItem } from "@/lib/pen/penCatalogWrite";
import { PEN_ATTRIBUTE_DEFAULTS } from "@/lib/pen/penVariantAttributes";
import { cleanupTestMugs, createTestMug } from "./mugSeed";
import { cleanupTestNotebook, createTestNotebook } from "./notebookSeed";

const layout = {
  templateId: "text_photo" as const,
  text: "",
  fontFamily: "Roboto",
  textColor: "#000000",
  backgroundColor: "transparent",
  photoUrls: [] as string[],
  photoSettings: [] as Array<{ fitMode: "cover" | "contain"; alignment: "left" | "center" | "right" }>,
};

function req(method: string, body: unknown): NextRequest {
  return new NextRequest("http://localhost/x", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const stamp = `${Date.now()}`.slice(-7);
const T = 1796997067130;
const NB = `notebook-layout-${T}.png`;
const NB2 = `notebook-layout-${T + 1}.png`;
/** Storage key as `POST /api/upload-url` builds it. */
const key = (name: string) => `uploads/${T}-abCD_-12-${name}`;

interface OrderJson {
  id: string;
  orderNumber: number;
  files: { id: string; fileName: string; fileUrl: string }[];
  orderLines: { id: string; files: { id: string; fileName: string }[] }[];
}

describe.skipIf(!isLocalDb)("integration: generated layout file names", () => {
  let fruti: string;
  let iris: string;
  let mug: string;
  let pen: string;
  let shirt: { itemId: string; m: string; l: string };
  let customerId: string;
  let dealer: { id: string; token: string };
  let staff: { id: string; token: string };
  const phone = `+3735${stamp}1`;
  const sku = (code: string) => `IT${code}-${stamp}`;
  const FRUTI = `blocnotes-fruti-oliv_${sku("F")}`;
  const IRIS = `carnet-iris-rosu_${sku("I")}`;
  const MUG = `cana-buks-neagra_${sku("M")}`;
  const PEN = `pix-talbot-rosu_${sku("P")}`;

  beforeAll(async () => {
    const label = async (id: string, nameRo: string, code: string): Promise<string> => {
      const v = await prisma.stockVariant.update({ where: { id }, data: { sku: sku(code) }, select: { itemId: true } });
      await prisma.stockItem.update({ where: { id: v.itemId }, data: { nameRo, nameRu: `Товар ${code}`, sku: sku(code) } });
      return id;
    };
    fruti = await label((await createTestNotebook(100, "IT-GLN-F")).id, "Blocnotes FRUTI oliv", "F");
    iris = await label((await createTestNotebook(100, "IT-GLN-I")).id, "Carnet IRIS ro\u015fu", "I");
    mug = await label((await createTestMug(100, { sellPrice: 100, skuPrefix: "IT-GLN-M" })).id, "Cană BUKS neagră", "M");
    const p = await prisma.$transaction((tx) =>
      createPenCatalogItem(
        tx,
        {
          sku: `IT-GLN-P-${stamp}`,
          nameRo: "IT Pen",
          nameRu: "IT Pen",
          nameEn: "IT Pen",
          stockQuantity: 100,
          sellPrice: null,
          dealerPrice: null,
          purchaseCost: null,
          imageUrl: null,
          ...PEN_ATTRIBUTE_DEFAULTS,
          isActive: true,
          sortOrder: 0,
          internalNotes: null,
        },
        null,
      ),
    );
    pen = await label(p.id, "Pix TALBOT roșu", "P");
    const tshirts = await prisma.stockCategory.findFirstOrThrow({ where: { code: "tshirts" } });
    const item = await prisma.stockItem.create({
      data: {
        categoryId: tshirts.id,
        sku: sku("T"),
        nameRo: "Tricou DOGO",
        nameRu: "Футболка DOGO",
        nameEn: "T-shirt DOGO",
        variants: { create: [{ sku: sku("T") + "-M" }, { sku: sku("T") + "-L" }] },
      },
      include: { variants: { orderBy: { sku: "asc" } } },
    });
    shirt = { itemId: item.id, l: item.variants[0]!.id, m: item.variants[1]!.id };
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone, personName: `IT layout names ${stamp}`, isDealer: true },
    });
    customerId = customer.id;
    const d = await prisma.user.create({
      data: { name: `it-gln-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: customerId },
    });
    dealer = { id: d.id, token: await createSession(d.id) };
    const s = await prisma.user.create({
      data: { name: `it-gln-staff-${stamp}@anvi.test`, role: "admin", password: hashPassword("x") },
    });
    staff = { id: s.id, token: await createSession(s.id) };
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { OR: [{ clientId: customerId }, { phone }] } });
    await cleanupTestNotebook(fruti);
    await cleanupTestNotebook(iris);
    await cleanupTestMugs([mug, pen]);
    await prisma.stockItem.delete({ where: { id: shirt.itemId } });
    await prisma.user.deleteMany({ where: { id: { in: [dealer.id, staff.id] } } });
    await prisma.studioCustomer.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    cookieJar.customer = null;
    cookieJar.admin = null;
  });

  const file = (name: string, fileUrl = key(name)) => ({ fileName: name, fileUrl, copies: 1, color: "color" as const });
  const nbLine = (f = file(NB), notebookProductId = fruti) => ({
    productType: "notebook",
    notebookProductId,
    notebookLayoutData: layout,
    files: [f],
  });

  async function ok(res: Response, status: number): Promise<OrderJson> {
    const body = (await res.json()) as OrderJson;
    expect(res.status, JSON.stringify(body)).toBe(status);
    return body;
  }
  async function staffOrder(lines: unknown[]): Promise<OrderJson> {
    cookieJar.admin = staff.token;
    return ok(await createAdminOrder(req("POST", { phone, lines })), 201);
  }
  const names = async (orderId: string) =>
    (
      await prisma.orderLine.findMany({
        where: { orderId },
        orderBy: { sortOrder: "asc" },
        select: { files: { select: { fileName: true }, orderBy: { fileUrl: "asc" } } },
      })
    ).map((l) => l.files.map((f) => f.fileName));
  const editChanges = async (orderId: string) =>
    (await prisma.orderLog.findMany({ where: { orderId, field: "order_structure" }, orderBy: { createdAt: "asc" } })).flatMap(
      (l) => (l.metadata as { changes: { kind: string }[] }).changes.map((c) => c.kind),
    );

  it("staff create: mug, pen and notebook lines; an uploaded file and the storage keys stay", async () => {
    const o = await staffOrder([
      { productType: "mug", mugProductId: mug, mugLayoutData: layout, files: [file(`mug-layout-${T}.png`)] },
      { productType: "pen", penProductId: pen, penLayoutData: layout, files: [file(`pen-layout-${T}.png`)] },
      nbLine(),
      nbLine(file("11437-1_logo клиента.png")),
    ]);
    const n = o.orderNumber;
    const expected = [[`${n}-1_${MUG}.png`], [`${n}-2_${PEN}.png`], [`${n}-3_${FRUTI}.png`], ["11437-1_logo клиента.png"]];
    expect(await names(o.id)).toEqual(expected);
    expect(o.orderLines.map((l) => l.files.map((f) => f.fileName))).toEqual(expected);
    expect(o.files.map((f) => f.fileUrl).sort()).toEqual(
      [`mug-layout-${T}.png`, `pen-layout-${T}.png`, NB, "11437-1_logo клиента.png"].map((x) => key(x)).sort(),
    );
  });

  it("storefront create: card, flyer and apparel sides; a T-shirt of one size has the variant SKU", async () => {
    const garment = {
      garmentProductId: `${shirt.itemId}:alb`,
      stockItemId: shirt.itemId,
      kind: "tshirt",
      name: "Tricou DOGO",
      names: { ro: "Tricou DOGO", ru: "Футболка DOGO", en: "" },
      colorName: "белый",
      colorHex: null,
    };
    const shirtLine = (variantIds: string[]) => ({
      input: {
        productType: "dtf_apparel",
        files: (["front", "back"] as const).map((z) => file(`apparel-tricou-dogo-${z}-${T}.png`)),
      },
      dtfExtras: {
        dtfLineData: {
          version: 1,
          garment,
          sizes: variantIds.map((garmentVariantId) => ({ garmentVariantId, size: "M", quantity: 1, unitSellPriceMdl: 0, unitCostMdl: 0 })),
          zones: [],
          consumption: {},
          pricing: {},
          costs: {},
        },
      },
    });
    const sheet = (productType: string, kind: string, sides: string[]) => ({
      input: { productType, files: sides.map((x) => file(`${kind}-${x}-${T}.png`, `shop-orders/${T}-abCD_-12-${kind}-${x}-${T}.png`)) },
    });
    const o = await createOrderWithResolvedLines({
      order: { phone, publicToken: `it-gln-${stamp}`, expiresAt: new Date(Date.now() + 86_400_000) },
      resolved: [
        shirtLine([shirt.m]),
        shirtLine([shirt.m, shirt.l]),
        sheet("business_card", "card", ["front", "back"]),
        sheet("flyer", "flyer", ["front"]),
      ] as never,
      actorId: null,
      skipStock: true,
    });
    const n = o.orderNumber;
    expect(o.orderLines.map((l) => l.files.map((f) => f.fileName).sort())).toEqual([
      [`${n}-1_tricou-dogo-alb_${sku("T")}-M_back.png`, `${n}-1_tricou-dogo-alb_${sku("T")}-M_front.png`],
      [`${n}-2_tricou-dogo-alb_${sku("T")}_back.png`, `${n}-2_tricou-dogo-alb_${sku("T")}_front.png`],
      [`${n}-3_card_back.png`, `${n}-3_card_front.png`],
      [`${n}-4_flyer_front.png`],
    ]);
  });

  it("repeat: the new order's number, from the order's key and from a library copy", async () => {
    const first = await staffOrder([nbLine()]);
    await saveLocalFile(key(NB), Buffer.from("png"));
    const saved = await saveOrderFileToLibrary({ fileId: first.files[0]!.id, clientId: null, actorId: staff.id });
    if (!saved.ok) throw new Error(saved.error);
    const lib = await prisma.libraryFile.findUniqueOrThrow({ where: { id: saved.item.id } });
    try {
      expect(lib.storageKey.endsWith(`-${NB}`)).toBe(true);
      const old = first.files[0]!.fileName;
      for (const fileUrl of [key(NB), lib.storageKey]) {
        const repeat = await staffOrder([nbLine(file("логотип.png")), nbLine(file(old, fileUrl))]);
        expect(repeat.orderNumber).not.toBe(first.orderNumber);
        expect(await names(repeat.id)).toEqual([["логотип.png"], [`${repeat.orderNumber}-2_${FRUTI}.png`]]);
      }
    } finally {
      await prisma.libraryFile.delete({ where: { id: lib.id } });
      await deleteLocalFile(lib.storageKey);
      await deleteLocalFile(key(NB));
    }
  });

  it("public form: «Другой блокнот» gets the kind, two layouts become two lines; cabinet order", async () => {
    cookieJar.customer = dealer.token;
    const other = await ok(
      await createPublicOrder(
        req("POST", { phone, productType: "notebook", notebookOther: true, notebookLayoutData: layout, files: [file(NB)] }),
      ),
      201,
    );
    expect(await names(other.id)).toEqual([[`${other.orderNumber}-1_notebook.png`]]);

    const multi = await ok(
      await createPublicOrder(req("POST", { phone, lines: [{ ...nbLine(), files: [file(NB2), file(NB)] }] })),
      201,
    );
    expect(await names(multi.id)).toEqual([[`${multi.orderNumber}-1_${FRUTI}.png`], [`${multi.orderNumber}-2_${FRUTI}.png`]]);

    const cab = await ok(await createCabinetOrder(req("POST", { lines: [nbLine()] })), 201);
    const { orderNumber } = await prisma.order.findUniqueOrThrow({ where: { id: cab.id }, select: { orderNumber: true } });
    expect(await names(cab.id)).toEqual([[`${orderNumber}-1_${FRUTI}.png`]]);
  });

  it("staff edit: item, order of lines and a deleted line rename files without a file change in the history", async () => {
    type Ref = { orderLineId: string; fileId: string };
    const o = await staffOrder([nbLine(), nbLine(file("a.png")), nbLine(file(NB2), iris)]);
    const n = o.orderNumber;
    const [a, plain, b] = o.orderLines.map((l) => ({ orderLineId: l.id, fileId: l.files[0]!.id })) as [Ref, Ref, Ref];
    const save = async (...lines: [Ref, string][]) => {
      cookieJar.admin = staff.token;
      return ok(
        await editAdminOrder(
          req("PATCH", {
            phone,
            lines: lines.map(([r, notebookProductId]) => ({
              orderLineId: r.orderLineId,
              productType: "notebook",
              notebookProductId,
              files: [{ fileId: r.fileId }],
            })),
          }),
          ctx(o.id),
        ),
        200,
      );
    };

    // An order from before this feature: a save renames, the history says nothing about files.
    await prisma.file.update({ where: { id: a.fileId }, data: { fileName: NB } });
    const same = await save([a, fruti], [plain, fruti], [b, iris]);
    expect(same.orderLines.map((l) => l.files[0]!.fileName)).toEqual([`${n}-1_${FRUTI}.png`, "a.png", `${n}-3_${IRIS}.png`]);

    await save([b, iris], [plain, fruti], [a, fruti]);
    expect(await names(o.id)).toEqual([[`${n}-1_${IRIS}.png`], ["a.png"], [`${n}-3_${FRUTI}.png`]]);

    await save([b, iris], [a, iris]);
    expect(await names(o.id)).toEqual([[`${n}-1_${IRIS}.png`], [`${n}-2_${IRIS}.png`]]);

    const kinds = await editChanges(o.id);
    expect(kinds).toEqual(expect.arrayContaining(["line_removed", "line_product"]));
    expect(kinds).not.toContain("line_files");
  });

  it("dealer edit: a new layout is named and the history has the final names", async () => {
    cookieJar.customer = dealer.token;
    const { id } = await ok(await createCabinetOrder(req("POST", { lines: [nbLine()] })), 201);
    const before = await prisma.order.findUniqueOrThrow({ where: { id }, include: { orderLines: true } });
    const name = `${before.orderNumber}-1_${FRUTI}.png`;
    const res = await putCabinetOrder(
      req("PUT", { lines: [{ ...nbLine(file(NB2), iris), orderLineId: before.orderLines[0]!.id }] }),
      ctx(id),
    );
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    const next = `${before.orderNumber}-1_${IRIS}.png`;
    expect(await names(id)).toEqual([[next]]);
    const log = await prisma.orderLog.findFirstOrThrow({ where: { orderId: id, action: "dealer_edited" } });
    expect((log.metadata as { changes: unknown[] }).changes).toContainEqual(
      expect.objectContaining({ kind: "line_files", added: [next], removed: [name] }),
    );
  });

  it("owner replace, layout save, added and removed file", async () => {
    cookieJar.customer = dealer.token;
    const { id } = await ok(await createCabinetOrder(req("POST", { lines: [nbLine(file("logo.png"))] })), 201);
    const { orderNumber: n, orderLines } = await prisma.order.findUniqueOrThrow({ where: { id }, include: { orderLines: true } });

    const replaced = await ownerReplace(
      req("POST", { kind: "replace", files: [{ fileName: NB2, fileUrl: key(NB2) }] }),
      { params: Promise.resolve({ id, lineId: orderLines[0]!.id }) },
    );
    const text = await replaced.text();
    expect(replaced.status, text).toBe(200);
    expect(text).toContain(`${n}-1_${FRUTI}.png`);
    const log = await prisma.orderLog.findFirstOrThrow({ where: { orderId: id, action: "line_file_replaced" } });
    expect([log.oldValue, log.newValue]).toEqual(["logo.png", `${n}-1_${FRUTI}.png`]);

    cookieJar.admin = staff.token;
    const saved = await patchNotebookLayout(
      req("PATCH", { notebookLayoutData: layout, fileUrl: key(NB), fileName: NB, notebookProductId: iris }),
      ctx(id),
    );
    expect(saved.status).toBe(200);
    expect(await names(id)).toEqual([[`${n}-1_${IRIS}.png`]]);

    // Two layouts on one line: numbered by time; the second becomes the only one when the first goes.
    await ok(await patchOrder(req("PATCH", { addFiles: [file(NB2)] }), ctx(id)), 200);
    expect(await names(id)).toEqual([[`${n}-1_${IRIS}.png`, `${n}-1_${IRIS}_2.png`]]);
    const first = await prisma.file.findFirstOrThrow({ where: { orderId: id, fileUrl: key(NB) } });
    const left = await ok(await patchOrder(req("PATCH", { removeFileIds: [first.id] }), ctx(id)), 200);
    expect(left.files.map((f) => [f.fileName, f.fileUrl])).toEqual([[`${n}-1_${IRIS}.png`, key(NB2)]]);
  });
});
