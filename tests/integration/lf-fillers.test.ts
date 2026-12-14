/**
 * «Для остатков» on a real database, route handlers in-process: upload →
 * layout PDF by design id → «Напечатано» counted exactly once.
 *
 * Needs a LOCAL database (refuses any other DATABASE_URL). No app server;
 * files go to `.local-uploads/`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
const jar = vi.hoisted(() => ({ admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "admin_session" && jar.admin ? { name, value: jar.admin } : undefined),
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
import { deleteLocalFile, readLocalFile, saveLocalFile } from "@/lib/local-storage";
import { GET as listFillers, POST as createFiller } from "@/app/api/admin/library/fillers/route";
import { PATCH as patchFiller } from "@/app/api/admin/library/fillers/[id]/route";
import { GET as fillerFile } from "@/app/api/admin/library/fillers/[id]/file/route";
import { POST as countPrint } from "@/app/api/workshop-board/filler-print/route";
import { POST as layoutPdf } from "@/app/api/workshop-board/layout-pdf/route";
import type { LfFillerDesignJson, LfFillerPrintResult } from "@/lib/lfFillers/fillerTypes";
import { testUploadKey } from "./helpers";

const stamp = `${Date.now()}`.slice(-7);
const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const CANVAS = `Panza din bumbac IT ${stamp}`;

describe.skipIf(!isLocalDb)("integration: roll layout fillers", () => {
  const prevStorage = process.env.R2_ACCOUNT_ID;
  const userIds: string[] = [];
  const sessions: Record<string, string> = {};
  const designIds: string[] = [];
  const printIds: string[] = [];
  const localKeys: string[] = [];
  let orderId = "";
  let fileId = "";
  let lineId = "";
  let canvas: LfFillerDesignJson;

  const design = (id: string) => prisma.lfFillerDesign.findUniqueOrThrow({ where: { id } });
  const upload = async (name: string, over: Record<string, unknown> = {}) => {
    const fileKey = testUploadKey(`${stamp}-${name}`);
    await saveLocalFile(fileKey, await sharp({ create: { width: 900, height: 1260, channels: 3, background: "#cc3322" } }).jpeg().toBuffer());
    localKeys.push(fileKey);
    return createFiller(
      req("/api/admin/library/fillers", "POST", {
        fileKey, fileName: name, title: `IT ${name}`, materialKind: "canvas", widthCm: 30, heightCm: 42, stockLimit: 3, ...over,
      }),
    );
  };
  const body = (over: Record<string, unknown> = {}) => {
    const printId = randomUUID();
    printIds.push(printId);
    return { printId, materialLabel: CANVAS, orderLineIds: [lineId], tileIds: [`${lineId}::1`], items: [{ designId: canvas.id, pieces: 1 }], ...over };
  };
  const count = (b: unknown) => countPrint(req("/api/workshop-board/filler-print", "POST", b));

  beforeAll(async () => {
    process.env.R2_ACCOUNT_ID = "local-dev";
    for (const role of ["admin", "workshop", "accountant"]) {
      const u = await prisma.user.create({ data: { name: `it-fillers-${role}-${stamp}`, role, password: hashPassword("x-not-used") } });
      userIds.push(u.id);
      sessions[role] = await createSession(u.id);
    }
    const key = testUploadKey(`${stamp}-client.png`);
    localKeys.push(key);
    await saveLocalFile(key, await sharp({ create: { width: 300, height: 420, channels: 3, background: "#3366cc" } }).png().toBuffer());
    const order = await prisma.order.create({
      data: {
        clientName: `IT fillers ${stamp}`, phone: `+3736${stamp}2`, status: "SENT_TO_WORKSHOP", publicToken: `it-fillers-${stamp}`, expiresAt: new Date(Date.now() + 864e5),
        orderLines: { create: { sortOrder: 0, productType: "large_format_print" } },
      },
      include: { orderLines: true },
    });
    orderId = order.id;
    lineId = order.orderLines[0]!.id;
    const file = await prisma.file.create({
      data: { orderId, orderLineId: lineId, fileName: "client.png", fileUrl: key, copies: 1, color: "color", paperType: "large_format" },
    });
    fileId = file.id;
    jar.admin = sessions.workshop!;
  });

  afterAll(async () => {
    await prisma.lfFillerPrint.deleteMany({ where: { id: { in: printIds } } });
    const rows = await prisma.lfFillerDesign.findMany({ where: { id: { in: designIds } } });
    await prisma.lfFillerDesign.deleteMany({ where: { id: { in: designIds } } });
    await prisma.order.deleteMany({ where: { id: orderId } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await Promise.all([...localKeys, ...rows.map((r) => r.storageKey)].map(deleteLocalFile));
    if (prevStorage === undefined) delete process.env.R2_ACCOUNT_ID;
    else process.env.R2_ACCOUNT_ID = prevStorage;
    await prisma.$disconnect();
  });

  it("an upload becomes a design whose file is kept under library/", async () => {
    const res = await upload("sunset.jpg");
    expect(res.status, await res.clone().text()).toBe(201);
    canvas = ((await res.json()) as { item: LfFillerDesignJson }).item;
    designIds.push(canvas.id);
    expect(canvas).toMatchObject({ materialKind: "canvas", widthCm: 30, heightCm: 42, stockLimit: 3, onShelf: 0, printedTotal: 0, pixelWidth: 900, pixelHeight: 1260 });
    expect(canvas).not.toHaveProperty("storageKey");
    const { storageKey } = await design(canvas.id);
    expect(storageKey).toMatch(/^library\/fillers\//);
    expect(await readLocalFile(storageKey)).not.toBeNull();

    const list = (await (await listFillers(req("/api/admin/library/fillers?kind=canvas", "GET"))).json()) as { items: LfFillerDesignJson[] };
    expect(list.items.some((i) => i.id === canvas.id)).toBe(true);
    const oracal = (await (await listFillers(req("/api/admin/library/fillers?kind=oracal", "GET"))).json()) as { items: LfFillerDesignJson[] };
    expect(oracal.items.some((i) => i.id === canvas.id)).toBe(false);
  });

  it("refuses foreign keys, unsupported and broken files", async () => {
    const { storageKey } = await design(canvas.id);
    for (const fileKey of [storageKey, "layouts/x.pdf", "uploads/../library/x.jpg"]) {
      expect((await upload("a.jpg", { fileKey })).status).toBe(400);
    }
    expect((await upload("a.svg")).status).toBe(415);
    const key = testUploadKey(`${stamp}-damaged.png`);
    localKeys.push(key);
    await saveLocalFile(key, Buffer.from("not a picture"));
    expect((await upload("broken.png", { fileKey: key })).status).toBe(422);
    expect((await upload("a.jpg", { fileKey: testUploadKey("nowhere.jpg") })).status).toBe(410);
    expect((await upload("a.jpg", { widthCm: 0 })).status).toBe(400);
  });

  it("staff only: no session, accountant; counting is for the workshop", async () => {
    for (const session of [null, sessions.accountant!]) {
      jar.admin = session;
      expect([401, 403]).toContain((await listFillers(req("/api/admin/library/fillers", "GET"))).status);
      expect([401, 403]).toContain((await upload("a.jpg")).status);
      expect([401, 403]).toContain((await count(body())).status);
    }
    jar.admin = sessions.admin!;
    expect((await listFillers(req("/api/admin/library/fillers", "GET"))).status).toBe(200);
    expect((await count(body())).status).toBe(403);
    jar.admin = sessions.workshop!;
  });

  it("layout PDF: the filler is read by its design id, without one nothing changes", async () => {
    const tile = `${lineId}::1`;
    const base = { materialLabel: CANVAS, printableWidthCm: 102, totalAlongCm: 51, tiles: [{ tileId: tile, fileId }] };
    const clientTile = { tileId: tile, label: "c", xCm: 0.5, yCm: 0.5, widthCm: 38, heightCm: 50, rotated: false };
    const fillerTile = { tileId: "filler::1", label: "f", xCm: 39.5, yCm: 0.5, widthCm: 38, heightCm: 50, rotated: false };
    const bytes = async (b: unknown) => {
      const res = await layoutPdf(req("/api/workshop-board/layout-pdf", "POST", b));
      expect(res.status, await res.clone().text()).toBe(200);
      const url = new URL(((await res.json()) as { downloadUrl: string }).downloadUrl, "http://localhost");
      const key = url.searchParams.get("key")!;
      localKeys.push(key);
      return PDFDocument.load((await readLocalFile(key))!);
    };
    const images = (doc: PDFDocument) => doc.getPage(0).node.Resources()!.toString().match(/\/Image-\d+/g)?.length ?? 0;
    const without = await bytes({ ...base, placements: [clientTile] });
    const withFiller = await bytes({ ...base, placements: [clientTile, fillerTile], fillers: [{ tileId: "filler::1", designId: canvas.id }] });
    expect(withFiller.getPage(0).getSize()).toEqual(without.getPage(0).getSize());
    expect(images(withFiller)).toBe(images(without) + 1);

    const bad = async (over: Record<string, unknown>) => {
      const res = await layoutPdf(req("/api/workshop-board/layout-pdf", "POST", { ...base, placements: [clientTile, fillerTile], fillers: [{ tileId: "filler::1", designId: canvas.id }], ...over }));
      return [res.status, ((await res.json()) as { error: string }).error];
    };
    expect(await bad({ fillers: [{ tileId: "filler::1", designId: randomUUID() }] })).toEqual([404, "filler_design_not_found"]);
    expect(await bad({ placements: [clientTile, { ...fillerTile, xCm: 30 }] })).toEqual([400, "filler_layout_invalid"]);
    expect(await bad({ fillers: [{ tileId: tile, designId: canvas.id }] })).toEqual([400, "Invalid request"]);

    const { storageKey } = await design(canvas.id);
    const kept = (await readLocalFile(storageKey))!;
    await deleteLocalFile(storageKey);
    const gone = await layoutPdf(req("/api/workshop-board/layout-pdf", "POST", { ...base, placements: [clientTile, fillerTile], fillers: [{ tileId: "filler::1", designId: canvas.id }] }));
    expect(gone.status).toBe(422);
    expect(((await gone.json()) as { message: string }).message).toContain("IT sunset.jpg");
    expect((await fillerFile(req("/x", "GET"), { params: Promise.resolve({ id: canvas.id }) })).status).toBe(404);
    await saveLocalFile(storageKey, kept);
  });

  it("«Напечатано»: five simultaneous clicks count once; orders and stock stay", async () => {
    const orderBefore = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { orderLines: true } });
    const movements = await prisma.stockMovement.count();
    const b = body({ items: [{ designId: canvas.id, pieces: 2 }] });
    const answers = await Promise.all(Array.from({ length: 5 }, () => count(b)));
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    const results = (await Promise.all(answers.map((r) => r.json()))) as LfFillerPrintResult[];
    expect(results.filter((r) => !r.alreadyCounted)).toHaveLength(1);
    expect(results.find((r) => !r.alreadyCounted)).toMatchObject({ pieces: 2, areaM2: 0.252, items: [{ onShelf: 2, stockLimit: 3 }] });
    expect(await design(canvas.id)).toMatchObject({ onShelf: 2, printedTotal: 2 });
    const log = await prisma.lfFillerPrint.findUniqueOrThrow({ where: { id: b.printId }, include: { items: true } });
    expect(log).toMatchObject({ materialKind: "canvas", pieces: 2, createdById: userIds[1], items: [{ pieces: 2, title: "IT sunset.jpg" }] });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { orderLines: true } })).toEqual(orderBefore);
    expect(await prisma.stockMovement.count()).toBe(movements);

    const changed = await count({ ...b, items: [{ designId: canvas.id, pieces: 1 }] });
    expect(changed.status).toBe(409);
    expect(((await changed.json()) as { code: string }).code).toBe("print_id_conflict");
  });

  it("the same layout under a new id needs a word from the operator", async () => {
    const b = body();
    const res = await count(b);
    expect(res.status).toBe(409);
    expect((await res.json()) as object).toMatchObject({ code: "repeat_layout", countedBy: `it-fillers-workshop-${stamp}` });
    expect((await design(canvas.id)).onShelf).toBe(2);
    expect((await count({ ...b, confirmRepeat: true })).status).toBe(200);
    expect(await design(canvas.id)).toMatchObject({ onShelf: 3, printedTotal: 3 });
  });

  it("counts nothing at all when one design is unknown or for another material", async () => {
    expect((await count(body({ tileIds: ["x"], items: [{ designId: canvas.id, pieces: 1 }, { designId: randomUUID(), pieces: 1 }] }))).status).toBe(404);
    expect((await count(body({ tileIds: ["x"], materialLabel: "ORACAL MATT 1.27*50m" }))).status).toBe(409);
    expect((await count(body({ tileIds: ["x"], materialLabel: "BANNER MATT" }))).status).toBe(409);
    expect((await count(body({ tileIds: ["x"], items: [{ designId: canvas.id, pieces: 0 }] }))).status).toBe(400);
    expect((await design(canvas.id)).printedTotal).toBe(3);
  });

  it("edit: shelf corrected only from the count on screen, material fixed once printed, archive", async () => {
    const patch = (b: unknown) => patchFiller(req("/x", "PATCH", b), { params: Promise.resolve({ id: canvas.id }) });
    const stale = await patch({ onShelf: { from: 2, to: 1 } });
    expect(stale.status).toBe(409);
    expect((await stale.json()) as object).toMatchObject({ code: "shelf_changed", item: { onShelf: 3 } });
    expect((await patch({ onShelf: { from: 3, to: 1 }, stockLimit: 5, title: "New" })).status).toBe(200);
    expect(await design(canvas.id)).toMatchObject({ onShelf: 1, stockLimit: 5, title: "New", printedTotal: 3 });
    expect((await patch({ materialKind: "oracal" })).status).toBe(409);
    expect((await patch({ onShelf: { from: 1, to: -1 } })).status).toBe(400);
    await patch({ archived: true });
    const list = (await (await listFillers(req("/api/admin/library/fillers", "GET"))).json()) as { items: LfFillerDesignJson[] };
    expect(list.items.some((i) => i.id === canvas.id)).toBe(false);
    expect((await patch({ archived: false })).status).toBe(200);
  });
});
