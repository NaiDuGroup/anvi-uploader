import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { StockApiError } from "@/lib/stock/unified/apiRoute";
import { parseStockItemDescription } from "@/lib/stock/unified/itemDescription";
import { loadShopCatalog } from "./catalog";
import { firstTierPrice, priceTierTable, SHOP_PRODUCTS, shopOptionOwner } from "./catalogConfig";
import type { Localized } from "./i18n";
import { loadDtfFormats, SHOP_LISTING_ROW_SELECT, toShopListingRow } from "./shopConfigServer";
import { shopOrigin } from "./shopHost";
import {
  EMPTY_SHOP_LISTING,
  SHOP_LISTING_LIMITS,
  defaultShopCategory,
  evaluateShopListing,
  freeShopSlug,
  mugColorInside,
  parseShopListing,
  shopJoinTargets,
  shopSlugFromName,
  type ShopListing,
  type ShopListingContext,
} from "./shopListing";
import { mergeShopProducts, shopListingFacts, type ShopListingRow } from "./shopPublished";
import type { ShopListingEditorJson, ShopListingState, ShopListingStateJson } from "./shopListingJson";
import { reservedShopSlugs } from "./shopSlugs";

/**
 * «На сайте» section of the stock item card and the badges of the stock
 * lists: what the shop makes of an item, and the one writer of
 * `StockItem.shopListing`.
 */

type Db = Prisma.TransactionClient | typeof prisma;

async function listingRows(db: Db): Promise<ShopListingRow[]> {
  const rows = await db.stockItem.findMany({
    where: { shopListing: { not: Prisma.AnyNull } },
    select: SHOP_LISTING_ROW_SELECT,
  });
  return rows.map(toShopListingRow);
}

async function itemRow(db: Db, id: string): Promise<ShopListingRow> {
  const item = await db.stockItem.findUnique({ where: { id }, select: SHOP_LISTING_ROW_SELECT });
  if (!item) throw new StockApiError(404, "not_found");
  return toShopListingRow(item);
}

/** Russian colour words of the code catalog → the label in every language («Белый» → «Alb» / «White»). */
function colorLabel(ru: string): Localized {
  const key: string = ru.trim().toLowerCase().replace(/ё/g, "е");
  if (!key) return { ro: "", ru: "", en: "" };
  for (const p of SHOP_PRODUCTS) {
    for (const o of p.options) if (o.label.ru.toLowerCase().replace(/ё/g, "е") === key) return { ...o.label };
  }
  return { ro: "", ru: ru.trim().charAt(0).toUpperCase() + ru.trim().slice(1), en: "" };
}

function option(row: ShopListingRow, key: string): string {
  const options: unknown = row.variants.find((v) => v.isActive)?.options;
  const v: unknown = options != null && typeof options === "object" ? (options as Record<string, unknown>)[key] : null;
  return typeof v === "string" ? v.trim() : "";
}

/** Swatch: the inside of a white mug, else the variant's colour, else the item's own. */
function defaultHex(row: ShopListingRow, attributes: Record<string, unknown>): string {
  const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
  const candidates: unknown[] = [
    mugColorInside(attributes) ? attributes.innerColorHex : null,
    option(row, "colorHex"),
    attributes.bodyColorHex, attributes.coverColorHex,
  ];
  const hit = candidates.find(isHex);
  return hit ? hit.toLowerCase() : "#ffffff";
}

/** A listing prefilled from the card, for an item that has none. */
function defaultListing(row: ShopListingRow, description: unknown): ShopListing {
  const d = parseStockItemDescription(description);
  const cut = (v: string, max: number): string => v.trim().slice(0, max);
  return {
    ...EMPTY_SHOP_LISTING,
    category: defaultShopCategory(row.category.code),
    name: {
      ro: cut(row.nameRo, SHOP_LISTING_LIMITS.name),
      ru: cut(row.nameRu, SHOP_LISTING_LIMITS.name),
      en: cut(row.nameEn, SHOP_LISTING_LIMITS.name),
    },
    description: {
      ro: cut(d?.ro ?? "", SHOP_LISTING_LIMITS.description),
      ru: cut(d?.ru ?? "", SHOP_LISTING_LIMITS.description),
      en: cut(d?.en ?? "", SHOP_LISTING_LIMITS.description),
    },
    optionLabel: colorLabel(option(row, "color")),
    hex: defaultHex(row, shopListingFacts(row).attributes),
  };
}

/** Products an item may join, reserved slugs and the colours already joined to it. */
function contextFor(
  row: ShopListingRow,
  rows: readonly ShopListingRow[],
  dtfFormats: ShopListingContext["dtfFormats"],
): Required<ShopListingContext> {
  const others = rows.filter((r) => r.id !== row.id);
  const merged = mergeShopProducts(others, { dtfFormats });
  const taken = reservedShopSlugs();
  // Hidden items keep their address: it comes back with them.
  for (const r of others) {
    const slug: string | undefined = parseShopListing(r.shopListing)?.slug;
    if (slug) taken.add(slug);
  }
  const own: string = parseShopListing(row.shopListing)?.slug ?? "";
  const joinedCount: number = own
    ? others.filter((r) => {
        const l = parseShopListing(r.shopListing);
        return l?.visible === true && l.joinSlug === own;
      }).length
    : 0;
  return { targets: shopJoinTargets(merged.products), takenSlugs: taken, dtfFormats: dtfFormats ?? [], joinedCount };
}

/** Public address of an item's product page. */
function productUrl(slug: string): string {
  return `${shopOrigin()}/p/${slug}`;
}

/** Everything the «На сайте» section shows. */
export async function loadShopListingEditor(itemId: string): Promise<ShopListingEditorJson> {
  const [row, rows, dtfFormats, extra] = await Promise.all([
    itemRow(prisma, itemId),
    listingRows(prisma),
    loadDtfFormats(),
    prisma.stockItem.findUnique({ where: { id: itemId }, select: { description: true } }),
  ]);
  const saved: ShopListing | null = parseShopListing(row.shopListing);
  const codeProduct = shopOptionOwner(row.sku);
  const ctx = contextFor(row, rows, dtfFormats);
  const state = (await shopListingStates([row]))[0]!;
  const active = row.variants.filter((v) => v.isActive);
  const prices: number[] = active.map(firstTierPrice).filter((p): p is number => p != null);
  const photo: string | null = [row.imageUrl, ...row.galleryImages].find((k) => Boolean(k?.trim())) ?? null;
  return {
    itemId: row.id,
    state: state.state,
    issues: state.issues,
    slug: state.slug,
    url: state.slug ? productUrl(state.slug) : null,
    origin: shopOrigin(),
    codeProduct: codeProduct
      ? {
          slug: codeProduct.slug,
          name: codeProduct.name,
          category: codeProduct.category,
          options: codeProduct.options.length,
          own: codeProduct.options.filter((o) => o.sku === row.sku).map((o) => o.label),
        }
      : null,
    listing: saved,
    draft: saved && !codeProduct ? saved : { ...defaultListing(row, extra?.description), visible: saved?.visible ?? (codeProduct != null && !codeProduct.needsSwitch) },
    facts: shopListingFacts(row),
    targets: [...ctx.targets],
    takenSlugs: [...ctx.takenSlugs],
    dtfFormats: [...ctx.dtfFormats],
    joinedCount: ctx.joinedCount,
    photoUrl: publicAssetUrlFromStorageKey(photo),
    fromPrice: prices.length ? Math.min(...prices) : null,
    tiers: active[0] ? priceTierTable(active[0].priceTiers) : [],
  };
}

/** Serialises the writers: two items cannot take one address at the same moment. */
const LISTING_LOCK = 73_152_026;

/**
 * Save what the section sends. Code items store only «hidden» (shown = no
 * value, exactly the code catalog); one that waits for its switch
 * (`needsSwitch`) stores «shown» too. A visible item must pass the whole
 * checklist (422 `shop_listing_incomplete` with what is missing); a hidden
 * one is kept as a draft.
 */
export async function saveShopListing(itemId: string, input: ShopListing): Promise<void> {
  const dtfFormats = await loadDtfFormats();
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LISTING_LOCK})`;
    const row = await itemRow(tx, itemId);
    const owner = shopOptionOwner(row.sku);
    if (owner) {
      await tx.stockItem.update({
        where: { id: itemId },
        data: { shopListing: input.visible && !owner.needsSwitch ? Prisma.DbNull : { ...EMPTY_SHOP_LISTING, visible: input.visible } },
      });
      return;
    }
    const prev: ShopListing | null = parseShopListing(row.shopListing);
    const ctx = contextFor(row, await listingRows(tx), dtfFormats);
    const next: ShopListing = {
      ...input,
      // The address is fixed by the first publication: links and search engines keep it.
      slug: prev?.publishedAt && prev.slug ? prev.slug : input.slug,
      publishedAt: prev?.publishedAt ?? null,
    };
    if (next.visible) {
      if (!next.slug && !next.joinSlug) next.slug = freeShopSlug(shopSlugFromName(next.name.ro), ctx.takenSlugs);
      const { issues } = evaluateShopListing(shopListingFacts(row), next, ctx);
      if (issues.length > 0) throw new StockApiError(422, "shop_listing_incomplete", { issues });
      next.publishedAt ??= new Date().toISOString();
    } else if (next.slug && ctx.takenSlugs.has(next.slug)) {
      next.slug = "";
    }
    await tx.stockItem.update({ where: { id: itemId }, data: { shopListing: next } });
  });
}

/** What the shop does with each item, read from the live catalog itself. */
async function shopListingStates(rows: readonly ShopListingRow[]): Promise<ShopListingStateJson[]> {
  const all = await listingRows(prisma);
  const merged = mergeShopProducts(all, { dtfFormats: all.length ? await loadDtfFormats() : [] });
  const catalog = await loadShopCatalog("ru");
  const onSlugs = new Set(catalog.products.map((p) => p.slug));
  const onGarments = new Set(catalog.products.flatMap((p) => p.dtf?.colors.map((c) => c.key) ?? []));
  const onVariants = new Set(catalog.products.flatMap((p) => p.variants.map((v) => v.id)));
  const variantIds = new Map<string, string[]>();
  const ids: string[] = rows.map((r) => r.id);
  for (const v of await prisma.stockVariant.findMany({ where: { itemId: { in: ids } }, select: { id: true, itemId: true } })) {
    variantIds.set(v.itemId, [...(variantIds.get(v.itemId) ?? []), v.id]);
  }
  return rows.map((r) => {
    const owner = shopOptionOwner(r.sku, merged.products);
    const on: boolean =
      owner != null &&
      onSlugs.has(owner.slug) &&
      (onGarments.has(r.sku) || (variantIds.get(r.id) ?? []).some((id) => onVariants.has(id)));
    const listing = parseShopListing(r.shopListing);
    const inCode: boolean = shopOptionOwner(r.sku) != null;
    const state: ShopListingState = on ? "on" : listing?.visible ? "problem" : listing ? "hidden" : "off";
    return {
      itemId: r.id,
      state,
      inCode,
      slug: on ? owner!.slug : null,
      issues: state === "problem" ? (merged.problems.get(r.sku) ?? []) : [],
    };
  });
}

/** Badges of one stock category. */
export async function loadCategoryShopStates(categoryCode: string): Promise<ShopListingStateJson[]> {
  const rows = await prisma.stockItem.findMany({
    where: { category: { code: categoryCode, kind: "product" } },
    select: SHOP_LISTING_ROW_SELECT,
  });
  return rows.length ? shopListingStates(rows.map(toShopListingRow)) : [];
}
