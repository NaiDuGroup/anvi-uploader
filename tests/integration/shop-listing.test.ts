import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { MUG_ATTRIBUTE_DEFAULTS } from "@/lib/mug/mugVariantAttributes";
import { createMugCatalogItem } from "@/lib/mug/mugCatalogWrite";
import { EMPTY_SHOP_LISTING, type ShopListing } from "@/lib/storefront/shopListing";
import type { ShopListingEditorJson, ShopListingStateJson } from "@/lib/storefront/shopListingJson";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN } from "./helpers";
import { cleanupTestMugs } from "./mugSeed";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

const STAMP = Date.now().toString(36);
const SLUG = `cana-it-${STAMP}`;
const CODE_SKU = "S1-KB-320";
const SECRET = `SECRET-${STAMP}`;

/** «Показывать на сайте»: a 180 ml mug goes from the stock card to an order on the shop and back. */
describe.skipIf(!shouldRun)("integration: show a stock item on the site", () => {
  let staff: string;
  const mugs: { id: string; itemId: string; sku: string }[] = [];
  /** The code mug when this database has none. */
  let codeMug: { id: string; itemId: string; created: boolean };

  async function makeMug(sku: string, over: { imageUrl?: string | null; sellPrice?: number | null; tiers?: boolean } = {}) {
    const v = await prisma.$transaction((tx) =>
      createMugCatalogItem(
        tx,
        {
          sku,
          nameRo: "Cană IT 180 ml",
          nameRu: "Кружка IT 180 мл",
          nameEn: "IT mug 180 ml",
          stockQuantity: 35,
          sellPrice: over.sellPrice === undefined ? 120 : over.sellPrice,
          dealerPrice: 60,
          purchaseCost: 21.37,
          imageUrl: over.imageUrl === undefined ? "catalog/mugs/it.png" : over.imageUrl,
          ...MUG_ATTRIBUTE_DEFAULTS,
          printWidthCm: 17,
          printHeightCm: 7,
          bodyHeightCm: 7.5,
          topDiameterCm: 7,
          bottomDiameterCm: 7,
          isActive: true,
          sortOrder: 0,
          internalNotes: SECRET,
        },
        null,
      ),
    );
    if (over.tiers !== false) {
      await prisma.stockVariant.update({
        where: { id: v.id },
        data: {
          supplierCode: SECRET,
          priceTiers: [
            { minQty: 1, priceMdl: 120 },
            { minQty: 2, priceMdl: 90 },
            { minQty: 10, priceMdl: 70 },
          ],
        },
      });
    }
    return { id: v.id, itemId: v.itemId, sku };
  }

  beforeAll(async () => {
    staff = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    mugs.push(await makeMug(`IT-SITE-${STAMP}-A`.toUpperCase()));
    mugs.push(await makeMug(`IT-SITE-${STAMP}-B`.toUpperCase()));
    mugs.push(await makeMug(`IT-SITE-${STAMP}-C`.toUpperCase(), { imageUrl: null, sellPrice: null, tiers: false }));
    const existing = await prisma.stockVariant.findFirst({ where: { item: { sku: CODE_SKU } }, select: { id: true, itemId: true } });
    codeMug = existing ? { ...existing, created: false } : { ...(await makeMug(CODE_SKU, { tiers: false })), created: true };
    await prisma.stockItem.update({ where: { id: codeMug.itemId }, data: { isActive: true } });
    await prisma.stockVariant.update({ where: { id: codeMug.id }, data: { isActive: true, sellPrice: 130 } });
  });

  afterAll(async () => {
    await prisma.$executeRaw`UPDATE stock_items SET shop_listing = NULL WHERE id = ${codeMug.itemId}`;
    await cleanupTestMugs([...mugs.map((m) => m.id), ...(codeMug.created ? [codeMug.id] : [])]);
    await prisma.$disconnect();
  });

  const listing = (p: Partial<ShopListing> = {}): ShopListing => ({
    ...EMPTY_SHOP_LISTING,
    visible: true,
    category: "cani",
    slug: SLUG,
    name: { ro: "Cană IT mică", ru: "Кружка IT маленькая", en: "" },
    description: { ro: "Cană <script>alert(1)</script>", ru: "Кружка", en: "" },
    optionLabel: { ro: "Albă", ru: "Белая", en: "" },
    ...p,
  });

  async function put(itemId: string, body: unknown, cookie: string | null = staff) {
    const res = await fetch(`${baseUrl()}/api/admin/stock/items/${itemId}/shop-listing`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: (await res.json()) as ShopListingEditorJson & { error?: string; issues?: string[] } };
  }

  async function page(path: string): Promise<{ status: number; html: string }> {
    const res = await fetch(`${baseUrl()}/shop${path}`);
    return { status: res.status, html: await res.text() };
  }

  async function quote(variantId: string, quantity: number) {
    const res = await fetch(`${baseUrl()}/api/public/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({ lines: [{ kind: "mug", productId: variantId, quantity }], locale: "ro" }),
    });
    return (await res.json()).lines[0] as { ok: boolean; total?: number; code?: string };
  }

  async function checkout(variantId: string, quantity: number) {
    // A layout of the mug's print area (17 × 7 cm): the checkout measures own files (`lineArtwork.ts`).
    const png = await sharp({ create: { width: 2008, height: 827, channels: 3, background: "#fff" } }).png().toBuffer();
    const up = await fetch(`${baseUrl()}/api/upload-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({ fileName: "poza.png", contentType: "image/png", fileSize: png.byteLength, scope: "order" }),
    });
    const { uploadUrl, fileKey } = (await up.json()) as { uploadUrl: string; fileKey: string };
    await fetch(new URL(uploadUrl, baseUrl()), { method: "PUT", headers: { "Content-Type": "image/png", Cookie: staff }, body: new Uint8Array(png) });
    const res = await fetch(`${baseUrl()}/api/shop/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({
        locale: "ro",
        customer: { name: "IT Site", phone: "+37369000777" },
        delivery: { method: "pickup" },
        lines: [{ quote: { kind: "mug", productId: variantId, quantity }, files: [{ fileKey, fileName: "poza.png" }], title: "Cană IT mică" }],
        acceptTerms: true,
      }),
    });
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  }

  it("only stock managers read or change it", async () => {
    const admin = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    const accountant = (await login("e2e-accountant@anvi.test", TEST_ADMIN.password)).cookie;
    const url = `${baseUrl()}/api/admin/stock/items/${mugs[0]!.itemId}/shop-listing`;
    expect((await put(mugs[0]!.itemId, listing(), null)).status).toBe(401);
    for (const cookie of [admin, accountant]) {
      expect((await put(mugs[0]!.itemId, listing(), cookie)).status).toBe(403);
      expect((await fetch(url, { headers: { Cookie: cookie } })).status).toBe(403);
    }
  });

  it("an incomplete item is refused with the list of what is missing", async () => {
    const r = await put(mugs[2]!.itemId, listing({ category: null, name: { ro: "X", ru: "", en: "" }, slug: "" }));
    expect(r.status).toBe(422);
    expect(r.json).toMatchObject({ error: "shop_listing_incomplete", issues: ["no_price", "no_photo", "name_ru", "category"] });
    expect((await put(mugs[0]!.itemId, listing({ slug: "cana-alba" }))).json.issues).toEqual(["slug_taken"]);
    expect((await put(mugs[0]!.itemId, { ...listing(), cost: 1 })).status).toBe(400);
    expect((await page(`/p/${SLUG}`)).status).toBe(404);
  });

  it("published: page, category and prices at 1 / 2 / 10 pieces", async () => {
    const r = await put(mugs[0]!.itemId, listing());
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ state: "on", slug: SLUG, issues: [] });
    const p = await page(`/p/${SLUG}`);
    expect(p.status).toBe(200);
    expect(p.html).toContain("Cană IT mică");
    // Plain text on the page; nothing of the purchase side.
    expect(p.html).not.toContain("<script>alert(1)");
    expect(p.html).not.toContain(SECRET);
    expect(p.html).not.toContain("21.37");
    expect((await page("/cani")).html).toContain(`/shop/p/${SLUG}`);
    expect(await quote(mugs[0]!.id, 1)).toMatchObject({ ok: true, total: 120 });
    expect(await quote(mugs[0]!.id, 2)).toMatchObject({ ok: true, total: 180 });
    expect(await quote(mugs[0]!.id, 10)).toMatchObject({ ok: true, total: 700 });
  });

  it("the address stays after the first publication and is taken for the others", async () => {
    const renamed = await put(mugs[0]!.itemId, listing({ slug: `${SLUG}-alt` }));
    expect(renamed.json.slug).toBe(SLUG);
    expect((await put(mugs[1]!.itemId, listing())).json.issues).toEqual(["slug_taken"]);
  });

  it("another mug joins it as a colour: one card, two options", async () => {
    const r = await put(
      mugs[1]!.itemId,
      listing({ slug: "", joinSlug: SLUG, hex: "#dc002e", optionLabel: { ro: "Roșu IT", ru: "Красный IT", en: "" } }),
    );
    expect(r.json).toMatchObject({ state: "on", slug: SLUG });
    expect((await page(`/p/${SLUG}`)).html).toContain("Roșu IT");
    expect((await put(mugs[0]!.itemId, listing({ joinSlug: "cana-alba" }))).json.issues).toContain("has_joined");
  });

  it("checked out at the run-size price; the order shows the product", async () => {
    const r = await checkout(mugs[0]!.id, 2);
    expect(r.status).toBe(201);
    expect(r.json.subtotal).toBe(180);
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: r.json.orderId as string },
      include: { orderLines: true },
    });
    expect(order.orderLines[0]!.stockVariantId).toBe(mugs[0]!.id);
    // Staff note in Russian from the listing.
    expect(order.notes).toContain("Кружка IT маленькая");
  });

  it("hidden: no page, no price, no order — also for its colours", async () => {
    const r = await put(mugs[0]!.itemId, listing({ visible: false }));
    expect(r.json.state).toBe("hidden");
    expect((await page(`/p/${SLUG}`)).status).toBe(404);
    expect((await page("/cani")).html).not.toContain(SLUG);
    for (const m of [mugs[0]!, mugs[1]!]) {
      expect(await quote(m.id, 1)).toMatchObject({ ok: false, code: "shop_item_hidden" });
      const order = await checkout(m.id, 1);
      expect(order.status).toBe(422);
      expect(order.json).toMatchObject({ error: "line_unavailable", index: 0, code: "shop_item_hidden" });
    }
    const states = (await (
      await fetch(`${baseUrl()}/api/admin/stock/shop-listings?category=mugs`, { headers: { Cookie: staff } })
    ).json()) as { items: ShopListingStateJson[] };
    const of = (id: string) => states.items.find((i) => i.itemId === id);
    expect(of(mugs[0]!.itemId)?.state).toBe("hidden");
    expect(of(mugs[1]!.itemId)).toMatchObject({ state: "problem", issues: ["join_not_found"] });
    expect(of(mugs[2]!.itemId)?.state).toBe("off");
    // Shown again at the same address.
    expect((await put(mugs[0]!.itemId, listing({ slug: "" }))).json.slug).toBe(SLUG);
    expect(await quote(mugs[1]!.id, 1)).toMatchObject({ ok: true, total: 120 });
  });

  it("a code product: hidden and shown again, its texts stay the code's", async () => {
    const off = await put(codeMug.itemId, listing({ visible: false, name: { ro: "Alt nume", ru: "Другое имя", en: "" } }));
    expect(off.json).toMatchObject({ state: "hidden", codeProduct: { slug: "cana-alba" } });
    expect(await quote(codeMug.id, 1)).toMatchObject({ ok: false, code: "shop_item_hidden" });
    expect((await checkout(codeMug.id, 1)).status).toBe(422);
    const on = await put(codeMug.itemId, listing({ visible: true }));
    expect(on.json).toMatchObject({ state: "on", slug: "cana-alba", listing: null });
    expect(await quote(codeMug.id, 1)).toMatchObject({ ok: true, total: 130 });
    const html = (await page("/p/cana-alba")).html;
    expect(html).not.toContain("Alt nume");
  });
});
