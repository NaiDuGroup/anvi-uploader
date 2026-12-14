/**
 * «Край холста» end to end on a real database, route handlers in-process:
 * cabinet create → dealer edit of the edge alone → workshop switch → layout PDF
 * reads the edge from the order line, never from the request.
 *
 * Needs a LOCAL database (refuses any other DATABASE_URL). No app server.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const jar = vi.hoisted(() => ({ customer: null as string | null, admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = name === "customer_session" ? jar.customer : name === "admin_session" ? jar.admin : null;
      return value ? { name, value } : undefined;
    },
  }),
  headers: async () => new Headers(),
}));
/** What the layout route hands to the PDF builder. */
const built = vi.hoisted(() => [] as { galleryWrapCmByTileId?: ReadonlyMap<string, number>; whiteEdgeCmByTileId?: ReadonlyMap<string, number> }[]);
vi.mock("@/lib/largeFormat/rollLayoutPdf", () => ({
  buildRollLayoutPdfBuffer: async (input: (typeof built)[number]) => (built.push(input), new Uint8Array([1])),
  buildSheetLayoutPdfBuffer: async (input: (typeof built)[number]) => (built.push(input), new Uint8Array([1])),
}));
vi.mock("@/lib/largeFormat/storeRollLayoutPdf", () => ({ storeRollLayoutPdf: async () => ({ downloadUrl: "/x" }) }));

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
import { POST as createOrder } from "@/app/api/cabinet/orders/route";
import { PUT as putOrder } from "@/app/api/cabinet/orders/[id]/route";
import { PATCH as patchEdge } from "@/app/api/workshop-board/canvas-edge/route";
import { POST as layoutPdf } from "@/app/api/workshop-board/layout-pdf/route";
import type { LargeFormatLineData } from "@/lib/largeFormat/types";
import { testUploadKey } from "./helpers";
import { cleanupTestLfMaterial, createTestLfMaterial, rollStock, type TestLfMaterial } from "./lfMaterialSeed";

const stamp = `${Date.now()}`.slice(-7);
const req = (url: string, method: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe.skipIf(!isLocalDb)("integration: canvas edge", () => {
  let canvas: TestLfMaterial;
  let banner: TestLfMaterial;
  let customerId = "";
  const userIds: string[] = [];
  const sessions: Record<string, string> = {};
  let orderId = "";

  const file = (name: string) => ({ fileName: name, fileUrl: testUploadKey(name), copies: 1, color: "color", paperType: "large_format" });
  const lfLine = (over: Record<string, unknown>) => ({
    productType: "large_format_print", largeFormatMaterialId: canvas.id, printWidthCm: 40, printHeightCm: 30, quantity: 1, files: [file("a.png")], ...over,
  });
  const lines = () => prisma.orderLine.findMany({ where: { orderId }, orderBy: { sortOrder: "asc" }, include: { files: true } });
  const data = (l: { largeFormatLineData: unknown }) => l.largeFormatLineData as LargeFormatLineData;

  beforeAll(async () => {
    canvas = await createTestLfMaterial(`Panza din bumbac IT ${stamp} 1.07*20m`, { stockLm: 20 });
    banner = await createTestLfMaterial(`BANNER MATT IT ${stamp}`, { stockLm: 20 });
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3736${stamp}1`, personName: `IT canvas ${stamp}`, isDealer: true },
    });
    customerId = customer.id;
    for (const role of ["customer", "admin", "workshop"]) {
      const u = await prisma.user.create({
        data: { name: `it-canvas-${role}-${stamp}`, role, password: hashPassword("x-not-used"), ...(role === "customer" ? { studioCustomerId: customer.id } : {}) },
      });
      userIds.push(u.id);
      sessions[role] = await createSession(u.id);
    }
    jar.customer = sessions.customer!;
  });

  afterAll(async () => {
    await cleanupTestLfMaterial(canvas);
    await cleanupTestLfMaterial(banner);
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.studioCustomer.deleteMany({ where: { id: customerId } });
    await prisma.$disconnect();
  });

  it("dealer create stores white on canvas only", async () => {
    const res = await createOrder(
      req("/api/cabinet/orders", "POST", {
        lines: [
          lfLine({ canvasEdge: "white" }),
          lfLine({ printWidthCm: 50, files: [file("b.png")] }),
          lfLine({ largeFormatMaterialId: banner.id, canvasEdge: "white", files: [file("c.png")] }),
        ],
      }),
    );
    expect(res.status, await res.clone().text()).toBe(201);
    orderId = ((await res.json()) as { id: string }).id;
    expect((await lines()).map((l) => data(l).canvasEdge)).toEqual(["white", undefined, undefined]);
  });

  it("dealer edit of the edge alone is saved, logged and keeps the studio price and the stock", async () => {
    const before = await lines();
    const manual = { ...data(before[1]!), totalSellPrice: 777, manualTotalSellPriceMdl: 777, computedTotalSellPriceMdl: data(before[1]!).totalSellPrice };
    await prisma.orderLine.update({ where: { id: before[1]!.id }, data: { largeFormatLineData: manual as never } });
    const stock = await rollStock(canvas.variantId);
    const res = await putOrder(
      req(`/api/cabinet/orders/${orderId}`, "PUT", {
        lines: before.map((l, i) => ({
          orderLineId: l.id,
          ...lfLine({
            largeFormatMaterialId: l.largeFormatMaterialId, printWidthCm: data(l).printWidthCm, files: [{ fileId: l.files[0]!.id }],
            canvasEdge: i === 1 ? "white" : i === 0 ? "white" : "mirror",
          }),
        })),
      }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const after = await lines();
    expect(after.map((l) => data(l).canvasEdge)).toEqual(["white", "white", undefined]);
    expect(data(after[1]!).totalSellPrice).toBe(777);
    expect(await rollStock(canvas.variantId)).toBeCloseTo(stock, 6);
    const log = await prisma.orderLog.findFirstOrThrow({ where: { orderId, action: "dealer_edited" } });
    const changes = (log.metadata as { changes: { kind: string; to?: string }[] }).changes;
    expect(changes.filter((c) => c.kind.startsWith("line_"))).toMatchObject([{ kind: "line_canvas_edge", to: "white" }]);
  });

  it("workshop switches it at any time; once logged; others may not", async () => {
    const [first, , bannerLine] = await lines();
    const patch = (body: Record<string, unknown>) => patchEdge(req("/api/workshop-board/canvas-edge", "PATCH", { orderId, lineId: first!.id, edge: "mirror", ...body }));
    jar.admin = null;
    expect((await patch({})).status).toBe(401);
    jar.admin = sessions.admin!;
    expect((await patch({})).status).toBe(403);
    jar.admin = sessions.workshop!;
    await prisma.orderLine.update({ where: { id: first!.id }, data: { productionStatus: "DONE" } });

    expect(await (await patch({})).json()).toMatchObject({ edge: "mirror", changed: true });
    expect(await (await patch({})).json()).toMatchObject({ changed: false });
    const now = (await lines())[0]!;
    const { canvasEdge: _edge, ...rest } = data(first!);
    expect(_edge).toBe("white");
    expect(data(now)).toEqual(rest);
    const logs = await prisma.orderLog.findMany({ where: { orderId, action: "line_canvas_edge" } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ oldValue: "white", newValue: "mirror", metadata: { orderLineId: first!.id } });

    expect((await patch({ edge: "black" })).status).toBe(400);
    expect((await patch({ lineId: "nope" })).status).toBe(404);
    expect((await patch({ orderId: "nope" })).status).toBe(404);
    expect((await patch({ lineId: bannerLine!.id })).status).toBe(409);
  });

  it("the layout PDF takes the edge of each tile from the order line", async () => {
    const [a, b] = await lines();
    const place = (tileId: string, xCm: number) => ({ tileId, label: tileId, xCm, yCm: 0, widthCm: 48, heightCm: 38, rotated: false });
    const res = await layoutPdf(
      req("/api/workshop-board/layout-pdf", "POST", {
        materialLabel: canvas.name, printableWidthCm: 102, totalAlongCm: 40,
        placements: [place("a::1", 0), place("b::1", 50)],
        // A client-sent edge is not part of the contract and changes nothing.
        tiles: [{ tileId: "a::1", fileId: a!.files[0]!.id, canvasEdge: "white" }, { tileId: "b::1", fileId: b!.files[0]!.id }],
      }),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    expect([...built.at(-1)!.galleryWrapCmByTileId!]).toEqual([["a::1", 4]]);
    expect([...built.at(-1)!.whiteEdgeCmByTileId!]).toEqual([["b::1", 4]]);
  });
});
