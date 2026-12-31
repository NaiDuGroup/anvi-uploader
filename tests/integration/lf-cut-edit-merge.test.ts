/**
 * «Резка по контуру» ticked on the rows of a stored order (#12559): six Oracal
 * lines become one line of six at the price of a new order, not six lines that
 * each pay the print and the cut minimum. The wizard's own rules
 * (`lfCutMergeRows.ts`) make the payload, the routes save it.
 *
 * Route handlers in-process against a LOCAL database (refuses any other). Run with
 * `npx vitest run --config vitest.integration.config.ts tests/integration/lf-cut-edit-merge.test.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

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
    const env = readFileSync(path.resolve(__dirname, "../../.env"), "utf8");
    return /^DATABASE_URL="?([^"\n]+)"?/m.exec(env)?.[1] ?? "";
  } catch {
    return "";
  }
}
const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(databaseUrl());

import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { getDictionary } from "@/lib/i18n";
import { describeHistoryEntry, type HistoryEntry } from "@/lib/orderHistoryFormat";
import { getOrCreateAccountingSettings, invalidateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import { storedLfContourCutInput } from "@/lib/largeFormat/lfContourCut";
import type { LfContourCutInput } from "@/lib/largeFormat/lfContourCutTypes";
import {
  lfCutGroupLineId,
  lfCutGroupQuantity,
  lfCutMergeGroups,
  lfCutSourceLine,
  type LfCutMergeAssign,
  type LfCutMergeRow,
} from "@/app/admin/(protected)/orders/new/lfCutMergeRows";
import { lfHydratedRowCopies, lfPackLineIds, wizardRowFilesForLine } from "@/app/admin/(protected)/orders/new/adminOrderWizardHydrate";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { GET as getAdminOrder, PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { GET as getCabinetEdit } from "@/app/api/cabinet/orders/[id]/edit/route";
import { PUT as putCabinetOrder } from "@/app/api/cabinet/orders/[id]/route";
import { GET as getHistory } from "@/app/api/orders/[id]/history/route";
import { PATCH as patchOrderStatus } from "@/app/api/orders/[id]/route";
import { cleanupTestLfMaterial, createTestLfMaterial, type TestLfMaterial } from "./lfMaterialSeed";

const STAMP = `${Date.now()}`.slice(-7);
const cut: LfContourCutInput = { enabled: true, shape: "rounded", radiusMm: 3, outline: false };
const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/x", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

interface LoadedLine {
  id: string;
  sortOrder: number;
  largeFormatLineData: unknown;
  productionStatus?: string | null;
  layoutIssueReason?: string | null;
  files: { id: string; fileName: string; copies: number; paperType: string | null }[];
}
/** A file of a wizard row: stored (`fileId`) or picked in this edit. */
type RowFile = { fileId: string; copies: number } | ReturnType<typeof newFile>;
type TestRow = LfCutMergeRow & { assign: LfCutMergeAssign; rowFiles: RowFile[] };
const newFile = (n: number | string, copies = 1) => ({
  fileName: `sticker-${n}.png`,
  fileUrl: `uploads/it-${STAMP}-sticker-${n}.png`,
  copies,
  color: "color",
  paperType: "large_format",
});

describe.skipIf(!isLocalDb)("integration: «Резка по контуру» added in an edit", () => {
  let vinyl: TestLfMaterial;
  let staff: { id: string; token: string };
  let dealer: { customerId: string; userId: string; token: string; phone: string };
  let settingsBefore: unknown;
  const PHONE = `+3736${STAMP}`;

  beforeAll(async () => {
    settingsBefore = (await getOrCreateAccountingSettings()).productionCosts;
    await prisma.accountingSettings.update({
      where: { id: "default" },
      data: { productionCosts: { ...(settingsBefore as object), lfMinimumLineTotalMdl: 100 } },
    });
    invalidateAccountingSettings();
    vinyl = await createTestLfMaterial("ORACAL MATT 0.98*50m", {
      stockLm: 50,
      rollWidthMeters: "0.980",
      printableWidthMeters: "0.940",
      finalRetailPricePerLinearMeter: 147,
      finalDealerPricePerLinearMeter: 90,
      manualFinalRetailPricePerLinearMeter: 147,
      manualFinalDealerPricePerLinearMeter: 90,
    });
    const u = await prisma.user.create({
      data: { name: `it-cut-edit-${STAMP}@anvi.test`, role: "superadmin", password: hashPassword("x-not-used") },
    });
    staff = { id: u.id, token: await createSession(u.id) };
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `${PHONE}9`, personName: `IT cut edit ${STAMP}`, isDealer: true },
    });
    const du = await prisma.user.create({
      data: {
        name: `it-cut-edit-dealer-${STAMP}@anvi.test`,
        role: "customer",
        password: hashPassword("x-not-used"),
        studioCustomerId: customer.id,
      },
    });
    dealer = { customerId: customer.id, userId: du.id, token: await createSession(du.id), phone: customer.phone! };
  });

  afterAll(async () => {
    await cleanupTestLfMaterial(vinyl);
    await prisma.user.deleteMany({ where: { id: { in: [staff?.id, dealer?.userId].filter(Boolean) as string[] } } });
    if (dealer) await prisma.studioCustomer.deleteMany({ where: { id: dealer.customerId } });
    await prisma.accountingSettings.update({ where: { id: "default" }, data: { productionCosts: settingsBefore as object } });
    await prisma.$disconnect();
  });

  const lineFields = (customerType: "retail" | "dealer" = "retail") => ({
    productType: "large_format_print",
    largeFormatMaterialId: vinyl.id,
    printWidthCm: 30,
    printHeightCm: 30,
    customerType,
  });

  /** Order of `count` rows as the wizard creates it: no cut, a line per file. */
  async function createOrder(count: number, forDealer = false): Promise<string> {
    jar.admin = staff.token;
    const res = await createAdminOrder(
      req("POST", {
        phone: forDealer ? dealer.phone : PHONE,
        ...(forDealer ? { clientId: dealer.customerId } : { clientName: "IT cut edit" }),
        lines: Array.from({ length: count }, (_, i) => ({
          ...lineFields(forDealer ? "dealer" : "retail"),
          quantity: 1,
          files: [newFile(i + 1)],
        })),
      }),
    );
    const order = (await res.json()) as { id: string };
    expect(res.status, JSON.stringify(order)).toBe(201);
    return order.id;
  }

  /** What a NEW order of `quantity` cut stickers costs. */
  async function newOrderTotal(quantity: number, customerType: "retail" | "dealer"): Promise<number> {
    jar.admin = staff.token;
    const res = await createAdminOrder(
      req("POST", {
        phone: customerType === "dealer" ? dealer.phone : PHONE,
        lines: [
          {
            ...lineFields(customerType),
            quantity,
            contourCut: cut,
            files: Array.from({ length: quantity }, (_, i) => newFile(i + 1)),
          },
        ],
      }),
    );
    const { id } = (await res.json()) as { id: string };
    expect(res.status).toBe(201);
    const [total, ...rest] = await totals(id);
    expect(rest).toEqual([]);
    return total!;
  }

  const storedLines = (id: string) =>
    prisma.orderLine.findMany({ where: { orderId: id }, orderBy: { sortOrder: "asc" }, include: { files: true } });
  const totals = async (id: string): Promise<number[]> =>
    (await storedLines(id)).map((l) => parseLargeFormatLineData(l.largeFormatLineData)!.totalSellPrice);

  /** The rows the wizard loads from the order; `give`: rows that get the cut, by file name. */
  function rowsOf(lines: LoadedLine[], give: (fileName: string) => boolean = () => false): TestRow[] {
    const sorted = [...lines].sort((a, b) => a.sortOrder - b.sortOrder);
    const dataOf = (l: LoadedLine) => parseLargeFormatLineData(l.largeFormatLineData)!;
    const packs = lfPackLineIds(
      sorted.map((l) => ({
        id: l.id,
        productType: "large_format_print",
        quantity: dataOf(l).quantity,
        files: l.files,
        cut: storedLfContourCutInput(dataOf(l).contourCut) != null,
        keepWhole: false,
        rows: l.files.length,
      })),
      50,
    );
    return sorted.flatMap((l) => {
      const d = dataOf(l);
      const { rowFiles, lfBatchFiles } = wizardRowFilesForLine("large_format_print", l.files, { lfFileBatch: packs.has(l.id) });
      return rowFiles.map((f): TestRow => {
        const files = lfBatchFiles ?? [f];
        const copies = lfBatchFiles ? lfBatchFiles.reduce((n, x) => n + x.copies, 0) : lfHydratedRowCopies(d, f.copies, rowFiles.length);
        return {
          id: f.id,
          rowFiles: files.map((x) => ({ fileId: x.id, copies: lfBatchFiles ? x.copies : copies })),
          files: files.length,
          sourceOrderLineId: l.id,
          sourceLine: lfCutSourceLine(l),
          assign: {
            ...rowAssign(d.customerType, copies),
            lfPrintWidthCmStr: String(d.printWidthCm),
            lfPrintHeightCmStr: String(d.printHeightCm),
            lfContourCut: give(f.fileName) ? cut : storedLfContourCutInput(d.contourCut),
          },
        };
      });
    });
  }
  const rowAssign = (customerType: string, copies: number): LfCutMergeAssign => ({
    productType: "large_format_print",
    copiesStr: String(copies),
    linePriceStr: "",
    lfMaterialId: vinyl.id,
    lfSelectionValue: `material:${vinyl.id}`,
    lfPrintWidthCmStr: "30",
    lfPrintHeightCmStr: "30",
    lfCustomerType: customerType,
    lfSizePresetId: null,
    lfContourCut: cut,
  });
  /** A cut 30×30 row added in the edit; several files = a «Пакет файлов». */
  const addedRow = (files: ReturnType<typeof newFile>[], customerType: "retail" | "dealer" = "retail"): TestRow => ({
    id: files[0]!.fileName,
    rowFiles: files,
    files: files.length,
    sourceOrderLineId: null,
    assign: rowAssign(customerType, files.reduce((n, f) => n + f.copies, 0)),
  });

  /** The payload lines, put together as `buildAdminOrderUpdateLines` does. */
  function payloadLines(rows: TestRow[]) {
    const groups = lfCutMergeGroups(rows);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const assigns = Object.fromEntries(rows.map((r) => [r.id, r.assign]));
    const taken = new Set<string>();
    return rows
      .filter((r) => (groups.get(r.id)?.[0] ?? r.id) === r.id)
      .map((r) => {
        const ids = groups.get(r.id) ?? [r.id];
        const members = ids.map((id) => byId.get(id)!);
        const orderLineId = lfCutGroupLineId(members, taken) ?? undefined;
        if (orderLineId) taken.add(orderLineId);
        const cutOf = r.assign.lfContourCut ?? null;
        return {
          ...lineFields(r.assign.lfCustomerType as "retail" | "dealer"),
          printWidthCm: Number(r.assign.lfPrintWidthCmStr),
          printHeightCm: Number(r.assign.lfPrintHeightCmStr),
          orderLineId,
          lfSizePresetId: null,
          contourCut: cutOf,
          ...(cutOf == null && r.rowFiles.length > 1 ? { lfFileBatch: true } : {}),
          quantity: lfCutGroupQuantity(ids, assigns),
          files: members.flatMap((m) => m.rowFiles.map((f) => ({ ...f, color: "color", paperType: "large_format" }))),
        };
      });
  }

  async function loadAdmin(id: string): Promise<LoadedLine[]> {
    jar.admin = staff.token;
    const res = await getAdminOrder(req("GET"), ctx(id));
    expect(res.status).toBe(200);
    return ((await res.json()) as { orderLines: LoadedLine[] }).orderLines;
  }

  async function saveAdmin(id: string, loaded: LoadedLine[], lines: unknown[], baseVersion?: string) {
    const res = await patchAdminOrder(
      req("PATCH", { phone: PHONE, clientName: "IT cut edit", baseLineIds: loaded.map((l) => l.id), baseVersion, lines }),
      ctx(id),
    );
    return { status: res.status, body: (await res.json()) as { error?: string } };
  }

  it("six lines, the cut ticked on each → one line of six at the price of a new order; nothing is lost", async () => {
    const expected = await newOrderTotal(6, "retail");
    const id = await createOrder(6);
    const before = await storedLines(id);
    expect(before).toHaveLength(6);
    // A message in the discussion of the third line.
    const comment = await prisma.comment.create({
      data: { orderId: id, orderLineId: before[2]!.id, userId: staff.id, text: "Бирюзовый — ярче" },
    });

    const loaded = await loadAdmin(id);
    const res = await saveAdmin(id, loaded, payloadLines(rowsOf(loaded, () => true)));
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const after = await storedLines(id);
    expect(after.map((l) => l.id)).toEqual([before[0]!.id]);
    expect(await totals(id)).toEqual([expected]);
    // Six lines of their own pay six times the print and the cut minimum (100 + 50).
    expect(expected).toBeLessThan(6 * 150);
    const data = parseLargeFormatLineData(after[0]!.largeFormatLineData)!;
    expect(data.quantity).toBe(6);
    expect(data.contourCut).toMatchObject({ frames: 2 });
    expect(after[0]!.files.map((f) => [f.id, f.fileUrl]).sort()).toEqual(
      before.flatMap((l) => l.files.map((f) => [f.id, f.fileUrl])).sort(),
    );
    expect(await prisma.orderFileArchive.count({ where: { orderId: id } })).toBe(0);
    // The message stays in the order («Весь заказ»).
    expect(await prisma.comment.findUnique({ where: { id: comment.id } })).toMatchObject({ orderId: id, orderLineId: null });
    // Stock: the metres of the six lines came back, the two frames were taken once.
    const held = await prisma.stockMovement.aggregate({ where: { orderId: id, variantId: vinyl.variantId }, _sum: { delta: true } });
    expect(Number(held._sum.delta)).toBeCloseTo(-0.74, 3);

    // Saved again as it is: the same line and price.
    const again = await loadAdmin(id);
    expect((await saveAdmin(id, again, payloadLines(rowsOf(again, () => false)))).status).toBe(200);
    expect((await storedLines(id)).map((l) => l.id)).toEqual([before[0]!.id]);
    expect(await totals(id)).toEqual([expected]);
  });

  it("the history says it in words: the pieces grew, every file is said to have moved", async () => {
    const id = await createOrder(3);
    const loaded = await loadAdmin(id);
    expect((await saveAdmin(id, loaded, payloadLines(rowsOf(loaded, () => true)))).status).toBe(200);
    const entries = (await (await getHistory(req("GET"), ctx(id))).json()) as HistoryEntry[];
    const d = describeHistoryEntry(entries.find((e) => e.field === "order_structure")!, getDictionary("ru"));
    const lines = (d.changes ?? [])
      .flatMap((b) => [
        `[${b.label}]`,
        ...b.rows.flatMap((r) => [[r.title, r.note && `(${r.note})`, r.value].filter(Boolean).join(" "), ...r.subs.map((s) => `- ${s.text}`)]),
      ])
      .map((l) => l.replace(/\u00a0/g, " "));
    expect(lines).toEqual([
      "[Удалено]",
      "Широкоформатная печать 2 позиции по 1 шт",
      "- ORACAL MATT 0.98*50m",
      "[Изменено]",
      "Широкоформатная печать (ORACAL MATT 0.98*50m)",
      "- было 1 → стало 3 шт",
      "- файл sticker-2.png перенесён из «Широкоформатная печать, ORACAL MATT 0.98*50m»",
      "- файл sticker-3.png перенесён из «Широкоформатная печать, ORACAL MATT 0.98*50m»",
      "- отделка: добавлено «резка по контуру (скругл. R3 мм)»",
    ]);
  });

  it("lines that were already cut keep their lines and price; a newly cut one joins the first of them", async () => {
    const id = await createOrder(3);
    const loaded = await loadAdmin(id);
    // Two lines of an old order, each cut on its own.
    const separate = rowsOf(loaded, (n) => n !== "sticker-3.png").flatMap((r) => payloadLines([r]));
    expect((await saveAdmin(id, loaded, separate)).status).toBe(200);
    const old = await storedLines(id);
    const oldTotals = await totals(id);
    expect(oldTotals.slice(0, 2)).toEqual([150, 150]);

    const reopened = await loadAdmin(id);
    expect((await saveAdmin(id, reopened, payloadLines(rowsOf(reopened, () => false)))).status).toBe(200);
    expect((await storedLines(id)).map((l) => l.id)).toEqual(old.map((l) => l.id));
    expect(await totals(id)).toEqual(oldTotals);

    const third = await loadAdmin(id);
    expect((await saveAdmin(id, third, payloadLines(rowsOf(third, (n) => n === "sticker-3.png")))).status).toBe(200);
    const after = await storedLines(id);
    expect(after.map((l) => l.id)).toEqual([old[0]!.id, old[1]!.id]);
    expect(after.map((l) => l.files.length)).toEqual([2, 1]);
  });

  it("a line that prints stays on its own; one started while the form was open refuses the save", async () => {
    const id = await createOrder(3);
    const [first, , last] = await storedLines(id);
    await prisma.orderLine.update({ where: { id: first!.id }, data: { productionStatus: "PRINTING" } });
    const loaded = await loadAdmin(id);
    const lines = payloadLines(rowsOf(loaded, () => true));
    expect(lines.map((l) => l.files.length)).toEqual([1, 2]);

    await prisma.orderLine.update({ where: { id: last!.id }, data: { productionStatus: "PRINTING" } });
    const refused = await saveAdmin(id, loaded, lines);
    expect(refused).toMatchObject({ status: 400, body: { error: "lf_cut_lines_started" } });
    expect(await storedLines(id)).toHaveLength(3);

    await prisma.orderLine.update({ where: { id: last!.id }, data: { productionStatus: "WAITING" } });
    expect((await saveAdmin(id, loaded, lines)).status).toBe(200);
    const after = await storedLines(id);
    expect(after.map((l) => [l.id, l.productionStatus, l.files.length])).toEqual([
      [first!.id, "PRINTING", 1],
      [loaded[1]!.id, "WAITING", 2],
    ]);
  });

  it("started meanwhile is not «somebody edited»: with the version of the opening the retry passes, a real edit in between asks", async () => {
    const id = await createOrder(3);
    const [, , last] = await storedLines(id);
    const loaded = await loadAdmin(id);
    const { editVersion } = (await (await getAdminOrder(req("GET"), ctx(id))).json()) as { editVersion: string };
    const all = payloadLines(rowsOf(loaded, () => true));

    await prisma.orderLine.update({ where: { id: last!.id }, data: { productionStatus: "PRINTING" } });
    expect(await saveAdmin(id, loaded, all, editVersion)).toMatchObject({ status: 400, body: { error: "lf_cut_lines_started" } });

    // The form put together anew: the started line stays apart. The version is still the one of the opening.
    const now = await loadAdmin(id);
    const apart = payloadLines(rowsOf(now, () => true));
    expect(apart).toHaveLength(2);
    await prisma.order.update({ where: { id }, data: { notes: "typed by a colleague" } });
    expect(await saveAdmin(id, loaded, apart, editVersion)).toMatchObject({ status: 409, body: { code: "order_changed" } });
    expect(await storedLines(id)).toHaveLength(3);

    await prisma.order.update({ where: { id }, data: { notes: null } });
    expect((await saveAdmin(id, loaded, apart, editVersion)).status).toBe(200);
    expect(await storedLines(id)).toHaveLength(2);
  });

  /** An order with one saved cut line, a file per entry of `copies`. */
  async function createCutOrder(copies: number[], forDealer = false): Promise<string> {
    jar.admin = staff.token;
    const res = await createAdminOrder(
      req("POST", {
        phone: forDealer ? dealer.phone : PHONE,
        ...(forDealer ? { clientId: dealer.customerId } : { clientName: "IT cut edit" }),
        lines: [
          {
            ...lineFields(forDealer ? "dealer" : "retail"),
            quantity: copies.reduce((n, c) => n + c, 0),
            contourCut: cut,
            files: copies.map((c, i) => newFile(i + 1, c)),
          },
        ],
      }),
    );
    const order = (await res.json()) as { id: string };
    expect(res.status, JSON.stringify(order)).toBe(201);
    return order.id;
  }
  const historyCount = (id: string) => prisma.orderLog.count({ where: { orderId: id } });
  /** What a line is, to compare before and after a save. */
  const lineFacts = async (id: string) =>
    (await storedLines(id)).map((l) => {
      const d = parseLargeFormatLineData(l.largeFormatLineData)!;
      const files = l.files.map((f) => [f.id, f.copies].join(" × ")).sort();
      return { id: l.id, status: l.productionStatus, quantity: d.quantity, total: d.totalSellPrice, cut: d.contourCut ?? null, files };
    });

  it.each([
    ["a file with 1 copy each", [1, 1, 1]],
    ["other copies", [3, 1, 2]],
    ["a pack of 12", Array.from({ length: 12 }, () => 1)],
  ])("a saved cut line (%s) saved again unchanged stays as it was, nothing in the history", async (_name, copies) => {
    const id = await createCutOrder(copies);
    const before = await lineFacts(id);
    const logs = await historyCount(id);
    const loaded = await loadAdmin(id);
    const rows = rowsOf(loaded);
    expect(rows).toHaveLength(copies.length > 10 ? 1 : copies.length);
    expect((await saveAdmin(id, loaded, payloadLines(rows))).status).toBe(200);
    expect(await lineFacts(id)).toEqual(before);
    expect(await historyCount(id)).toBe(logs);
  });

  it.each([
    [3, 1],
    [6, 1],
    [12, 1],
    [3, 4],
  ])("a saved cut line of %i files and a new row of %i files are one line at the price of a new order", async (stored, added) => {
    const id = await createCutOrder(Array.from({ length: stored }, () => 1));
    const [line] = await storedLines(id);
    const loaded = await loadAdmin(id);
    const rows = [...rowsOf(loaded), addedRow(Array.from({ length: added }, (_, k) => newFile(`new-${k}`)))];
    expect((await saveAdmin(id, loaded, payloadLines(rows))).status).toBe(200);
    const after = await storedLines(id);
    expect(after.map((l) => [l.id, l.files.length])).toEqual([[line!.id, stored + added]]);
    expect(await totals(id)).toEqual([await newOrderTotal(stored + added, "retail")]);
  });

  it("one file of a saved cut line can be taken out or given its own copies", async () => {
    const id = await createCutOrder([1, 1, 1]);
    const loaded = await loadAdmin(id);
    const [a, , c] = rowsOf(loaded);
    a!.assign.copiesStr = "4";
    a!.rowFiles = a!.rowFiles.map((f) => ({ ...f, copies: 4 }));
    expect((await saveAdmin(id, loaded, payloadLines([a!, c!]))).status).toBe(200);
    const [only, ...rest] = await storedLines(id);
    expect(rest).toEqual([]);
    expect(only!.id).toBe(loaded[0]!.id);
    expect(only!.files.map((f) => f.copies).sort()).toEqual([1, 4]);
    expect(parseLargeFormatLineData(only!.largeFormatLineData)!.quantity).toBe(5);
  });

  it("a new file never goes on a line that is printing or done: a line of its own, the order has work again", async () => {
    for (const [status, orderBefore, orderAfter] of [
      ["DONE", "WORKSHOP_READY", "WORKSHOP_PRINTING"],
      ["PRINTING", "WORKSHOP_PRINTING", "WORKSHOP_PRINTING"],
      // Sent back to the workshop afterwards, it goes on with the new pieces only.
      ["DONE", "ISSUE", "ISSUE"],
    ] as const) {
      const id = await createCutOrder([1, 1]);
      const [line] = await storedLines(id);
      await prisma.orderLine.update({ where: { id: line!.id }, data: { productionStatus: status } });
      await prisma.order.update({ where: { id }, data: { status: orderBefore } });
      const loaded = await loadAdmin(id);
      const rows = [...rowsOf(loaded), ...Array.from({ length: 5 }, (_, k) => addedRow([newFile(`new-${k}`)]))];
      const res = await saveAdmin(id, loaded, payloadLines(rows));
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect((await storedLines(id)).map((l) => [l.id === line!.id, l.productionStatus, l.files.length])).toEqual([
        [true, status, 2],
        [false, "WAITING", 5],
      ]);
      const order = await prisma.order.findUniqueOrThrow({ where: { id } });
      expect(order.status, status).toBe(orderAfter);
      if (orderAfter !== "ISSUE") continue;
      expect((await patchOrderStatus(req("PATCH", { status: "SENT_TO_WORKSHOP" }), ctx(id))).status).toBe(200);
      expect((await storedLines(id)).map((l) => l.productionStatus)).toEqual(["DONE", "WAITING"]);
      expect((await prisma.order.findUniqueOrThrow({ where: { id } })).status).toBe("WORKSHOP_PRINTING");
    }
  });

  it("a line started while the form was open refuses the new file on it, also a pack; then it is saved apart", async () => {
    for (const status of ["PRINTING", "DONE", "NEEDS_LAYOUT"]) {
      const id = await createCutOrder([1, 1]);
      const loaded = await loadAdmin(id);
      const rows = [...rowsOf(loaded), addedRow([newFile("new-a"), newFile("new-b")])];
      const lines = payloadLines(rows);
      expect(lines).toHaveLength(1);
      await prisma.orderLine.updateMany({ where: { orderId: id }, data: { productionStatus: status } });
      expect(await saveAdmin(id, loaded, lines), status).toMatchObject({ status: 400, body: { error: "lf_cut_lines_started" } });
      // What the form does with the refusal: the lines as they are now, the rows as they were.
      const now = new Map((await loadAdmin(id)).map((l) => [l.id, lfCutSourceLine(l)]));
      const regrouped = payloadLines(rows.map((r) => (r.sourceOrderLineId ? { ...r, sourceLine: now.get(r.sourceOrderLineId) } : r)));
      expect(regrouped.map((l) => l.files.length)).toEqual([2, 2]);
      expect((await saveAdmin(id, loaded, regrouped)).status, status).toBe(200);
      expect((await storedLines(id)).map((l) => [l.productionStatus, l.files.length])).toEqual([
        [status, 2],
        ["WAITING", 2],
      ]);
    }
  });

  it("a file the order no longer has is refused with a code, not with its id", async () => {
    const id = await createCutOrder([1, 1]);
    const loaded = await loadAdmin(id);
    const lines = payloadLines(rowsOf(loaded));
    await prisma.file.delete({ where: { id: loaded[0]!.files[1]!.id } });
    expect(await saveAdmin(id, loaded, lines)).toMatchObject({ status: 400, body: { error: "order_files_changed" } });
  });

  /** The dealer's form: the order as his edit page loads it. */
  async function loadDealer(id: string): Promise<LoadedLine[]> {
    jar.admin = null;
    jar.customer = dealer.token;
    const res = await getCabinetEdit(req("GET"), ctx(id));
    expect(res.status).toBe(200);
    return ((await res.json()) as { orderLines: LoadedLine[] }).orderLines;
  }
  /** Dry run and save of the dealer's lines: the totals he was shown. */
  async function saveDealer(id: string, loaded: LoadedLine[], payload: ReturnType<typeof payloadLines>): Promise<number[]> {
    const lines = payload.map((l) => ({ ...l, customerType: undefined }));
    const dry = await putCabinetOrder(req("PUT", { dryRun: true, lines }), ctx(id));
    const quote = (await dry.json()) as { lineTotalsMdl: number[] };
    expect(dry.status, JSON.stringify(quote)).toBe(200);
    const saved = await putCabinetOrder(req("PUT", { lines, baseLineIds: loaded.map((l) => l.id) }), ctx(id));
    expect(saved.status, JSON.stringify(await saved.clone().json())).toBe(200);
    jar.customer = null;
    expect(await totals(id)).toEqual(quote.lineTotalsMdl);
    return quote.lineTotalsMdl;
  }

  it("dealer: the cut taken off every row of a cut line → a line per file with all its pieces", async () => {
    const id = await createCutOrder([2, 1, 1], true);
    const loaded = await loadDealer(id);
    const rows = rowsOf(loaded).map((r) => ({ ...r, assign: { ...r.assign, lfContourCut: null } }));
    const quoted = await saveDealer(id, loaded, payloadLines(rows));
    expect(quoted).toHaveLength(3);
    const after = await storedLines(id);
    expect(after[0]!.id).toBe(loaded[0]!.id);
    expect(after.map((l) => [parseLargeFormatLineData(l.largeFormatLineData)!.quantity, l.files.map((f) => f.copies)])).toEqual([
      [2, [2]],
      [1, [1]],
      [1, [1]],
    ]);
    expect(after.every((l) => parseLargeFormatLineData(l.largeFormatLineData)!.contourCut == null)).toBe(true);
  });

  it("dealer: a row split off a cut line has the cut he chose for it, or none", async () => {
    const id = await createCutOrder([2, 1, 1], true);
    const loaded = await loadDealer(id);
    const [a, b, c] = rowsOf(loaded);
    b!.assign.lfContourCut = null;
    c!.assign.lfContourCut = { enabled: true, shape: "rect", outline: true };
    await saveDealer(id, loaded, payloadLines([a!, b!, c!]));
    const after = (await storedLines(id)).map((l) => parseLargeFormatLineData(l.largeFormatLineData)!);
    expect(after.map((d) => [d.quantity, d.contourCut?.shape ?? null, d.contourCut?.outline ?? null])).toEqual([
      [2, "rounded", false],
      [1, null, null],
      [1, "rect", true],
    ]);
  });

  it("dealer: a new file joins his saved cut line; saved again unchanged nothing changes", async () => {
    const id = await createCutOrder([1, 1, 1, 1], true);
    const loaded = await loadDealer(id);
    const expected = await newOrderTotal(5, "dealer");
    jar.admin = null;
    const rows = [...rowsOf(loaded), addedRow([newFile("new")], "dealer")];
    expect(await saveDealer(id, loaded, payloadLines(rows))).toEqual([expected]);
    const before = await lineFacts(id);
    const again = await loadDealer(id);
    await saveDealer(id, again, payloadLines(rowsOf(again)));
    expect(await lineFacts(id)).toEqual(before);
  });

  it("dealer: a «Пакет файлов» of the studio without the cut stays one line", async () => {
    jar.admin = staff.token;
    const res = await createAdminOrder(
      req("POST", {
        phone: dealer.phone,
        clientId: dealer.customerId,
        lines: [{ ...lineFields("dealer"), quantity: 3, lfFileBatch: true, files: [1, 2, 3].map((n) => newFile(n)) }],
      }),
    );
    const { id } = (await res.json()) as { id: string };
    expect(res.status).toBe(201);
    const before = await lineFacts(id);
    expect(before).toHaveLength(1);
    const loaded = await loadDealer(id);
    await saveDealer(id, loaded, payloadLines(rowsOf(loaded)));
    expect(await lineFacts(id)).toEqual(before);
  });

  it("the dealer's own edit follows the same rule: dry run = saved = a new dealer order", async () => {
    const expected = await newOrderTotal(6, "dealer");
    const id = await createOrder(6, true);
    jar.admin = null;
    jar.customer = dealer.token;
    const res = await getCabinetEdit(req("GET"), ctx(id));
    expect(res.status).toBe(200);
    const loaded = ((await res.json()) as { orderLines: LoadedLine[] }).orderLines;
    const lines = payloadLines(rowsOf(loaded, () => true)).map((l) => ({ ...l, customerType: undefined }));
    expect(lines).toHaveLength(1);
    const dry = await putCabinetOrder(req("PUT", { dryRun: true, lines }), ctx(id));
    expect(await dry.json()).toMatchObject({ lineTotalsMdl: [expected], goodsTotalMdl: expected });
    const saved = await putCabinetOrder(req("PUT", { lines, baseLineIds: loaded.map((l) => l.id) }), ctx(id));
    expect(saved.status, JSON.stringify(await saved.clone().json())).toBe(200);
    jar.customer = null;
    const after = await storedLines(id);
    expect(after.map((l) => [l.id, l.files.length])).toEqual([[loaded[0]!.id, 6]]);
    expect(await totals(id)).toEqual([expected]);
    // Nothing went to the archive of files the dealer removed.
    expect(await prisma.orderFileArchive.count({ where: { orderId: id } })).toBe(0);
  });
});
