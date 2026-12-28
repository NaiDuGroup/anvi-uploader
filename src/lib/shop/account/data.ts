import "server-only";
import { shopLfImageBySlug } from "@/lib/storefront/largeFormat";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { ShopLang } from "@/lib/storefront/i18n";
import { tryLoadShopCatalog } from "@/lib/storefront/catalog";
import { buildLineLabels, describeQuoteLine } from "@/lib/storefront/lineLabels";
import { shopT } from "@/lib/storefront/i18n";
import { SHOP_PHOTO_PRINT_IMAGE } from "@/lib/storefront/links";
import { SHOP_PRINT_SLUG } from "@/lib/storefront/printPrices";
import { quoteVariantId } from "@/lib/storefront/stock";
import type { ShopCatalog, ShopQuoteLine } from "@/lib/storefront/types";
import { SHOP_ORDER_FILE_PREFIX } from "../constants";
import { printShopListing } from "@/lib/storefront/printShop/listing";
import { orderReadyForPickup, shopCustomerStatus, type ShopCustomerStatus } from "../customerStatus";
import { shopLineDescriber } from "../orders";
import { buildShopOrderView, type ShopLineDescriber, type ShopOrderView } from "../orderView";
import { isShopPayOnDelivery } from "../payOnDelivery";
import { deleteShopOrderFiles } from "../shopFiles";
import { studioFileOfOrderLine, type ShopStudioFile } from "@/lib/storefront/design";
import { buildRepeatLines, groupCustomerFiles, orderNeedsFiles, type CustomerFile, type RepeatLine, type RepeatLookup } from "./accountRules";
import { accountFileHasThumb, accountOrderTitle, splitHomeOrders, withoutRepeatedPrints, type AccountLineText, type AccountOrderState } from "./homeRules";

/**
 * Data of the storefront account pages. Every query is scoped by the
 * signed-in `customerId`: a customer only ever reads or changes their own
 * orders and files (an order of another account answers null / not_found).
 */

/** `metaStatus` is nullable: a plain `not: "missing"` would skip NULL rows. */
const NOT_PURGED = { OR: [{ metaStatus: null }, { metaStatus: { not: "missing" } }] };

const ownOrders = (customerId: string) => ({ shopCustomerId: customerId, source: "shop", deletedAt: null });

/**
 * Line → product page and photo from the live catalog («Repetă comanda», the
 * account's order cards). `ordered`: the photo of the ordered colour first.
 */
function linePictures(catalog: ShopCatalog, lang: ShopLang, opts: { ordered?: boolean } = {}): RepeatLookup {
  const labels = buildLineLabels(catalog.products);
  // Print-shop products and business cards are not catalog items: their listing images.
  const images = new Map([...printShopListing(lang, { withHidden: true }), ...catalog.products].map((p) => [p.slug, p.image]));
  const own = new Map<string, string | undefined>();
  if (opts.ordered) {
    for (const p of catalog.products) {
      for (const v of p.variants) own.set(v.id, v.images[0]);
      for (const c of p.dtf?.colors ?? []) own.set(c.garmentId, c.images[0]);
    }
  }
  const t = shopT(lang);
  return (quote) => {
    try {
      const slug: string | undefined = describeQuoteLine(quote, labels, t)?.slug;
      if (!slug) return null;
      const ordered: string | undefined = own.get((quote.kind === "dtf" ? quote.garmentId : quoteVariantId(quote)) ?? "");
      return { slug, image: ordered ?? images.get(slug) ?? shopLfImageBySlug(slug) };
    } catch {
      return null;
    }
  };
}

export interface AccountOrderRow extends AccountOrderState {
  orderNumber: number;
  total: number;
  trackingNumber: string | null;
  /** «Cană și încă 2 produse» in the visitor's language; "" when the lines cannot be read. */
  title: string;
  /** Product photo of each line, null = no photo. */
  photos: (string | null)[];
}

const ORDER_ROW_SELECT = {
  orderNumber: true,
  createdAt: true,
  status: true,
  paymentStatus: true,
  paymentProvider: true,
  isPaid: true,
  shippedAt: true,
  deliveryMethod: true,
  price: true,
  trackingNumber: true,
} satisfies Prisma.OrderSelect;

/** Title and photos are filled by `withLines`. `payOnDelivery`: the switch, as on the order page. */
function orderRow(o: Prisma.OrderGetPayload<{ select: typeof ORDER_ROW_SELECT }>, payOnDelivery: boolean): AccountOrderRow {
  const state = { ...o, payOnDelivery: payOnDelivery && o.paymentProvider !== "test" };
  return {
    orderNumber: o.orderNumber,
    createdAt: o.createdAt.toISOString(),
    status: shopCustomerStatus(state),
    ready: orderReadyForPickup(state),
    deliveryMethod: o.deliveryMethod,
    shippedAt: o.shippedAt?.toISOString() ?? null,
    total: o.price != null ? Number(o.price.toString()) : 0,
    trackingNumber: o.trackingNumber,
    title: "",
    photos: [],
  };
}

interface LineSummary {
  id: string;
  orderNumber: number;
  data: { title: unknown; quote: unknown; kind: unknown; quantity: unknown; editor: unknown };
}

/**
 * Lines of the customer's orders without the Studio previews: `shopLineData`
 * keeps a picture of the design inside, too heavy for a list of orders.
 */
async function lineSummaries(customerId: string, only: Prisma.Sql): Promise<LineSummary[]> {
  return prisma.$queryRaw<LineSummary[]>`
    SELECT l.id, o.order_number AS "orderNumber",
      jsonb_build_object('title', l.shop_line_data->'title', 'quote', l.shop_line_data->'quote', 'kind', l.shop_line_data->'kind',
        'quantity', l.shop_line_data->'quantity', 'editor', l.shop_line_data->'editor') AS data
    FROM order_lines l JOIN orders o ON o.id = l.order_id
    WHERE o.shop_customer_id = ${customerId} AND o.source = 'shop' AND ${only}
    ORDER BY o.order_number, l.sort_order`;
}

/** Line name in the visitor's language, else the text stored with the order. */
function lineText(d: LineSummary["data"], describe: ShopLineDescriber | null): AccountLineText | null {
  if (typeof d.title !== "string") return null;
  let live: string | undefined;
  try {
    live = describe?.(d.quote)?.title;
  } catch {
    live = undefined;
  }
  if (d.kind === "studio") live = describe?.studioTitle;
  return { title: live || d.title, quantity: typeof d.quantity === "number" ? d.quantity : 0, noQty: d.kind === "print" };
}

/** Names and photos for the rows: one query for all of them; without the catalog the stored names stay. */
async function withLines(customerId: string, rows: readonly AccountOrderRow[], lang: ShopLang): Promise<AccountOrderRow[]> {
  if (rows.length === 0) return [];
  const [lines, catalog] = await Promise.all([
    lineSummaries(customerId, Prisma.sql`o.deleted_at IS NULL AND o.order_number IN (${Prisma.join(rows.map((r) => r.orderNumber))})`),
    tryLoadShopCatalog(lang),
  ]);
  const describe = catalog ? shopLineDescriber(buildLineLabels(catalog.products), lang) : null;
  const lookup = catalog ? linePictures(catalog, lang, { ordered: true }) : null;
  const t = shopT(lang);
  const photo = (quote: unknown): string | null => {
    const p = lookup && quote != null && typeof quote === "object" ? lookup(quote as ShopQuoteLine) : null;
    return p?.image ?? (p?.slug === SHOP_PRINT_SLUG ? SHOP_PHOTO_PRINT_IMAGE : null);
  };
  return rows.map((r) => {
    const own = withoutRepeatedPrints(
      lines.filter((l) => l.orderNumber === r.orderNumber).map((l) => ({ text: lineText(l.data, describe), quote: l.data.quote })),
    );
    return {
      ...r,
      title: accountOrderTitle(own.map((l) => l.text).filter((l): l is AccountLineText => l != null), t),
      photos: own.map((l) => photo(l.quote)),
    };
  });
}

/** `/cont/comenzi`: the customer's newest `take` orders. */
export async function listAccountOrders(customerId: string, lang: ShopLang, take = 50): Promise<AccountOrderRow[]> {
  const [rows, payOnDelivery] = await Promise.all([
    prisma.order.findMany({ where: ownOrders(customerId), orderBy: { createdAt: "desc" }, take, select: ORDER_ROW_SELECT }),
    isShopPayOnDelivery(),
  ]);
  return withLines(customerId, rows.map((o) => orderRow(o, payOnDelivery)), lang);
}

/** A file on the account home: what it was made for, or its own name. */
export interface AccountHomeFile extends CustomerFile {
  caption: string;
}

export interface AccountHome {
  live: AccountOrderRow | null;
  others: AccountOrderRow[];
  repeat: AccountOrderRow[];
  /** Status of every active order (the line under the greeting). */
  activeStatuses: ShopCustomerStatus[];
  files: AccountHomeFile[];
}

/** File rows read for the «My designs» strip: enough for a few different ones (a repeated order has the same ones). */
const HOME_FILE_ROWS = 40;

/** `/cont`: the live order, the other active ones, past orders to repeat, the newest files. */
export async function loadAccountHome(customerId: string, lang: ShopLang): Promise<AccountHome> {
  const query = (status: Prisma.OrderWhereInput["status"], take: number) =>
    prisma.order.findMany({ where: { ...ownOrders(customerId), status }, orderBy: { createdAt: "desc" }, take, select: ORDER_ROW_SELECT });
  const [active, delivered, recentFiles, payOnDelivery] = await Promise.all([
    query({ not: "DELIVERED" }, 50),
    query("DELIVERED", 3),
    listAccountFiles(customerId, HOME_FILE_ROWS),
    isShopPayOnDelivery(),
  ]);
  const rows = [...active, ...delivered].map((o) => orderRow(o, payOnDelivery));
  const home = splitHomeOrders(rows);
  const [shown, files] = await Promise.all([
    withLines(customerId, [...(home.live ? [home.live] : []), ...home.others, ...home.repeat], lang),
    withCaptions(customerId, recentFiles.slice(0, 4), lang),
  ]);
  return {
    ...splitHomeOrders(shown),
    activeStatuses: rows.map((r) => r.status).filter((s) => s !== "delivered"),
    files,
  };
}

/** A Studio print file has a technical name: its product says more. */
async function withCaptions(customerId: string, files: readonly CustomerFile[], lang: ShopLang): Promise<AccountHomeFile[]> {
  if (files.length === 0) return [];
  const [lines, catalog] = await Promise.all([
    lineSummaries(customerId, Prisma.sql`l.id IN (${Prisma.join(files.map((f) => f.lineId))})`),
    tryLoadShopCatalog(lang),
  ]);
  const describe = catalog ? shopLineDescriber(buildLineLabels(catalog.products), lang) : null;
  const made = new Map(lines.filter((l) => typeof l.data.editor === "string").map((l) => [l.id, lineText(l.data, describe)?.title]));
  return files.map((f) => ({ ...f, caption: made.get(f.lineId) || f.name }));
}

export interface AccountOrderDetail {
  publicToken: string;
  view: ShopOrderView;
  files: { name: string; available: boolean }[];
}

/** One own order by its number (with line names in `lang`); null when not this customer's. */
export async function loadAccountOrder(customerId: string, orderNumber: number, lang: ShopLang): Promise<AccountOrderDetail | null> {
  if (!Number.isInteger(orderNumber) || orderNumber <= 0) return null;
  const o = await prisma.order.findFirst({
    where: { ...ownOrders(customerId), orderNumber },
    select: {
      publicToken: true,
      orderNumber: true,
      createdAt: true,
      status: true,
      paymentStatus: true,
      paymentProvider: true,
      isPaid: true,
      shippedAt: true,
      price: true,
      deliveryPriceMdl: true,
      promoDiscountMdl: true,
      promoCode: true,
      promoData: true,
      deliveryMethod: true,
      deliveryCity: true,
      deliveryAddress: true,
      deliveryNote: true,
      trackingNumber: true,
      customerName: true,
      clientName: true,
      orderLines: { orderBy: { sortOrder: "asc" }, select: { shopLineData: true, files: { select: { paperType: true } } } },
      files: { orderBy: { fileName: "asc" }, select: { fileName: true, fileUrl: true, metaStatus: true } },
    },
  });
  if (!o) return null;
  const catalog = await tryLoadShopCatalog(lang);
  const describe = catalog ? shopLineDescriber(buildLineLabels(catalog.products), lang) : undefined;
  return {
    publicToken: o.publicToken,
    view: buildShopOrderView(o, describe),
    files: o.files.map((f) => ({ name: f.fileName, available: f.metaStatus !== "missing" && f.fileUrl.startsWith(SHOP_ORDER_FILE_PREFIX) })),
  };
}

/** «Repetă comanda»: the order's lines as cart lines (same files), or null when not this customer's. */
export async function repeatAccountOrder(
  customerId: string,
  orderNumber: number,
  lang: ShopLang,
): Promise<{ lines: RepeatLine[]; skipped: number } | null> {
  if (!Number.isInteger(orderNumber) || orderNumber <= 0) return null;
  const o = await prisma.order.findFirst({
    where: { ...ownOrders(customerId), orderNumber },
    select: {
      orderLines: {
        orderBy: { sortOrder: "asc" },
        select: {
          shopLineData: true,
          files: { select: { fileUrl: true, fileName: true, paperType: true, sizeBytes: true, metaStatus: true } },
        },
      },
    },
  });
  if (!o) return null;
  const catalog = await tryLoadShopCatalog(lang);
  if (!catalog) return { lines: [], skipped: o.orderLines.length };
  // Repeats made before lines kept `studioFile`: the first order of the same file knows.
  const origins = await loadReusableShopFiles(customerId, o.orderLines.flatMap((l) => l.files.map((f) => f.fileUrl)));
  const source = o.orderLines.map((l) => ({ ...l, studioFile: l.files.map((f) => origins.get(f.fileUrl)?.[0]).find((x) => x != null) ?? null }));
  return buildRepeatLines(source, linePictures(catalog, lang));
}

/** «Fișierele mele»: stored files of the customer's orders, newest first (trashed orders included). */
export async function listAccountFiles(customerId: string, take = 1000): Promise<CustomerFile[]> {
  const rows = await prisma.file.findMany({
    where: {
      order: { shopCustomerId: customerId, source: "shop" },
      fileUrl: { startsWith: SHOP_ORDER_FILE_PREFIX },
      ...NOT_PURGED,
    },
    select: {
      id: true,
      orderLineId: true,
      fileUrl: true,
      fileName: true,
      sizeBytes: true,
      order: {
        select: { orderNumber: true, status: true, deletedAt: true, createdAt: true },
      },
    },
    orderBy: { order: { createdAt: "desc" } },
    take,
  });
  return groupCustomerFiles(rows.map((r) => ({ ...r, lineId: r.orderLineId, createdAt: r.order.createdAt })));
}

/**
 * Storage key of one of the customer's files, for its thumbnail; null for
 * anyone else's file, a deleted one, or a type that has no picture.
 */
export async function accountThumbKey(customerId: string, fileId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) return null;
  const f = await prisma.file.findFirst({
    where: { id: fileId, order: { shopCustomerId: customerId, source: "shop" }, fileUrl: { startsWith: SHOP_ORDER_FILE_PREFIX }, ...NOT_PURGED },
    select: { fileUrl: true, sizeBytes: true },
  });
  if (!f || !accountFileHasThumb({ key: f.fileUrl, sizeBytes: f.sizeBytes })) return null;
  // The same object in another account's order: refused, as for a repeat.
  return (await ownsReusableShopFile(customerId, f.fileUrl)) ? f.fileUrl : null;
}

/**
 * Delete one of the customer's stored files: the R2 object goes, every File
 * row of it is marked `metaStatus='missing'`. Refused while an order in work
 * still needs it.
 */
export async function deleteAccountFile(
  customerId: string,
  key: string,
): Promise<{ ok: true } | { ok: false; error: "not_found" | "in_use"; orders?: number[] }> {
  if (typeof key !== "string" || !key.startsWith(SHOP_ORDER_FILE_PREFIX) || key.length > 600) {
    return { ok: false, error: "not_found" };
  }
  const rows = await prisma.file.findMany({
    where: { fileUrl: key, ...NOT_PURGED },
    select: {
      id: true,
      order: { select: { shopCustomerId: true, orderNumber: true, status: true, deletedAt: true } },
    },
  });
  // Any row of another account (or none of this one): not this customer's file.
  if (rows.length === 0 || rows.some((r) => r.order.shopCustomerId !== customerId)) return { ok: false, error: "not_found" };
  const inUse = rows.filter((r) => orderNeedsFiles(r.order)).map((r) => r.order.orderNumber);
  if (inUse.length) return { ok: false, error: "in_use", orders: [...new Set(inUse)] };
  await deleteShopOrderFiles([key]);
  await prisma.file.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { metaStatus: "missing" } });
  return { ok: true };
}

/**
 * The stored `shop-orders/…` keys («Repetă comanda») this account may reuse:
 * its own only, and only while the object is still there. Each comes with what
 * its orders say the file was made for (`studioFile`): the Studio's print for
 * one colour / size, from the order itself, whatever the browser sends. Empty
 * for a customer's own file.
 */
export async function loadReusableShopFiles(
  customerId: string | null | undefined,
  keys: readonly string[],
): Promise<Map<string, ShopStudioFile[]>> {
  const out = new Map<string, ShopStudioFile[]>();
  const stored: string[] = [...new Set(keys)].filter((k) => k.startsWith(SHOP_ORDER_FILE_PREFIX));
  if (!customerId || stored.length === 0) return out;
  const rows = await prisma.file.findMany({
    where: { fileUrl: { in: stored } },
    select: {
      fileUrl: true,
      metaStatus: true,
      order: { select: { shopCustomerId: true } },
      orderLine: { select: { shopLineData: true } },
    },
  });
  for (const key of stored) {
    const own = rows.filter((r) => r.fileUrl === key);
    if (own.length === 0 || own.some((r) => r.order.shopCustomerId !== customerId)) continue;
    if (own.every((r) => r.metaStatus === "missing")) continue;
    out.set(key, own.flatMap((r) => studioFileOfOrderLine(r.orderLine.shopLineData) ?? []));
  }
  return out;
}

export async function ownsReusableShopFile(customerId: string | null | undefined, key: string): Promise<boolean> {
  return (await loadReusableShopFiles(customerId, [key])).has(key);
}
