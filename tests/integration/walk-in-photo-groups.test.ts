/**
 * Photos of one walk-in upload in one position (`walkInLines`): up to 300 files
 * in an order of at most 50 positions, and what the studio does with such a
 * position afterwards. Route handlers in-process against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { NextRequest } from "next/server";
import { unzipSync } from "fflate";
import sharp from "sharp";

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
import { normalizedPhoneForDb } from "@/lib/studioClient";
import { POST } from "@/app/api/orders/route";
import { POST as createStaff } from "@/app/api/admin/orders/route";
import { PATCH as patchStaff } from "@/app/api/admin/orders/[id]/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { POST as flagRoute } from "@/app/api/orders/[id]/lines/[lineId]/layout-issue/route";
import { POST as replaceRoute } from "@/app/api/orders/[id]/lines/[lineId]/replace-file/route";
import { POST as setPlace } from "@/app/api/admin/orders/[id]/lines/[lineId]/place/route";
import { POST as startWork } from "@/app/api/admin/orders/[id]/start-work/route";
import { POST as previewMerge } from "@/app/api/admin/orders/merge/preview/route";
import { POST as merge } from "@/app/api/admin/orders/merge/route";
import { GET as orderZip } from "@/app/api/download/order/[orderId]/route";
import { fetchOrdersData } from "@/lib/fetchOrders";
import { fetchWorkshopBoardData } from "@/lib/fetchWorkshopBoardData";
import { LAB_LINE_SELECT, lineFingerprint } from "@/lib/photoLab/shipments";
import { planLabLine } from "@/lib/photoLab/labFiles";

const STAMP = `${Date.now()}`.slice(-7);
const PHONE = `+3736${STAMP}`;
const DEALER_PHONE = `+3737${STAMP}`;
let adminId = "";
let dealerId = "";
let ip = 0;

const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json", "x-forwarded-for": `10.8.${Number(STAMP) % 200}.${(ip += 1)}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });
const key = (name: string) => `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-${name}`;
const photo = { kind: "photo", size: "10x15", finish: "glossy" } as const;
const pic = (name: string, more: object = {}) => ({ fileName: name, fileUrl: key(name), copies: 1, color: "color", paperType: "other:10x15", print: photo, ...more });
const pics = (n: number, more: object = {}, prefix = "p") => Array.from({ length: n }, (_, i) => pic(`${prefix}${i}.jpg`, more));
const word = (i: number) => ({ fileName: `d${i}.docx`, fileUrl: key(`d${i}.docx`), copies: 1, color: "bw", paperType: "A4", print: { kind: "doc", sides: "one" } });
const post = async (files: object[], more: object = {}) => {
  const res = await POST(req("/api/orders", "POST", { phone: PHONE, files, ...more }));
  return { status: res.status, body: (await res.json()) as { id: string; code?: string; price?: number | null } };
};
const stored = (id: string) => prisma.order.findUniqueOrThrow({ where: { id }, include: { orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } } });
type Row = Awaited<ReturnType<typeof stored>>;
type Line = Row["orderLines"][number];
async function order(files: object[], more: object = {}): Promise<Row> {
  const { status, body } = await post(files, more);
  expect(status, JSON.stringify(body)).toBe(201);
  return stored(body.id);
}
interface RecordView {
  total: number | null;
  quote: { items: { size: string; finish: string; copies: number }[] };
  printItems: { fileKey: string; total: number | null }[];
}
const record = (l: { shopLineData: unknown }) => l.shopLineData as RecordView;
/** The record and the files say the same: every file once, its copies, the sum. */
function expectInStep(l: Line, unit: number | null = l.manualUnitPriceMdl) {
  const r = record(l);
  const copies = new Map(l.files.map((f) => [f.fileUrl, f.copies]));
  expect(r.printItems.map((p) => p.fileKey).sort()).toEqual([...copies.keys()].sort());
  expect(r.quote.items.map((q) => q.copies)).toEqual(r.printItems.map((p) => copies.get(p.fileKey)));
  const all = l.files.reduce((n, f) => n + f.copies, 0);
  expect(r.total).toBe(unit === null ? null : Math.round(unit * all * 100) / 100);
}
const wizardFile = (f: Line["files"][number], more: object = {}) => ({ fileId: f.id, copies: f.copies, color: f.color, paperType: f.paperType, ...more });
async function staffSave(row: Row, lines: object[], price: number | null = null) {
  const res = await patchStaff(req(`/api/admin/orders/${row.id}`, "PATCH", { phone: row.phone, notes: row.notes, price, status: row.status, lines }), ctx({ id: row.id }));
  expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
  return stored(row.id);
}

describe.skipIf(!isLocalDb)("walk-in photos in one position", () => {
  const before = process.env.R2_ACCOUNT_ID;
  beforeAll(async () => {
    process.env.R2_ACCOUNT_ID = "local-dev";
    adminId = (await prisma.user.create({ data: { name: `walkin-groups-${STAMP}@anvi.test`, password: await hashPassword("x"), role: "admin" } })).id;
    dealerId = (await prisma.studioCustomer.create({ data: { kind: "INDIVIDUAL", phone: DEALER_PHONE, phoneNormalized: normalizedPhoneForDb(DEALER_PHONE), personName: `walkin groups ${STAMP}`, isDealer: true } })).id;
    jar.admin = await createSession(adminId);
  });
  afterAll(async () => {
    if (before === undefined) delete process.env.R2_ACCOUNT_ID;
    else process.env.R2_ACCOUNT_ID = before;
    await prisma.order.deleteMany({ where: { phone: { in: [PHONE, DEALER_PHONE] } } });
    await prisma.user.deleteMany({ where: { id: adminId } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealerId } });
  });

  it("120 photos of two finishes and a polaroid: three positions for the lab, priced per copy", async () => {
    const row = await order([...pics(60, { copies: 2 }), ...pics(59, { print: { ...photo, finish: "matte" } }, "m"), pic("x.jpg", { print: { ...photo, size: "polaroid" } })]);
    expect(row.orderLines.map((l) => [l.files.length, l.workPlace, l.manualUnitPriceMdl])).toEqual([[60, "lab", 6], [59, "lab", 6], [1, "lab", 8]]);
    expect(Number(row.price)).toBe(120 * 6 + 59 * 6 + 8);
    row.orderLines.forEach((l) => expectInStep(l));
  });

  it("300 photos are one position, and it is quick", async () => {
    const files = pics(300);
    const at = Date.now();
    const row = await order(files);
    console.log(`300 photos: ${Date.now() - at} ms`);
    expect([row.orderLines.length, row.orderLines[0]!.files.length, Number(row.price)]).toEqual([1, 300, 1800]);
    expect(record(row.orderLines[0]!).printItems.map((p) => p.fileKey)).toEqual(files.map((f) => f.fileUrl));
    expectInStep(row.orderLines[0]!);
  });

  it("limits: 301 files, 51 documents; 50 positions with 250 photos among them pass", async () => {
    expect(await post(pics(301))).toMatchObject({ status: 400, body: { code: "too_many_order_files" } });
    expect(await post(Array.from({ length: 51 }, (_, i) => word(i)))).toMatchObject({ status: 400, body: { code: "too_many_order_lines" } });
    expect(await post([...pics(1), ...Array.from({ length: 50 }, (_, i) => word(i))])).toMatchObject({ status: 400 });
    const row = await order([...pics(250), ...Array.from({ length: 49 }, (_, i) => word(i))]);
    expect([row.orderLines.length, row.price]).toEqual([50, null]);
  });

  it("the same submission again is the same order", async () => {
    const [submitId, files] = [randomUUID(), pics(120)];
    const [a, b] = [await post(files, { submitId }), await post(files, { submitId })];
    expect([b.body.id, a.status, b.status]).toEqual([a.body.id, 201, 201]);
  });

  it("the phone of a dealer: no price, the record without lei, the lab as ever", async () => {
    const row = await order(pics(20), { phone: DEALER_PHONE });
    expect([row.price, row.orderLines.length, row.orderLines[0]!.workPlace]).toEqual([null, 1, "lab"]);
    expectInStep(row.orderLines[0]!, null);
    // The studio names a price in the wizard.
    const priced = await staffSave(row, [{ orderLineId: row.orderLines[0]!.id, productType: "paper_print", manualUnitPriceMdl: 4, files: row.orderLines[0]!.files.map((f) => wizardFile(f)) }], 80);
    expect([priced.orderLines.length, Number(priced.price)]).toEqual([1, 80]);
    expectInStep(priced.orderLines[0]!, 4);
  });

  it("a staff edit of 120 photos: one position with every file, its record, finish and place", async () => {
    const row = await order(pics(120, { copies: 2, print: { ...photo, finish: "matte" } }));
    const l = row.orderLines[0]!;
    const same = await staffSave(row, [{ orderLineId: l.id, productType: "paper_print", manualUnitPriceMdl: 6, files: l.files.map((f) => wizardFile(f)) }], 1440);
    expect(same.orderLines.map((x) => [x.id, x.files.length, x.workPlace])).toEqual([[l.id, 120, "lab"]]);
    expectInStep(same.orderLines[0]!);
    expect(same.orderLines[0]!.shopLineData).toEqual(l.shopLineData);
    // All of them another size.
    const bigger = await staffSave(same, [{ orderLineId: l.id, productType: "paper_print", manualUnitPriceMdl: 9, files: l.files.map((f) => wizardFile(f, { paperType: "other:13x18" })) }], 2160);
    expect([bigger.orderLines.length, new Set(bigger.orderLines[0]!.files.map((f) => f.paperType))]).toEqual([1, new Set(["other:13x18"])]);
    expect(new Set(record(bigger.orderLines[0]!).quote.items.map((q) => `${q.size} ${q.finish}`))).toEqual(new Set(["13x18 matte"]));
    expectInStep(bigger.orderLines[0]!, 9);
  });

  it("some photos given another size are a position of their own and keep the finish", async () => {
    const row = await order(pics(8, { print: { ...photo, finish: "matte" } }));
    const l = row.orderLines[0]!;
    const next = await staffSave(row, [{ orderLineId: l.id, productType: "paper_print", manualUnitPriceMdl: 6, files: l.files.map((f, i) => wizardFile(f, i < 3 ? { paperType: "other:13x18" } : {})) }], 48);
    expect(next.orderLines.map((x) => x.files.length).sort()).toEqual([3, 5]);
    for (const x of next.orderLines) {
      expect([x.workPlace, new Set(record(x).quote.items.map((q) => q.finish))]).toEqual(["lab", new Set(["matte"])]);
      expectInStep(x);
    }
    // Rows of the wizard that changed come as lines of their own: the same.
    const again = await order(pics(3, { print: { ...photo, finish: "matte" } }));
    const a = again.orderLines[0]!;
    const split = await staffSave(
      again,
      [
        { orderLineId: a.id, productType: "paper_print", manualUnitPriceMdl: 6, files: a.files.slice(0, 2).map((f) => wizardFile(f)) },
        { productType: "paper_print", manualUnitPriceMdl: 9, files: [wizardFile(a.files[2]!, { paperType: "other:13x18" })] },
      ],
      21,
    );
    expect(split.orderLines.map((x) => [x.files.length, x.workPlace, record(x).quote.items[0]!.finish])).toEqual([[2, "lab", "matte"], [1, "lab", "matte"]]);
  });

  const list = { productType: "paper_print", manualUnitPriceMdl: null };
  const prices = (row: Row) => [row.price === null ? null : Number(row.price), ...row.orderLines.map((l) => [l.files.length, l.files[0]!.paperType, l.manualUnitPriceMdl])];

  it("the list price of a position of 120 follows its size; a typed one stays; off the list there is none", async () => {
    const row = await order(pics(120, { copies: 10 }));
    const l = row.orderLines[0]!;
    const all = (paperType: string) => l.files.map((f) => wizardFile(f, { paperType }));
    const bigger = await staffSave(row, [{ ...list, orderLineId: l.id, files: all("other:13x18") }], 7200);
    expect(prices(bigger)).toEqual([12000, [120, "other:13x18", 10]]);
    expectInStep(bigger.orderLines[0]!);
    const typed = await staffSave(bigger, [{ ...list, orderLineId: l.id, manualUnitPriceMdl: 5, files: all("other:15x21") }], 6000);
    expect(prices(typed)).toEqual([6000, [120, "other:15x21", 5]]);
    const silent = await staffSave(typed, [{ orderLineId: l.id, productType: "paper_print", files: all("other:10x15") }], 6000);
    expect(prices(silent)).toEqual([6000, [120, "other:10x15", 5]]);
    const off = await staffSave(silent, [{ ...list, orderLineId: l.id, files: all("other:31x41") }], 6000);
    expect(prices(off)).toEqual([null, [120, "other:31x41", null]]);
  });

  it("photos given another size or finish out of a position: each part at its list price, a typed price goes along", async () => {
    const edit = (row: Row, change: object, more: object) => {
      const l = row.orderLines[0]!;
      return staffSave(row, [{ ...list, orderLineId: l.id, files: l.files.map((f) => wizardFile(f, f.fileName < "p3" ? change : {})), ...more }], Number(row.price));
    };
    const sorted = (row: Row) => [prices(row)[0], ...prices(row).slice(1).sort()];
    const split = await edit(await order(pics(8)), { paperType: "other:13x18" }, {});
    expect(sorted(split)).toEqual([60, [3, "other:13x18", 10], [5, "other:10x15", 6]]);
    split.orderLines.forEach((l) => expectInStep(l));
    const matte = await edit(await order(pics(8)), { photoFinish: "matte" }, {});
    expect(matte.orderLines.map((l) => [l.files.length, [...new Set(record(l).quote.items.map((i) => i.finish))]]).sort()).toEqual([[3, ["matte"]], [5, ["glossy"]]]);
    expect(Number(matte.price)).toBe(48);
    const typedRow = await edit(await order(pics(8)), {}, { manualUnitPriceMdl: 7 });
    const typed = await edit(typedRow, { paperType: "other:13x18" }, { manualUnitPriceMdl: undefined });
    expect(typed.orderLines.map((l) => [l.files.length, l.manualUnitPriceMdl]).sort()).toEqual([[3, 7], [5, 7]]);
  });

  it("one photo of a position in the lab's queue gets another file: the rest, the price and the queue stay", async () => {
    const row = await order(pics(12, { copies: 2, print: { ...photo, finish: "matte" } }));
    expect((await startWork(req("/x", "POST"), ctx({ id: row.id }))).status).toBe(200);
    const l = row.orderLines[0]!;
    const fresh = { fileName: "new.jpg", fileUrl: key("new.jpg") };
    await saveLocalFile(fresh.fileUrl, await sharp({ create: { width: 1800, height: 1200, channels: 3, background: "#456" } }).jpeg().toBuffer());
    const target = l.files[5]!;
    const noId = await replaceRoute(req("/x", "POST", { files: [fresh] }), ctx({ id: row.id, lineId: l.id }));
    expect([noId.status, ((await noId.json()) as { error: string }).error]).toEqual([400, "file_id_required"]);
    const res = await replaceRoute(req("/x", "POST", { fileId: target.id, files: [fresh] }), ctx({ id: row.id, lineId: l.id }));
    expect(res.status, await res.clone().text()).toBe(200);
    const after = await stored(row.id);
    const line = after.orderLines[0]!;
    expect([after.orderLines.length, line.files.length, line.labStatus, line.manualUnitPriceMdl, Number(after.price)]).toEqual([1, 12, "QUEUED", 6, 144]);
    expect(line.files.find((f) => f.fileName === "new.jpg")).toMatchObject({ copies: 2, paperType: "other:10x15" });
    expect(new Set(record(line).quote.items.map((i) => i.finish))).toEqual(new Set(["matte"]));
    expect(line.files.some((f) => f.fileUrl === target.fileUrl)).toBe(false);
    expectInStep(line);
  });

  it("copies of one file, a deleted file, a new one: the record follows", async () => {
    const row = await order(pics(12));
    const l = row.orderLines[0]!;
    const patch = async (body: object) => {
      const res = await patchOrder(req(`/api/orders/${row.id}`, "PATCH", body), ctx({ id: row.id }));
      expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
      return (await stored(row.id)).orderLines;
    };
    const copies = await patch({ updateFiles: [{ id: l.files[4]!.id, copies: 7 }] });
    expectInStep(copies[0]!);
    expect(record(copies[0]!).total).toBe(18 * 6);
    const fewer = await patch({ removeFileIds: [l.files[0]!.id] });
    expect(fewer[0]!.files.length).toBe(11);
    expectInStep(fewer[0]!);
  });

  it("made in the workshop: on the board with every file; «Заменить файл» changes one photo of many", async () => {
    const row = await order(pics(12, { copies: 3 }));
    const l = row.orderLines[0]!;
    // The lab's photos are not the workshop's to send back: staff take the line over first.
    expect((await setPlace(req("/x", "POST", { place: "workshop" }), ctx({ id: row.id, lineId: l.id }))).status).toBe(200);
    expect((await startWork(req("/x", "POST"), ctx({ id: row.id }))).status).toBe(200);
    const board = JSON.stringify(await fetchWorkshopBoardData({ id: adminId, role: "admin" } as never));
    expect([board.includes(row.id), l.files.every((f) => board.includes(f.id))]).toEqual([true, true]);
    const flag = await flagRoute(req("/x", "POST", { reason: "lowQuality" }), ctx({ id: row.id, lineId: l.id }));
    expect(flag.status, await flag.clone().text()).toBe(200);
    const fresh = { fileName: "new.jpg", fileUrl: key("new.jpg") };
    await saveLocalFile(fresh.fileUrl, await sharp({ create: { width: 1800, height: 1200, channels: 3, background: "#456" } }).jpeg().toBuffer());
    const res = await replaceRoute(req("/x", "POST", { fileId: l.files[5]!.id, files: [fresh] }), ctx({ id: row.id, lineId: l.id }));
    expect(res.status, await res.clone().text()).toBe(200);
    const after = (await stored(row.id)).orderLines;
    expect([after.length, after[0]!.files.length]).toEqual([1, 12]);
    const keys = after[0]!.files.map((f) => f.fileUrl);
    expect([keys.includes(l.files[5]!.fileUrl), after[0]!.files.find((f) => f.fileName === "new.jpg")?.copies]).toEqual([false, 3]);
    expectInStep(after[0]!);
  });

  it.each([
    [20, null],
    [51, null],
    [51, 4.5],
    [120, null],
  ])("%i photos given sizes off the list (typed price: %s) stay one position, save after save; the list size brings all back", async (n, typed) => {
    const matte = { print: { ...photo, finish: "matte" } };
    let row = await order(pics(n, matte));
    const id: string = row.orderLines[0]!.id;
    const save = async (paperType: string | null, unit: number | null, price: number | null) => {
      const l = row.orderLines[0]!;
      row = await staffSave(row, [{ orderLineId: l.id, productType: "paper_print", manualUnitPriceMdl: unit, files: l.files.map((f) => wizardFile(f, paperType ? { paperType } : {})) }], price);
      return [row.orderLines.length, row.orderLines[0]!.id, row.orderLines[0]!.files.length, row.orderLines[0]!.manualUnitPriceMdl, row.price === null ? null : Number(row.price)];
    };
    const sum = typed === null ? null : typed * n;
    for (const size of ["other:11x15", null, "other:12x15", "A4", null]) expect(await save(size, typed, sum), String(size)).toEqual([1, id, n, typed, sum]);
    expect([row.orderLines[0]!.workPlace, row.orderLines[0]!.shopLineData]).toMatchObject(["workshop", { kind: "print_off_list", walkIn: true }]);
    expect(row.notes?.match(/матовая/g)?.length ?? 0, row.notes ?? "").toBe(1);
    // Nothing typed: the list prices the photos again, and the order with them.
    expect(await save("other:10x15", null, sum)).toEqual([1, id, n, 6, 6 * n]);
    expectInStep(row.orderLines[0]!);
    expect(new Set(record(row.orderLines[0]!).quote.items.map((q) => q.finish))).toEqual(new Set(["matte"]));
    expect(row.orderLines[0]!.workPlace).toBe("lab");
  });

  it("60 paper files with no record at all stay one position on a staff save, and after one file is taken out", async () => {
    let row = await order(pics(60));
    await prisma.orderLine.update({ where: { id: row.orderLines[0]!.id }, data: { shopLineData: Prisma.DbNull } });
    for (const left of [60, 59]) {
      const l = row.orderLines[0]!;
      row = await staffSave(row, [{ orderLineId: l.id, productType: "paper_print", manualUnitPriceMdl: 5, files: l.files.slice(0, left).map((f) => wizardFile(f)) }], 5 * left);
      expect(row.orderLines.map((x) => x.files.length)).toEqual([left]);
    }
  });

  it("a dealer's photos off the list and back: one position, never a price", async () => {
    const dealer = await order(pics(51), { phone: DEALER_PHONE });
    const off = async (row: Row) => staffSave(row, [{ orderLineId: row.orderLines[0]!.id, productType: "paper_print", files: row.orderLines[0]!.files.map((f) => wizardFile(f, { paperType: "other:11x15" })) }]);
    let row = await off(await off(dealer));
    expect([row.orderLines.length, row.orderLines[0]!.files.length, row.price]).toEqual([1, 51, null]);
    row = await staffSave(row, [{ orderLineId: row.orderLines[0]!.id, productType: "paper_print", files: row.orderLines[0]!.files.map((f) => wizardFile(f, { paperType: "other:10x15" })) }]);
    expect([row.orderLines.length, row.price, record(row.orderLines[0]!).total]).toEqual([1, null, null]);
    expectInStep(row.orderLines[0]!, null);
  });

  it("the order page's file changes: the order price follows the copies and the deleted photos, a typed one stays", async () => {
    let row = await order([...pics(20), pic("x.jpg", { print: { ...photo, size: "polaroid" } })]);
    const other = 8;
    const change = async (body: object) => {
      const res = await patchOrder(req(`/api/orders/${row.id}`, "PATCH", body), ctx({ id: row.id }));
      expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
      row = await stored(row.id);
      return Number(row.price);
    };
    const line = () => row.orderLines.find((l) => l.files.length > 1)!;
    expect(await change({ updateFiles: [{ id: line().files[0]!.id, copies: 4 }] })).toBe(23 * 6 + other);
    expect(await change({ removeFileIds: [line().files[1]!.id] })).toBe((line().files.reduce((n, f) => n + f.copies, 0)) * 6 + other);
    expectInStep(line());
    await prisma.order.update({ where: { id: row.id }, data: { price: 99 } });
    expect(await change({ updateFiles: [{ id: line().files[0]!.id, copies: 9 }] })).toBe(99);
    expectInStep(line());
  });

  it("the same when another position has only a typed price", async () => {
    let row = await order([...pics(20), word(1)]);
    const doc = row.orderLines.find((l) => l.files.length === 1)!;
    await prisma.orderLine.update({ where: { id: doc.id }, data: { manualUnitPriceMdl: 15, shopLineData: Prisma.DbNull } });
    await prisma.order.update({ where: { id: row.id }, data: { price: 135 } });
    const photos = row.orderLines.find((l) => l.files.length > 1)!;
    const res = await patchOrder(req("/x", "PATCH", { updateFiles: [{ id: photos.files[0]!.id, copies: 3 }], removeFileIds: [photos.files[1]!.id] }), ctx({ id: row.id }));
    expect(res.status).toBe(200);
    row = await stored(row.id);
    expect(Number(row.price)).toBe(21 * 6 + 15);
  });

  it("the wizard's list of photos: deleted ones and new copies are saved with the order, which costs the sum of its lines", async () => {
    const row = await order(pics(120, { print: { ...photo, finish: "matte" } }));
    const l = row.orderLines[0]!;
    const files = l.files.slice(3).map((f, i) => wizardFile(f, i === 0 ? { copies: 5 } : {}));
    const after = await staffSave(row, [{ ...list, orderLineId: l.id, files }], 121 * 6);
    expect(prices(after)).toEqual([726, [117, "other:10x15", 6]]);
    expect([after.orderLines[0]!.id, after.orderLines[0]!.workPlace]).toEqual([l.id, "lab"]);
    expectInStep(after.orderLines[0]!);
  });

  it.each([50, 120, 300])("a repeated order of %i photos: one position with its finish, list price and the lab", async (n) => {
    const files = pics(n).map(({ print, ...f }) => ({ ...f, photoFinish: print.finish }));
    const create = async (line: object) => {
      const res = await createStaff(req("/api/admin/orders", "POST", { phone: PHONE, clientName: "x", lines: [{ productType: "paper_print", customerType: "retail", files, ...line }] }));
      return { status: res.status, body: (await res.json()) as { id: string; code?: string } };
    };
    const made = await create({ photoPack: true });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const row = await stored(made.body.id);
    expect(row.orderLines.map((l) => [l.files.length, l.manualUnitPriceMdl, l.workPlace])).toEqual([[n, 6, "lab"]]);
    expectInStep(row.orderLines[0]!);
    // Files picked one by one are positions of their own, as before.
    if (n > 50) expect(await create({})).toMatchObject({ status: 400, body: { code: "too_many_order_lines" } });
  });

  it("off the list: a replaced photo keeps its finish, the place stays, and a merged order keeps both", async () => {
    const made = async () => {
      const row = await order(pics(60, { print: { ...photo, finish: "matte" } }));
      return staffSave(row, [{ ...list, orderLineId: row.orderLines[0]!.id, files: row.orderLines[0]!.files.map((f) => wizardFile(f, { paperType: "other:11x15" })) }]);
    };
    const [one, two] = [await made(), await made()];
    const l = one.orderLines[0]!;
    for (const o of [one, two]) expect((await startWork(req("/x", "POST"), ctx({ id: o.id }))).status).toBe(200);
    expect((await flagRoute(req("/x", "POST", { reason: "lowQuality" }), ctx({ id: one.id, lineId: l.id }))).status).toBe(200);
    const fresh = { fileName: "new.jpg", fileUrl: key("new.jpg") };
    await saveLocalFile(fresh.fileUrl, await sharp({ create: { width: 1320, height: 1800, channels: 3, background: "#456" } }).jpeg().toBuffer());
    const res = await replaceRoute(req("/x", "POST", { fileId: l.files[5]!.id, files: [fresh] }), ctx({ id: one.id, lineId: l.id }));
    expect(res.status, await res.clone().text()).toBe(200);
    const replaced = await stored(one.id);
    const parked = (x: Line) => (x.shopLineData as { parked: { fileKey: string; item: { finish: string } }[] }).parked;
    expect(parked(replaced.orderLines[0]!).find((p) => p.fileKey === fresh.fileUrl)?.item.finish).toBe("matte");
    const ids = [one.id, two.id];
    const preview = (await (await previewMerge(req("/x", "POST", { orderIds: ids }))).json()) as { orders: { id: string; fingerprint: string }[] };
    const done = await merge(req("/x", "POST", { keepId: ids[0], orders: preview.orders.map((o) => ({ id: o.id, fingerprint: o.fingerprint })) }));
    expect(done.status, await done.clone().text()).toBe(200);
    let kept = await stored(one.id);
    expect(kept.orderLines.map((x) => [x.files.length, parked(x).length])).toEqual([[60, 60], [60, 60]]);
    kept = await staffSave(kept, kept.orderLines.map((x) => ({ ...list, orderLineId: x.id, files: x.files.map((f) => wizardFile(f, { paperType: "other:10x15" })) })));
    expect(prices(kept)).toEqual([720, [60, "other:10x15", 6], [60, "other:10x15", 6]]);
    for (const x of kept.orderLines) expect(new Set(record(x).quote.items.map((i) => i.finish))).toEqual(new Set(["matte"]));
  });

  it("merged orders keep their positions, files and records", async () => {
    const ids = [(await order(pics(60))).id, (await order(pics(60, {}, "q"))).id];
    const preview = (await (await previewMerge(req("/x", "POST", { orderIds: ids }))).json()) as { orders: { id: string; fingerprint: string }[] };
    const res = await merge(req("/x", "POST", { keepId: ids[0], orders: preview.orders.map((o) => ({ id: o.id, fingerprint: o.fingerprint })) }));
    expect(res.status, await res.clone().text()).toBe(200);
    const kept = await stored(ids[0]!);
    expect([kept.orderLines.map((l) => l.files.length), Number(kept.price)]).toEqual([[60, 60], 720]);
    kept.orderLines.forEach((l) => expectInStep(l));
  });

  it("in work: queued for the lab as one line; the lab's folders, the orders list and the order's ZIP have every file", async () => {
    const files = pics(15, { copies: 2, print: { ...photo, finish: "matte" } });
    const jpeg = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#a63" } }).jpeg().toBuffer();
    for (const f of files) await saveLocalFile(f.fileUrl, jpeg);
    const row = await order(files);
    expect((await startWork(req("/x", "POST"), ctx({ id: row.id }))).status).toBe(200);
    const lab = await prisma.orderLine.findFirstOrThrow({ where: { orderId: row.id }, select: { ...LAB_LINE_SELECT, labStatus: true } });
    expect([lab.labStatus, lineFingerprint(lab)]).toEqual(["QUEUED", expect.any(String)]);
    const plan = planLabLine(lab as never);
    expect([plan.files.length, new Set(plan.files.map((f) => f.folder)), plan.files.reduce((n, f) => n + f.file.copies, 0)]).toEqual([15, new Set(["10x15 mat"]), 30]);
    const list = await fetchOrdersData({ search: String(row.orderNumber) } as never);
    const listed = list.orders.find((o) => o.id === row.id) as unknown as { files: unknown[]; orderLines: unknown[] };
    expect([listed.orderLines.length, listed.files.length]).toEqual([1, 15]);
    const zip = unzipSync(new Uint8Array(await (await orderZip(req("/x", "GET"), ctx({ orderId: row.id }))).arrayBuffer()));
    expect(Object.keys(zip).filter((n) => n.endsWith(".jpg")).length).toBeGreaterThanOrEqual(15);
  });
});
