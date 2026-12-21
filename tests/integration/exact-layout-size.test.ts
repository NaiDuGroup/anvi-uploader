/**
 * One exact layout size on every way in (`lineArtwork.ts`, owner 2026-12-15):
 * a mug of the catalog takes a file of its print area's proportions only —
 * from staff, dealers, cabinet clients and guests — and a file whose size
 * cannot be read (CDR) is refused for clients and guests only. A picture is
 * judged by its pixels, never by the dpi written in it (96 dpi passes).
 *
 * Route handlers run in-process against a LOCAL database, files in `.local-uploads`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { deleteLocalFile, saveLocalFile } from "@/lib/local-storage";
import { orderConsentPayload } from "@/lib/orderConsent";
import { POST as createPublicOrder } from "@/app/api/orders/route";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as editAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { PATCH as patchMugLayout } from "@/app/api/admin/orders/[id]/mug-layout/route";
import { POST as staffReplace } from "@/app/api/orders/[id]/lines/[lineId]/replace-file/route";
import { POST as ownerReplace } from "@/app/api/cabinet/orders/[id]/lines/[lineId]/replace-file/route";
import { cleanupTestMugs, createTestMug } from "./mugSeed";

const req = (url: string, method: string, body: unknown): NextRequest =>
  new NextRequest(`http://localhost${url}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const lineCtx = (id: string, lineId: string) => ({ params: Promise.resolve({ id, lineId }) });
const stamp = `${Date.now()}`.slice(-7);
const PHONE = `+3736${stamp}4`;
const layout = {
  templateId: "text_photo" as const,
  text: "",
  fontFamily: "Roboto",
  textColor: "#000000",
  backgroundColor: "transparent",
  photoUrls: [] as string[],
  photoSettings: [] as Array<{ fitMode: "cover" | "contain"; alignment: "left" | "center" | "right" }>,
};
/** The mug's print area: `MUG_ATTRIBUTE_DEFAULTS`, 21 × 9.6 cm. */
const MUG = { widthCm: 21, heightCm: 9.6 };

/** Exact-size files: a picture at 96 dpi of the right shape, #11605's Marius.jpg shape, a PDF page, a CDR. */
const FILES = {
  good96: { name: "good.png", make: () => png(2016, 922, 96) },
  turned: { name: "turned.png", make: () => png(922, 2016, 300) },
  marius: { name: "Marius.png", make: () => png(1600, 581, 96) },
  dpi100: { name: "dpi100.png", make: () => png(827, 378, 300) },
  dpi150: { name: "dpi150.png", make: () => png(1240, 567, 72) },
  pdf: { name: "mug.pdf", make: () => pdf(21, 9.6) },
  pdfSmall: { name: "small.pdf", make: () => pdf(10.5, 4.8) },
  cdr: { name: "logo.cdr", make: async () => Buffer.from("RIFF\u0000\u0000\u0000\u0000CDR9vrsn — not a picture") },
} as const;
type FileKind = keyof typeof FILES;
const keyOf = (kind: FileKind): string => `uploads/1762251${stamp.slice(-6)}-abcdefgh-exact-${FILES[kind].name}`;

async function png(w: number, h: number, dpi: number): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: "#fff" } }).withMetadata({ density: dpi }).png().toBuffer();
}
async function pdf(wCm: number, hCm: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([(wCm / 2.54) * 72, (hCm / 2.54) * 72]);
  return Buffer.from(await doc.save());
}

describe.skipIf(!isLocalDb)("integration: exact layout size (mugs on every way in)", () => {
  let mug = "";
  let staffToken = "";
  let dealerToken = "";
  let clientToken = "";
  const customers: string[] = [];
  const users: string[] = [];

  const file = (kind: FileKind) => ({ fileName: FILES[kind].name, fileUrl: keyOf(kind), copies: 1, color: "color" as const });
  const mugLine = (kind: FileKind) => ({ productType: "mug", mugProductId: mug, mugLayoutData: layout, files: [file(kind)] });
  const as = (who: "staff" | "dealer" | "client" | "guest"): void => {
    cookieJar.admin = who === "staff" ? staffToken : null;
    cookieJar.customer = who === "dealer" ? dealerToken : who === "client" ? clientToken : null;
  };
  const guest = (kind: FileKind) => {
    as("guest");
    return createPublicOrder(
      req("/api/orders", "POST", { phone: PHONE, productType: "mug", mugProductId: mug, mugLayoutData: layout, files: [file(kind)], consent: orderConsentPayload() }),
    );
  };
  const staff = (kind: FileKind) => {
    as("staff");
    return createAdminOrder(req("/api/admin/orders", "POST", { phone: PHONE, lines: [mugLine(kind)] }));
  };
  const dealer = (kind: FileKind) => {
    as("dealer");
    return createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [mugLine(kind)] }));
  };
  const client = (kind: FileKind) => {
    as("client");
    return createPublicOrder(req("/api/orders", "POST", { lines: [mugLine(kind)] }));
  };
  const created = async (res: Response) => {
    const text = await res.clone().text();
    expect(res.status, text).toBe(201);
    const { id } = (await res.json()) as { id: string };
    return prisma.order.findUniqueOrThrow({ where: { id }, include: { orderLines: { include: { files: true } } } });
  };
  const refused = async (res: Response, reason: "proportions" | "size" | "unreadable" | "low_dpi") => {
    const body = (await res.json()) as { code?: string; artwork?: { needed: unknown; reason?: string; fileName?: string } };
    expect(res.status, JSON.stringify(body)).toBe(422);
    expect(body).toMatchObject({ code: "artwork_size", artwork: { needed: MUG, reason } });
    expect(body.artwork!.fileName).toBeTruthy();
  };

  beforeAll(async () => {
    for (const kind of Object.keys(FILES) as FileKind[]) await saveLocalFile(keyOf(kind), await FILES[kind].make());
    mug = (await createTestMug(500, { sellPrice: 100, skuPrefix: "IT-EXACT-M" })).id;
    const person = (isDealer: boolean, n: string) =>
      prisma.studioCustomer.create({ data: { kind: "INDIVIDUAL", phone: `+3739${stamp}${n}`, personName: `IT exact ${n} ${stamp}`, isDealer } });
    const d = await person(true, "1");
    const c = await person(false, "2");
    customers.push(d.id, c.id);
    const user = (name: string, role: string, studioCustomerId?: string) =>
      prisma.user.create({ data: { name: `it-exact-${name}-${stamp}@anvi.test`, role, password: hashPassword("x"), ...(studioCustomerId ? { studioCustomerId } : {}) } });
    const ud = await user("dealer", "customer", d.id);
    const uc = await user("client", "customer", c.id);
    const us = await user("staff", "admin");
    users.push(ud.id, uc.id, us.id);
    dealerToken = await createSession(ud.id);
    clientToken = await createSession(uc.id);
    staffToken = await createSession(us.id);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { OR: [{ clientId: { in: customers } }, { phone: PHONE }, { createdBy: { in: users } }] } });
    await cleanupTestMugs([mug]);
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.studioCustomer.deleteMany({ where: { id: { in: customers } } });
    for (const kind of Object.keys(FILES) as FileKind[]) await deleteLocalFile(keyOf(kind));
    await prisma.$disconnect();
  });

  beforeEach(() => as("guest"));

  it("a guest on print.anvi.md: the right shape at 96 dpi, turned, a PDF of the size pass; another shape, another page or a CDR do not", async () => {
    const before = await prisma.order.count();
    await refused(await guest("marius"), "proportions");
    await refused(await guest("pdfSmall"), "size");
    await refused(await guest("cdr"), "unreadable");
    expect(await prisma.order.count()).toBe(before);
    for (const kind of ["good96", "turned", "pdf"] as const) await created(await guest(kind));
  });

  it("a cabinet client (multi-line order): the same as a guest", async () => {
    await refused(await client("marius"), "proportions");
    await refused(await client("cdr"), "unreadable");
    await created(await client("good96"));
  });

  it.each([
    ["staff", staff],
    ["dealer", dealer],
  ] as const)("%s: another shape is refused, a CDR goes through unmeasured", async (_who, make) => {
    await refused(await make("marius"), "proportions");
    await created(await make("cdr"));
    await created(await make("good96"));
  });

  it("staff edit: an old order with a file of another shape still saves; a new one is refused", async () => {
    const order = await created(await staff("good96"));
    const l = order.orderLines[0]!;
    // Placed before the rule.
    await prisma.file.update({ where: { id: l.files[0]!.id }, data: { fileUrl: keyOf("marius") } });
    as("staff");
    const save = (files: object[]) =>
      editAdminOrder(req(`/api/admin/orders/${order.id}`, "PATCH", { phone: PHONE, lines: [{ ...mugLine("good96"), orderLineId: l.id, files }] }), ctx(order.id));
    const kept = await save([{ fileId: l.files[0]!.id, copies: 1, color: "color" }]);
    expect(kept.status, await kept.clone().text()).toBe(200);
    await refused(await save([file("marius")]), "proportions");
  });

  it("the staff mug layout editor saves the mug's size only", async () => {
    const order = await created(await staff("good96"));
    as("staff");
    const put = (kind: FileKind) =>
      patchMugLayout(req(`/api/admin/orders/${order.id}/mug-layout`, "PATCH", { mugLayoutData: layout, fileName: FILES[kind].name, fileUrl: keyOf(kind) }), ctx(order.id));
    await refused(await put("marius"), "proportions");
    const ok = await put("turned");
    expect(ok.status, await ok.clone().text()).toBe(200);
  });

  it("«Заменить файл»: a client must send a readable file of the size, staff may send a CDR", async () => {
    const order = await created(await client("good96"));
    const l = order.orderLines[0]!;
    const url = `/api/cabinet/orders/${order.id}/lines/${l.id}/replace-file`;
    const swap = (kind: FileKind) => ({ kind: "replace", fileId: l.files[0]!.id, files: [{ fileName: FILES[kind].name, fileUrl: keyOf(kind) }] });
    as("client");
    await refused(await ownerReplace(req(url, "POST", swap("marius")), lineCtx(order.id, l.id)), "proportions");
    await refused(await ownerReplace(req(url, "POST", swap("cdr")), lineCtx(order.id, l.id)), "unreadable");
    await prisma.orderLine.update({ where: { id: l.id }, data: { productionStatus: "NEEDS_LAYOUT", layoutIssueReason: "wrong_size" } });
    as("staff");
    await refused(await staffReplace(req(url, "POST", { files: [{ fileName: "Marius.png", fileUrl: keyOf("marius") }] }), lineCtx(order.id, l.id)), "proportions");
    const ok = await staffReplace(req(url, "POST", { files: [{ fileName: "logo.cdr", fileUrl: keyOf("cdr") }] }), lineCtx(order.id, l.id));
    expect(ok.status, await ok.clone().text()).toBe(200);
  });

  it("«Заменить файл»: under 150 dpi at the print size is refused for the owner and for staff, 150 dpi passes", async () => {
    const order = await created(await dealer("good96"));
    const l = order.orderLines[0]!;
    const url = `/api/cabinet/orders/${order.id}/lines/${l.id}/replace-file`;
    const files = (kind: FileKind) => [{ fileName: FILES[kind].name, fileUrl: keyOf(kind) }];
    as("dealer");
    await refused(await ownerReplace(req(url, "POST", { kind: "replace", fileId: l.files[0]!.id, files: files("dpi100") }), lineCtx(order.id, l.id)), "low_dpi");
    const own = await ownerReplace(req(url, "POST", { kind: "replace", fileId: l.files[0]!.id, files: files("dpi150") }), lineCtx(order.id, l.id));
    expect(own.status, await own.clone().text()).toBe(200);
    await prisma.orderLine.update({ where: { id: l.id }, data: { productionStatus: "NEEDS_LAYOUT", layoutIssueReason: "wrong_size" } });
    as("staff");
    await refused(await staffReplace(req(url, "POST", { files: files("dpi100") }), lineCtx(order.id, l.id)), "low_dpi");
    const ok = await staffReplace(req(url, "POST", { files: files("dpi150") }), lineCtx(order.id, l.id));
    expect(ok.status, await ok.clone().text()).toBe(200);
  });
});
