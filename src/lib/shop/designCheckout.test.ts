import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const db = vi.hoisted(() => ({
  order: { update: vi.fn() },
  stockVariant: { findMany: vi.fn(async () => [] as unknown[]) },
  stockItem: { findMany: vi.fn(async () => [] as unknown[]) },
  printPricePreset: { findMany: vi.fn(async () => [] as unknown[]) },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db, HEAVY_TX_OPTIONS: {} }));
const quote = vi.hoisted(() => ({ quotePublicLines: vi.fn() }));
vi.mock("@/lib/publicQuote/publicQuote", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/publicQuote/publicQuote")>()),
  quotePublicLines: quote.quotePublicLines,
}));
const create = vi.hoisted(() => ({ resolveOrderLines: vi.fn(), createOrderWithResolvedLines: vi.fn() }));
vi.mock("@/lib/orderCreate/orderLines", () => create);
vi.mock("@/lib/findClientByOrderPhone", () => ({ findClientIdByOrderPhone: vi.fn() }));
const files = vi.hoisted(() => ({ copyUploadToShopOrders: vi.fn() }));
vi.mock("./shopFiles", () => files);
vi.mock("./account/customers", () => ({ findOrCreateShopCustomer: vi.fn(async () => null) }));
const accountData = vi.hoisted(() => ({ loadReusableShopFiles: vi.fn(async (): Promise<Map<string, unknown[]>> => new Map()) }));
vi.mock("./account/data", () => accountData);
vi.mock("@/lib/storefront/lineLabelsServer", () => ({ loadShopLineLabels: vi.fn(async () => null) }));
const sizeCheck = vi.hoisted(() => ({ assertLineArtwork: vi.fn(async (...args: unknown[]): Promise<void> => void args) }));
vi.mock("@/lib/files/lineArtworkServer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/files/lineArtworkServer")>()),
  assertLineArtwork: sizeCheck.assertLineArtwork,
}));

import { mugLayoutDataSchema, notebookLayoutDataSchema, penLayoutDataSchema } from "@/lib/validations";
import { checkoutLine, parseCart, serializeCart, type CartLine } from "@/lib/storefront/cart";
import { designCartLine, type ShopDesignLayout } from "@/lib/storefront/design";
import { runShopCheckout } from "./checkout";
import { shopCheckoutRequestSchema } from "./checkoutSchema";
import { applyShopDesign, designFilePaperType, shopLineDesignSchema } from "./designLine";
import { ArtworkSizeError } from "@/lib/files/lineArtwork";

const FILE = "uploads/1762250000000-abcdefgh-mug-layout-1.png";
const PHOTO = "uploads/1762250000001-ijklmnop-mug-photo-1.jpg";

const LAYOUT: ShopDesignLayout = {
  templateId: "photo-text",
  text: "La mulți ani!",
  fontFamily: "Lobster",
  textColor: "#000000",
  backgroundColor: "transparent",
  photoUrls: [PHOTO],
  photoSettings: [{ fitMode: "cover", alignment: "center", verticalAlignment: "center", naturalWidth: 1200, naturalHeight: 800 }],
};

function editorLine(kind: "mug" | "notebook" | "pen" = "mug"): CartLine {
  return designCartLine({
    kind,
    slug: "cana-alba",
    variantId: "11111111-2222-4333-8444-555555555555",
    quantity: 2,
    file: { fileKey: FILE, fileName: "mug-layout-1.png", sizeBytes: 123456 },
    layout: LAYOUT,
    preview: "data:image/jpeg;base64,AAAA",
    title: "Cană albă",
    optionsText: "Alb",
    image: "/img/mug.jpg",
    lastTotal: 300,
    id: "line-1",
    addedAt: 1,
  });
}

function checkoutBody(lines: unknown[]) {
  return {
    locale: "ro",
    customer: { name: "Ion", phone: "069123456" },
    delivery: { method: "pickup" },
    lines,
    acceptTerms: true,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sizeCheck.assertLineArtwork.mockResolvedValue(undefined);
  quote.quotePublicLines.mockResolvedValue({
    currency: "MDL",
    lines: [{ ok: true, kind: "mug", quantity: 2, unitPrice: 150, total: 300, currency: "MDL" }],
    subtotal: 300,
  });
  files.copyUploadToShopOrders.mockImplementation(async (k: string) => k.replace(/^uploads\//, "shop-orders/"));
  create.resolveOrderLines.mockImplementation(async (inputs: unknown[]) => ({
    resolved: inputs.map((input) => ({ input })),
    lfLineTotalsMdl: new Map(),
  }));
  create.createOrderWithResolvedLines.mockResolvedValue({ id: "o-1", orderNumber: 7, publicToken: "tok" });
});

describe("editor design → cart line", () => {
  it("is a normal mug line with the print file, layout and thumbnail", () => {
    const l = editorLine();
    expect(l.quote).toEqual({ kind: "mug", productId: "11111111-2222-4333-8444-555555555555", quantity: 2 });
    expect(l.files).toEqual([{ fileKey: FILE, fileName: "mug-layout-1.png", sizeBytes: 123456 }]);
    expect(l.image).toBe("data:image/jpeg;base64,AAAA");
    expect(l.design).toEqual({ editor: "mug", layout: LAYOUT, preview: "data:image/jpeg;base64,AAAA" });
  });

  it("falls back to the product photo without a (too big) preview", () => {
    const l = designCartLine({ ...editorLineArgs(), preview: `data:image/jpeg;base64,${"A".repeat(90_000)}` });
    expect(l.image).toBe("/img/mug.jpg");
    expect(l.design.preview).toBeUndefined();
  });

  it("survives localStorage (serialize → parse) and drops a malformed design but keeps the line", () => {
    const l = editorLine();
    expect(parseCart(serializeCart([l]))).toEqual([{ ...l }]);
    const broken = { ...l, design: { editor: "mug", layout: { templateId: "x" } } };
    const [back] = parseCart(JSON.stringify({ v: 1, lines: [broken] }));
    expect(back!.design).toBeUndefined();
    expect(back!.files).toHaveLength(1);
    // A design of another kind than the line is ignored.
    const wrongKind = { ...l, design: { ...l.design, editor: "pen" } };
    expect(parseCart(JSON.stringify([wrongKind]))[0]!.design).toBeUndefined();
  });

  it("sends the layout (not the thumbnail) to the checkout", () => {
    const body = checkoutLine(editorLine());
    expect(body.design).toEqual({ editor: "mug", layout: LAYOUT });
    expect(JSON.stringify(body)).not.toContain("data:image");
    expect(shopCheckoutRequestSchema.safeParse(checkoutBody([body])).success).toBe(true);
  });
});

function editorLineArgs() {
  return {
    kind: "mug" as const,
    slug: "cana-alba",
    variantId: "v-1",
    quantity: 1,
    file: { fileKey: FILE, fileName: "a.png" },
    layout: LAYOUT,
    preview: null as string | null,
    title: "Cană",
    optionsText: "",
    image: "/img/mug.jpg",
    lastTotal: null,
    id: "l",
    addedAt: 0,
  };
}

describe("checkout design schema", () => {
  it("accepts the studio layout and gives what the studio validator accepts", () => {
    const parsed = shopLineDesignSchema.parse({ editor: "mug", layout: LAYOUT });
    expect(mugLayoutDataSchema.safeParse(parsed.layout).success).toBe(true);
    expect(notebookLayoutDataSchema.safeParse(parsed.layout).success).toBe(true);
    expect(penLayoutDataSchema.safeParse(parsed.layout).success).toBe(true);
  });

  it("refuses photo keys that are not order uploads", () => {
    for (const key of ["shop-orders/1762250000000-x.jpg", "catalog/mug.png", "uploads/../secret", "https://x.example/a.jpg"]) {
      expect(shopLineDesignSchema.safeParse({ editor: "mug", layout: { ...LAYOUT, photoUrls: [key] } }).success).toBe(false);
    }
    expect(shopLineDesignSchema.safeParse({ editor: "tshirt", layout: LAYOUT }).success).toBe(false);
  });
});

describe("applyShopDesign", () => {
  const base = {
    customerType: "retail" as const,
    files: [{ fileName: "a.png", fileUrl: "shop-orders/1-a.png", copies: 2, color: "color" as const }],
  };
  it("puts the layout on the line and the editor paper type on its file, per kind", () => {
    const design = shopLineDesignSchema.parse({ editor: "notebook", layout: LAYOUT });
    const out = applyShopDesign({ ...base, productType: "notebook", notebookProductId: "n" }, design);
    expect(out.notebookLayoutData).toEqual(design.layout);
    expect(out.files[0]!.paperType).toBe("notebook_layout");
    expect(designFilePaperType("pen")).toBe("pen_layout");
  });
  it("leaves lines without a design (or of another kind) unchanged", () => {
    const input = { ...base, productType: "mug" as const, mugProductId: "m" };
    expect(applyShopDesign(input, undefined)).toBe(input);
    expect(applyShopDesign(input, shopLineDesignSchema.parse({ editor: "pen", layout: LAYOUT }))).toBe(input);
  });
});

describe("runShopCheckout with an editor line", () => {
  it("creates the order line like the studio editor: mug_layout file + mugLayoutData", async () => {
    const res = await runShopCheckout(checkoutBody([checkoutLine(editorLine())]), { NODE_ENV: "development" });
    expect(res.status).toBe(201);
    const [input] = create.resolveOrderLines.mock.calls[0]![0];
    expect(input).toMatchObject({
      productType: "mug",
      mugProductId: "11111111-2222-4333-8444-555555555555",
      mugLayoutData: { ...LAYOUT },
      files: [{ fileName: "mug-layout-1.png", fileUrl: "shop-orders/1762250000000-abcdefgh-mug-layout-1.png", copies: 2, color: "color", paperType: "mug_layout" }],
    });
    const args = create.createOrderWithResolvedLines.mock.calls[0]![0];
    expect(args.shopLineData[0]).toMatchObject({ kind: "mug", editor: "mug" });
  });

  it("a design line of a mug is measured like any other (the editor drew the print area itself)", async () => {
    const res = await runShopCheckout(checkoutBody([checkoutLine(editorLine())]), { NODE_ENV: "development" });
    expect(res.status).toBe(201);
    expect(sizeCheck.assertLineArtwork).toHaveBeenCalledTimes(1);
    expect(sizeCheck.assertLineArtwork.mock.calls[0]![2]).toEqual({ strict: true });
  });

  it("«Repetă comanda» of a Studio file is measured too, on the stored file itself", async () => {
    const STORED = "shop-orders/1762250000000-abcdefgh-mug-layout-1.png";
    accountData.loadReusableShopFiles.mockResolvedValueOnce(new Map([[STORED, [{ editor: "mug", variantId: "11111111-2222-4333-8444-555555555555" }]]]));
    const { design: _d, ...plain } = checkoutLine(editorLine());
    void _d;
    const res = await runShopCheckout(checkoutBody([{ ...plain, files: [{ fileKey: STORED, fileName: "mug-layout-1.png" }] }]), { NODE_ENV: "development" }, { customerId: "c-1" });
    expect(res.status).toBe(201);
    expect(files.copyUploadToShopOrders).not.toHaveBeenCalled();
    expect(sizeCheck.assertLineArtwork).toHaveBeenCalledWith(expect.anything(), [expect.objectContaining({ fileUrl: STORED })], { strict: true });
  });

  it("a raw file sent with a made-up old-editor design is refused for its size (no bypass)", async () => {
    sizeCheck.assertLineArtwork.mockRejectedValueOnce(new ArtworkSizeError({ fileName: "Marius.jpg", needed: { widthCm: 21, heightCm: 9.6 }, actual: null, reason: "proportions" }));
    const raw = { ...checkoutLine(editorLine()), files: [{ fileKey: FILE, fileName: "Marius.jpg" }], design: { editor: "mug", layout: { ...LAYOUT, templateId: "photo-text" } } };
    const res = await runShopCheckout(checkoutBody([raw]), { NODE_ENV: "development" });
    expect(res).toMatchObject({ status: 422, body: { error: "line_unavailable", index: 0, code: "artwork_size", artwork: { needed: { widthCm: 21, heightCm: 9.6 } } } });
    expect(create.createOrderWithResolvedLines).not.toHaveBeenCalled();
  });

  it("a made-up design (another kind, or a Studio one never approved) is refused: it would skip the size check", async () => {
    const forged = { ...checkoutLine(editorLine()), design: { editor: "pen", layout: LAYOUT } };
    expect(await runShopCheckout(checkoutBody([forged]), { NODE_ENV: "development" })).toMatchObject({
      status: 422,
      body: { error: "line_unavailable", index: 0, code: "own_file_needs_design" },
    });
    const unapproved = { ...checkoutLine(editorLine()), design: { editor: "mug", layout: { ...LAYOUT, templateId: "studio:foto" } } };
    expect((await runShopCheckout(checkoutBody([unapproved]), { NODE_ENV: "development" })).status).toBe(422);
    expect(files.copyUploadToShopOrders).not.toHaveBeenCalled();
    expect(create.createOrderWithResolvedLines).not.toHaveBeenCalled();
  });

  it("an uploaded-file line stays as before (no layout, no paper type)", async () => {
    const { design: _d, ...plain } = editorLine();
    void _d;
    await runShopCheckout(checkoutBody([checkoutLine(plain)]), { NODE_ENV: "development" });
    const [input] = create.resolveOrderLines.mock.calls[0]![0];
    expect(input.mugLayoutData).toBeUndefined();
    expect(input.files[0].paperType).toBeUndefined();
  });
});

describe("withMainUvZone", () => {
  it("measures a UV pen's Studio file against the barrel the Studio draws, other zones kept", async () => {
    const { withMainUvZone } = await import("./checkout");
    const src = { productType: "uv_print", uvLineData: { source: "stock", zones: [{ id: "main", widthCm: 4, heightCm: 1.5, customSize: false }, { id: "back", widthCm: 3, heightCm: 1 }] } };
    expect(withMainUvZone(src, { widthCm: 4, heightCm: 0.6 })).toEqual({
      productType: "uv_print",
      uvLineData: { source: "stock", zones: [{ id: "main", widthCm: 4, heightCm: 0.6, customSize: false }, { id: "back", widthCm: 3, heightCm: 1 }] },
    });
    expect(withMainUvZone({ productType: "mug" }, { widthCm: 4, heightCm: 0.6 })).toEqual({ productType: "mug" });
  });
});
