/**
 * The walk-in upload of print.anvi.md (`/`): the server prices the files from
 * the list, keeps the print record and sends photos to the lab; a page opened
 * before the choice existed orders as it did. Route handlers in-process
 * against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PDFDocument } from "pdf-lib";

vi.mock("server-only", () => ({}));
const jar = vi.hoisted(() => ({ admin: null as string | null, customer: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = name === "admin_session" ? jar.admin : name === "customer_session" ? jar.customer : null;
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

import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { saveLocalFile } from "@/lib/local-storage";
import { tiff } from "@/lib/photoCrop/tiffTestKit";
import { normalizedPhoneForDb } from "@/lib/studioClient";
import { POST } from "@/app/api/orders/route";
import { PATCH as patchStaff } from "@/app/api/admin/orders/[id]/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";

const STAMP = `${Date.now()}`.slice(-7);
const PHONE = `+3736${STAMP}`;
const DEALER_PHONE = `+3737${STAMP}`;
let adminId = "";
let dealerId = "";
let ip = 0;

const req = (url: string, method: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", "x-forwarded-for": `10.9.${Number(STAMP) % 200}.${(ip += 1)}` },
    body: JSON.stringify(body),
  });
const key = (name: string) => `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-${name}`;
const photo = { kind: "photo", size: "10x15", finish: "glossy" } as const;
const doc = { kind: "doc", sides: "one" } as const;
const pic = (more: object = {}) => ({ fileName: "a.jpg", fileUrl: key("a.jpg"), copies: 1, color: "color", paperType: "other:10x15", print: photo, ...more });
const pdfOf = async (pages: number) => {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage();
  const fileUrl = key("a.pdf");
  await saveLocalFile(fileUrl, Buffer.from(await d.save()));
  return { fileName: "a.pdf", fileUrl, copies: 1, color: "bw", paperType: "A4", pageCount: pages, print: doc };
};
async function order(files: object[], more: object = {}) {
  const res = await POST(req("/api/orders", "POST", { phone: PHONE, files, ...more }));
  const body = (await res.json()) as { id: string; orderNumber: number; price?: number | null };
  return { status: res.status, body, row: body.id ? await stored(body.id) : null! };
}
const stored = (id: string) =>
  prisma.order.findUniqueOrThrow({ where: { id }, include: { orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } } });
const lei = (row: { price: unknown }) => (row.price == null ? null : Number(row.price));
const quoteOf = (line: { shopLineData: unknown }) => (line.shopLineData as { quote: { mode: string; items: object[] } } | null)?.quote;

describe.skipIf(!isLocalDb)("walk-in print price", () => {
  beforeAll(async () => {
    adminId = (await prisma.user.create({ data: { name: `walkin-price-${STAMP}@anvi.test`, password: await hashPassword("x"), role: "admin" } })).id;
    dealerId = (await prisma.studioCustomer.create({ data: { kind: "INDIVIDUAL", phone: DEALER_PHONE, phoneNormalized: normalizedPhoneForDb(DEALER_PHONE), personName: `walkin dealer ${STAMP}`, isDealer: true } })).id;
  });
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { phone: { in: [PHONE, DEALER_PHONE] } } });
    await prisma.user.deleteMany({ where: { OR: [{ id: adminId }, { studioCustomerId: dealerId }] } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealerId } });
  });

  it("photos and a document: price, records, places; a total in the body means nothing", async () => {
    const { status, body, row } = await order(
      [
        pic({ copies: 3, print: { ...photo, finish: "matte" } }),
        pic({ color: "bw", paperType: "A4", print: { ...photo, size: "polaroid", whole: true } }),
        { ...(await pdfOf(5)), copies: 2, print: { kind: "doc", sides: "two" } },
      ],
      { price: 1, total: 1 },
    );
    expect(status).toBe(201);
    // 3 × 6 + 8 + 2 × (2 sheets × 4 + 2).
    expect([lei(row), body.price, row.source, row.status]).toEqual([46, 46, "studio", "NEW"]);
    expect(Object.keys(body).sort()).toEqual(["id", "orderNumber", "price", "publicToken"]);
    expect(row.orderLines.map((l) => [l.workPlace, l.labStatus, l.manualUnitPriceMdl])).toEqual([["lab", null, 6], ["lab", null, 8], ["workshop", null, 10]]);
    expect(row.orderLines.map((l) => quoteOf(l)!.items[0])).toEqual([
      { size: "10x15", finish: "matte", copies: 3 },
      { size: "polaroid", finish: "glossy", copies: 1, whole: true },
      { format: "A4", color: "bw", sides: "two", pages: 5, copies: 2 },
    ]);
    // What the list decides is stored as the list says.
    expect(row.orderLines[1]!.files[0]).toMatchObject({ paperType: "other:7.5x10", color: "color" });
  });

  it("an A4 picture: a photo or a document", async () => {
    expect(lei((await order([pic({ print: { ...photo, size: "21x30" } })])).row)).toBe(30);
    expect(lei((await order([pic({ paperType: "A4", print: doc })])).row)).toBe(5);
  });

  it("the page count is the file's own; a PDF that is not in storage has no price", async () => {
    const lied = await order([{ ...(await pdfOf(9)), pageCount: 1 }]);
    expect([lei(lied.row), lied.row.orderLines[0]!.files[0]!.pageCount]).toEqual([18, 9]);
    const gone = await order([{ ...(await pdfOf(1)), fileUrl: key("gone.pdf") }]);
    expect([gone.status, lei(gone.row), gone.row.orderLines[0]!.shopLineData]).toEqual([201, null, null]);
  });

  it("one file without a list price: no price on the order, the other keeps its record, the choice is in the notes", async () => {
    const { body, row } = await order([pic(), { ...pic({ fileName: "b.docx", fileUrl: key("b.docx"), paperType: "A4", color: "bw" }), print: { kind: "doc", sides: "two" } }], { notes: "до пятницы" });
    expect([lei(row), body.price, row.notes]).toEqual([null, null, "до пятницы\nДвусторонняя печать: b.docx"]);
    expect(row.orderLines.map((l) => [quoteOf(l)?.mode, l.workPlace])).toEqual([["photo", "lab"], [undefined, "workshop"]]);
  });

  it("a page opened before the choice: accepted without a price, as it was", async () => {
    const { status, body, row } = await order([pic({ print: undefined })]);
    expect([status, lei(row), "price" in body]).toEqual([201, null, false]);
    expect(row.orderLines[0]).toMatchObject({ shopLineData: null, workPlace: "workshop", manualUnitPriceMdl: null });
  });

  it("the same submission again: the same order and price", async () => {
    const submitId = randomUUID();
    const files = [pic({ copies: 4 })];
    const [a, b] = [await order(files, { submitId }), await order(files, { submitId })];
    expect(b.body).toEqual(a.body);
    expect(a.body.price).toBe(24);
  });

  it("more than fifty files and a choice that is not on the list are refused", async () => {
    expect((await order(Array.from({ length: 51 }, () => pic()))).status).toBe(400);
    expect((await order([pic({ print: { ...photo, size: "1x1" } })])).status).toBe(400);
  });

  it("a staff edit: copies and the staff's price reach the record, no site order comes of it", async () => {
    const { row } = await order([pic(), await pdfOf(2)]);
    jar.admin = await createSession(adminId);
    const [p, d] = row.orderLines as [typeof row.orderLines[0], typeof row.orderLines[0]];
    const res = await patchStaff(
      req(`/api/admin/orders/${row.id}`, "PATCH", {
        phone: PHONE,
        notes: "",
        price: 45,
        status: "NEW",
        lines: [
          { orderLineId: p.id, productType: "paper_print", manualUnitPriceMdl: 7, files: [{ fileId: p.files[0]!.id, copies: 5 }] },
          { orderLineId: d.id, productType: "paper_print", manualUnitPriceMdl: 10, files: [{ fileId: d.files[0]!.id, color: "color" }] },
        ],
      }),
      { params: Promise.resolve({ id: row.id }) },
    );
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    const after = await stored(row.id);
    expect([lei(after), after.source]).toEqual([45, "studio"]);
    expect(after.orderLines.map((l) => [l.workPlace, (l.shopLineData as { total: number }).total, quoteOf(l)!.items[0]])).toEqual([
      ["lab", 35, { size: "10x15", finish: "glossy", copies: 5 }],
      ["workshop", 10, { format: "A4", color: "color", sides: "one", pages: 2, copies: 1 }],
    ]);
    // In work: the photo waits for the lab's next shipment.
    await patchOrder(req(`/api/orders/${row.id}`, "PATCH", { status: "SENT_TO_WORKSHOP" }), { params: Promise.resolve({ id: row.id }) });
    expect((await stored(row.id)).orderLines.map((l) => l.labStatus)).toEqual(["QUEUED", null]);
    jar.admin = null;
  });

  /** The wizard's save of one line. */
  async function staffSave(row: Awaited<ReturnType<typeof stored>>, file: object, line: object = {}, more: object = {}) {
    jar.admin = await createSession(adminId);
    const l = row.orderLines[0]!;
    const body = { phone: row.phone, notes: row.notes, price: lei(row), status: "NEW", lines: [{ orderLineId: l.id, productType: "paper_print", ...line, files: [{ fileId: l.files[0]!.id, ...file }] }], ...more };
    const res = await patchStaff(req(`/api/admin/orders/${row.id}`, "PATCH", body), { params: Promise.resolve({ id: row.id }) });
    jar.admin = null;
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    return stored(row.id);
  }
  const shape = (row: Awaited<ReturnType<typeof stored>>) => {
    const l = row.orderLines[0]!;
    return [l.workPlace, quoteOf(l)?.items[0] ?? null];
  };

  it("staff turn a document into a magnet, the magnet into a photo on paper, that into a document", async () => {
    const { row } = await order([pic({ paperType: "A4", print: doc })]);
    expect(shape(row)[0]).toBe("workshop");
    const magnet = await staffSave(row, { paperType: "other:10x15", photoMagnet: { size: "10x15", finish: "matte" } }, { manualUnitPriceMdl: 35 }, { price: 35 });
    expect([lei(magnet), ...shape(magnet)]).toEqual([35, "lab", { size: "10x15", finish: "matte", copies: 1, magnet: true }]);
    const paper = await staffSave(magnet, { photoMagnet: null });
    expect(shape(paper)).toEqual(["lab", { size: "10x15", finish: "matte", copies: 1 }]);
    const a4 = await staffSave(paper, { paperType: "A4" });
    expect(shape(a4)).toEqual(["workshop", null]);
    // A plain photo size on a document says no finish: a workshop line, as any staff line of that size.
    const { row: second } = await order([pic({ paperType: "A4", print: doc })]);
    expect(shape(await staffSave(second, { paperType: "other:10x15" }))).toEqual(["workshop", null]);
  });

  it("a TIFF of three pages: three pages as a document, no price as a photo", async () => {
    const fileUrl = key("scan.tif");
    await saveLocalFile(fileUrl, Buffer.from(tiff([0, 0, 0])));
    const scan = (more: object) => ({ ...pic({ fileName: "scan.tif", fileUrl, paperType: "A4", print: doc }), ...more });
    const counted = await order([scan({ pageCount: 1 })]);
    expect([lei(counted.row), counted.row.orderLines[0]!.files[0]!.pageCount]).toEqual([15, 3]);
    expect(lei((await order([scan({})])).row)).toBeNull();
    const asPhoto = await order([scan({ pageCount: 1, paperType: "other:10x15", print: photo })]);
    expect([lei(asPhoto.row), ...shape(asPhoto.row), asPhoto.row.notes]).toEqual([null, "workshop", null, "Фото · 10×15 · глянцевая: scan.tif"]);
  });

  it("a picture is priced by a name with its extension, and not without one", async () => {
    expect(lei((await order([pic({ fileName: "1000012345.jpg", fileUrl: key("1000012345.jpg") })])).row)).toBe(6);
    expect(lei((await order([pic({ fileName: "1000012345", fileUrl: key("1000012345") })])).row)).toBeNull();
  });

  it("the phone of a dealer: no price, the record for the lab without lei, and an answer like any other", async () => {
    const files = [pic(), await pdfOf(2)];
    const { status, body, row } = await order(files, { phone: DEALER_PHONE });
    expect([status, body.price, lei(row), row.clientId]).toEqual([201, null, null, dealerId]);
    expect(Object.keys(body).sort()).toEqual(["id", "orderNumber", "price", "publicToken"]);
    expect(row.orderLines.map((l) => [l.workPlace, l.manualUnitPriceMdl, (l.shopLineData as { total: null }).total])).toEqual([["lab", null, null], ["workshop", null, null]]);
    // «Без цены» holds the order back until the studio prices it.
    jar.admin = await createSession(adminId);
    const ready = () => patchOrder(req(`/api/orders/${row.id}`, "PATCH", { status: "WORKSHOP_PRINTING" }), { params: Promise.resolve({ id: row.id }) });
    const refused = await ready();
    expect([refused.status, ((await refused.json()) as { code?: string }).code]).toEqual([409, "price_required"]);
    jar.admin = null;
  });

  it("a PDF stored as such and named as a picture is priced by its pages", async () => {
    const long = await pdfOf(100);
    const { row } = await order([{ ...long, fileName: "scan.jpg", pageCount: 1 }]);
    expect([lei(row), row.orderLines[0]!.files[0]!.pageCount]).toEqual([200, 100]);
  });

  it("duplex A4 made A5 by staff: both sides stay in the notes, once", async () => {
    const { row } = await order([{ ...(await pdfOf(4)), print: { kind: "doc", sides: "two" } }], { notes: "до пятницы" });
    const a5 = await staffSave(row, { paperType: "A5" });
    expect([a5.notes, ...shape(a5)]).toEqual(["до пятницы\nДвусторонняя печать: a.pdf", "workshop", null]);
    expect((await staffSave(a5, { copies: 2 })).notes).toBe(a5.notes);
    // The quick size change in the orders list does the same.
    const { row: quick } = await order([{ ...(await pdfOf(4)), print: { kind: "doc", sides: "two" } }]);
    jar.admin = await createSession(adminId);
    const res = await patchOrder(req(`/api/orders/${quick.id}`, "PATCH", { updateFiles: [{ id: quick.orderLines[0]!.files[0]!.id, paperType: "A5" }] }), { params: Promise.resolve({ id: quick.id }) });
    jar.admin = null;
    expect([res.status, (await stored(quick.id)).notes]).toEqual([200, "Двусторонняя печать: a.pdf"]);
  });

  it("a cabinet order keeps its notes as they were typed", async () => {
    const user = await prisma.user.create({ data: { name: `walkin-dealer-${STAMP}@anvi.test`, role: "customer", password: await hashPassword("x"), studioCustomerId: dealerId } });
    jar.customer = await createSession(user.id);
    const plain = await order([pic()]);
    const typed = await order([pic()], { notes: "мои пожелания" });
    jar.customer = null;
    expect([plain.status, plain.row.notes, lei(plain.row), typed.row.notes]).toEqual([201, null, null, "мои пожелания"]);
  });
});
