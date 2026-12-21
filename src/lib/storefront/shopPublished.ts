import { SHOP_PRODUCTS, firstTierPrice, type ShopProductConfig } from "./catalogConfig";
import {
  evaluateShopListing,
  listingOption,
  listingProductConfig,
  parseShopListing,
  shopJoinTargets,
  type AreaCm,
  type ShopListing,
  type ShopListingFacts,
  type ShopListingIssue,
} from "./shopListing";

/**
 * The shop's products = the code catalog + the stock items published from
 * their card («Показывать на сайте», `shopListing.ts`) − the ones hidden
 * there. Pure; the database side is `shopConfigServer.ts`.
 */

/** A stock item with a listing, as the loader reads it. */
export interface ShopListingRow {
  id: string;
  sku: string;
  nameRo: string;
  nameRu: string;
  nameEn: string;
  isActive: boolean;
  imageUrl: string | null;
  galleryImages: string[];
  attributes: unknown;
  printMethods: string[];
  shopListing: unknown;
  category: ShopListingFacts["category"];
  variants: {
    isActive: boolean;
    options: unknown;
    sellPrice: number | null;
    priceTiers: unknown;
  }[];
}

function optionString(options: unknown, key: string): string {
  if (options == null || typeof options !== "object" || Array.isArray(options)) return "";
  const v: unknown = (options as Record<string, unknown>)[key];
  return typeof v === "string" ? v.trim() : "";
}

export function shopListingFacts(row: Omit<ShopListingRow, "shopListing" | "id" | "sku">): ShopListingFacts {
  const a: unknown = row.attributes;
  return {
    nameRo: row.nameRo,
    nameRu: row.nameRu,
    nameEn: row.nameEn,
    isActive: row.isActive,
    hasPhoto: [row.imageUrl, ...row.galleryImages].some((k) => Boolean(k?.trim())),
    attributes: a != null && typeof a === "object" && !Array.isArray(a) ? (a as Record<string, unknown>) : {},
    printMethods: [...row.printMethods],
    category: {
      code: row.category.code,
      kind: row.category.kind,
      isActive: row.category.isActive,
      nameRo: row.category.nameRo,
      nameRu: row.category.nameRu,
      nameEn: row.category.nameEn,
      printMethods: [...row.category.printMethods],
    },
    variants: row.variants.map((v) => ({
      isActive: v.isActive,
      hasPrice: firstTierPrice(v) != null,
      color: optionString(v.options, "color"),
      size: optionString(v.options, "size"),
    })),
  };
}

export interface MergedShopProducts {
  products: ShopProductConfig[];
  /** SKU → why an item switched on is not on the shop. */
  problems: Map<string, ShopListingIssue[]>;
  /** Product slug → SKUs published as its colours. */
  joined: Map<string, string[]>;
}

export interface MergeShopOptions {
  /** The code catalog (tests pass a short one). */
  code?: readonly ShopProductConfig[];
  dtfFormats?: readonly AreaCm[];
  /** Hidden items count as shown: names and categories of past orders in the reports. */
  includeHidden?: boolean;
}

/**
 * Code products without their hidden options (none left → the product goes),
 * then the published items, oldest first, then the colours joined to either.
 * Without listings the result is the code catalog itself, product by product,
 * less the products that wait for their card's switch (`needsSwitch`).
 */
export function mergeShopProducts(rows: readonly ShopListingRow[], opts: MergeShopOptions = {}): MergedShopProducts {
  const code: readonly ShopProductConfig[] = opts.code ?? SHOP_PRODUCTS;
  const codeSkus = new Set(code.flatMap((p) => p.options.map((o) => o.sku)));
  const problems = new Map<string, ShopListingIssue[]>();
  const joined = new Map<string, string[]>();

  const hidden = new Set<string>();
  // Products waiting for the card's switch (`needsSwitch`): hidden until a card says «visible».
  const waiting = new Set(opts.includeHidden === true ? [] : code.flatMap((p) => (p.needsSwitch ? p.options.map((o) => o.sku) : [])));
  const published: { row: ShopListingRow; listing: ShopListing; facts: ShopListingFacts }[] = [];
  for (const row of rows) {
    const listing = parseShopListing(row.shopListing);
    if (!listing) continue;
    const visible: boolean = listing.visible || opts.includeHidden === true;
    if (codeSkus.has(row.sku)) {
      if (visible) waiting.delete(row.sku);
      else hidden.add(row.sku);
    } else if (visible) {
      published.push({ row, listing, facts: shopListingFacts(row) });
    }
  }
  for (const sku of waiting) hidden.add(sku);
  published.sort(
    (a, b) =>
      (a.listing.publishedAt ?? "").localeCompare(b.listing.publishedAt ?? "") || a.row.sku.localeCompare(b.row.sku),
  );

  const products: ShopProductConfig[] = code.map((p) =>
    p.options.some((o) => hidden.has(o.sku)) ? { ...p, options: p.options.filter((o) => !hidden.has(o.sku)) } : p,
  );
  // A slug the code catalog uses later wins over the stock card's.
  const slugs = new Set(code.map((p) => p.slug));
  for (const { row, listing, facts } of published) {
    if (listing.joinSlug) continue;
    const e = evaluateShopListing(facts, listing, { targets: [], takenSlugs: slugs, dtfFormats: opts.dtfFormats });
    const config = listingProductConfig(row.sku, facts, listing, e);
    if (!config) {
      problems.set(row.sku, e.issues);
      continue;
    }
    slugs.add(config.slug);
    products.push(config);
  }
  // Colours may join any product, also one whose own colours are all hidden.
  const targets = shopJoinTargets(products);
  const at = new Map(products.map((p, i) => [p.slug, i]));
  for (const { row, listing, facts } of published) {
    if (!listing.joinSlug) continue;
    const e = evaluateShopListing(facts, listing, { targets, dtfFormats: opts.dtfFormats });
    const i: number | undefined = at.get(listing.joinSlug);
    if (e.issues.length > 0 || i == null) {
      problems.set(row.sku, e.issues);
      continue;
    }
    const p = products[i]!;
    products[i] = { ...p, options: [...p.options, listingOption(row.sku, listing)] };
    joined.set(p.slug, [...(joined.get(p.slug) ?? []), row.sku]);
  }
  return { products: products.filter((p) => p.options.length > 0), problems, joined };
}
