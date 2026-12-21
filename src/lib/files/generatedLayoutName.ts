import type { Prisma } from "@prisma/client";
import { dtfGarmentName } from "@/lib/dtf/dtfGarmentTitle";
import { parseDtfLineData } from "@/lib/dtf/parseDtfLineData";
import { isGiftSetSku } from "@/lib/giftSet/giftSet";
import { mugProductDisplayNameFromSnapshot } from "@/lib/mug/mugProductLabels";
import { parseMugProductSnapshot } from "@/lib/mug/mugProductSnapshot";
import { notebookProductDisplayNameFromSnapshot } from "@/lib/notebook/notebookProductLabels";
import { parseNotebookProductSnapshot } from "@/lib/notebook/notebookProductSnapshot";
import { penProductDisplayNameFromSnapshot } from "@/lib/pen/penProductLabels";
import { parsePenProductSnapshot } from "@/lib/pen/penProductSnapshot";
import { shopSlugFromName } from "@/lib/storefront/shopListing";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import { sublimationItemDisplayName } from "@/lib/sublimation/stockItems";
import { printSideFromPaperType } from "@/lib/printSides";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { uvItemDisplayName } from "@/lib/uv/stockItems";

/**
 * Print layouts made by our own editors are named in the browser, before the
 * order exists («notebook-layout-1796997067130.png»). Once the order and its
 * lines are stored, `File.fileName` becomes
 * `<order>-<line>_<item>_<SKU>[_<side>][_<n>].png`:
 * «11437-1_blocnotes-fruti-oliv_NB1604S1903.png». ASCII, no spaces.
 *
 * A generated layout is recognised by its storage key, which keeps the browser
 * name for good; the display name is never looked at, so a file people
 * uploaded under their own name is left alone even when it looks like ours.
 */

export type GeneratedLayoutKind = "mug" | "notebook" | "pen" | "thermos" | "card" | "flyer" | "apparel" | "pillow" | "puzzle" | "mousepad";

export interface GeneratedLayout {
  kind: GeneratedLayoutKind;
  side: "front" | "back" | null;
  /** The browser-made name («card-front-1796997067130.png»). */
  originalName: string;
}

/**
 * `uploads/<ms>-<nanoid(8)>-<name>` (`buildUploadKey`), its `shop-orders/` copy
 * and `library/<folder>/<nanoid(10)>-<name>` (`buildLibraryKey`). The id length
 * is exact: «my-mug-layout-….png» of a customer must not pass as id + name.
 * Customer photos (`*-photo-<ms>`) do not match.
 */
const GENERATED_KEY =
  /^(?:(?:uploads|shop-orders)\/\d{13}-[\w-]{8}|library\/[^/]+\/[\w-]{10})-((?:(mug|notebook|pen|thermos|pillow|puzzle|mousepad)-layout|(card|flyer|pillow)-(front|back)|(apparel)-[a-z0-9-]+-(front|back))-\d{13}\.png)$/;

export function generatedLayoutOfKey(fileUrl: string): GeneratedLayout | null {
  const m = GENERATED_KEY.exec(fileUrl.replace(/^\/+/, ""));
  if (!m) return null;
  return {
    kind: (m[2] ?? m[3] ?? m[5]) as GeneratedLayoutKind,
    side: (m[4] ?? m[6] ?? null) as GeneratedLayout["side"],
    originalName: m[1]!,
  };
}

const ITEM_MAX = 40;
const SKU_MAX = 60;

/** Variant colours are stored in Russian only: [Russian, Romanian masculine, feminine]. */
const COLOURS: readonly (readonly [string, string, string])[] = [
  ["тёмно-синий", "bleumarin", "bleumarin"],
  ["светло-розовый", "roz-deschis", "roz-deschis"],
  ["белый", "alb", "alba"],
  ["чёрный", "negru", "neagra"],
  ["красный", "rosu", "rosie"],
  ["синий", "albastru", "albastra"],
  ["голубой", "albastru-deschis", "albastra-deschis"],
  ["зелёный", "verde", "verde"],
  ["жёлтый", "galben", "galbena"],
  ["оранжевый", "portocaliu", "portocalie"],
  ["розовый", "roz", "roz"],
  ["серый", "gri", "gri"],
  ["бежевый", "bej", "bej"],
  ["коричневый", "maro", "maro"],
  ["фиолетовый", "mov", "mov"],
  ["золотой", "auriu", "aurie"],
  ["серебристый", "argintiu", "argintie"],
];

/** Item name with the variant colours it does not name yet, in Romanian («Tricou polo AUSTRAL» + «белый» → «… alb»). */
function withColour(name: string, colour: string | null | undefined): string {
  const words = `-${shopSlugFromName(name)}-`;
  const missing = (colour ?? "").split("/").flatMap((part) => {
    const key = part.trim().toLowerCase().replace(/ё/g, "е");
    if (!key) return [];
    const known = COLOURS.find(([ru]) => ru.replace(/ё/g, "е") === key);
    const forms = known ? [known[1], known[2]] : [shopSlugFromName(part)];
    return forms.some((f) => words.includes(`-${f}-`)) ? [] : [forms[0]!];
  });
  return [name, ...missing].join(" ");
}

/** ASCII lower-case words of the item name without its SKU, cut on a word boundary. */
function itemPart(name: string, sku: string): string {
  let slug = shopSlugFromName(name);
  const skuSlug = shopSlugFromName(sku);
  if (skuSlug) slug = `-${slug}-`.replace(`-${skuSlug}-`, "-").replace(/^-|-$/g, "");
  if (slug.length <= ITEM_MAX) return slug;
  const cut = slug.slice(0, ITEM_MAX + 1);
  const end = cut.lastIndexOf("-");
  return end > 0 ? cut.slice(0, end) : slug.slice(0, ITEM_MAX);
}

function skuPart(sku: string | null | undefined): string {
  return (sku ?? "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .slice(0, SKU_MAX)
    .replace(/^-|-$/g, "");
}

export interface LayoutItem {
  name: string;
  sku: string | null;
}

/** Name without the extension and the `_2`, `_3` of same-named files. */
export function orderLayoutBaseName(
  layout: Pick<GeneratedLayout, "kind" | "side">,
  orderNumber: number,
  /** 1-based position, as in the line code «#11437.1/3». */
  lineNumber: number,
  item: LayoutItem | null,
): string {
  const sku = skuPart(item?.sku);
  const name = item ? itemPart(item.name, sku) : "";
  return [`${orderNumber}-${lineNumber}`, name || layout.kind, sku, layout.side].filter(Boolean).join("_");
}

const LINE_ITEM_SELECT = {
  id: true,
  productType: true,
  mugProductSnapshot: true,
  notebookProductSnapshot: true,
  penProductSnapshot: true,
  dtfLineData: true,
  uvLineData: true,
  sublimationLineData: true,
} satisfies Prisma.OrderLineSelect;

type LineItemFields = Omit<Prisma.OrderLineGetPayload<{ select: typeof LINE_ITEM_SELECT }>, "id">;

function snapshotItem(name: string, sku: string | null | undefined): LayoutItem | null {
  if (sku === "OTHER") return null;
  return { name, sku: sku && !isGiftSetSku(sku) ? sku : null };
}

/** Stock item of a line (Romanian name + SKU); null without one («Другой блокнот», client's item, paper). */
export function orderLineLayoutItem(line: LineItemFields): LayoutItem | null {
  switch (line.productType) {
    case "mug": {
      const snap = parseMugProductSnapshot(line.mugProductSnapshot);
      return snap && snapshotItem(mugProductDisplayNameFromSnapshot(snap, "ro"), snap.sku);
    }
    case "notebook": {
      const snap = parseNotebookProductSnapshot(line.notebookProductSnapshot);
      return snap && snapshotItem(notebookProductDisplayNameFromSnapshot(snap, "ro"), snap.sku);
    }
    case "pen": {
      const snap = parsePenProductSnapshot(line.penProductSnapshot);
      return snap && snapshotItem(penProductDisplayNameFromSnapshot(snap, "ro"), snap.sku);
    }
    case "dtf_apparel": {
      // The snapshot has no SKU: see `garmentSkus`.
      const garment = parseDtfLineData(line.dtfLineData)?.garment;
      return garment ? { name: withColour(dtfGarmentName(garment, "ro"), garment.colorName), sku: null } : null;
    }
    case "uv_print": {
      const item = parseUvLineData(line.uvLineData)?.item;
      return item ? { name: withColour(uvItemDisplayName({ ...item, variantLabel: null }, "ro"), item.variantLabel), sku: item.sku } : null;
    }
    case "sublimation_print": {
      const item = parseSublimationLineData(line.sublimationLineData)?.item;
      return item ? { name: withColour(sublimationItemDisplayName({ ...item, variantLabel: null }, "ro"), item.variantLabel), sku: item.sku } : null;
    }
    default:
      return null;
  }
}

/** SKU of each DTF line's garment: the variant (it names the size) on a one-size line, else the item. */
async function garmentSkus(
  tx: Prisma.TransactionClient,
  lines: readonly { id: string; productType: string; dtfLineData: unknown }[],
): Promise<Map<string, string>> {
  const variantOf = new Map<string, string>();
  const itemOf = new Map<string, string>();
  for (const l of lines) {
    const data = l.productType === "dtf_apparel" ? parseDtfLineData(l.dtfLineData) : null;
    if (!data?.garment) continue;
    const variantId = data.sizes.length === 1 ? data.sizes[0]!.garmentVariantId : null;
    if (variantId) variantOf.set(l.id, variantId);
    else if (data.garment.stockItemId) itemOf.set(l.id, data.garment.stockItemId);
  }
  const select = { id: true, sku: true };
  const rows = [
    ...(variantOf.size ? await tx.stockVariant.findMany({ where: { id: { in: [...variantOf.values()] } }, select }) : []),
    ...(itemOf.size ? await tx.stockItem.findMany({ where: { id: { in: [...itemOf.values()] } }, select }) : []),
  ];
  const skuById = new Map(rows.map((r) => [r.id, r.sku]));
  return new Map(
    [...variantOf, ...itemOf].flatMap(([lineId, id]): [string, string][] => {
      const sku = skuById.get(id);
      return sku ? [[lineId, sku]] : [];
    }),
  );
}

/**
 * Name the generated layouts of an order. Call in the order transaction after
 * its lines and files are written (and before they are read for the response
 * or the history): the names follow the line's position and item. Safe to
 * repeat; one small read when the order has no generated layout. Returns the
 * changed names by file id.
 */
export async function renameGeneratedLayoutsInTx(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<Map<string, string>> {
  const renamed = new Map<string, string>();
  const all = await tx.file.findMany({
    where: { orderId },
    select: { id: true, fileName: true, fileUrl: true, orderLineId: true, paperType: true },
  });
  const layouts = all.flatMap((f) => {
    const layout = generatedLayoutOfKey(f.fileUrl);
    if (!layout) return [];
    // A one-sided pillow design that got a back later (or a two-sided notebook): the file's tag names its side.
    return [{ ...f, layout: { ...layout, side: layout.side ?? printSideFromPaperType(f.paperType) } }];
  });
  if (layouts.length === 0) return renamed;

  const { orderNumber } = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { orderNumber: true } });
  // The same order and numbering as the line code on the board (`formatOrderLineItemRef`).
  const lines = await tx.orderLine.findMany({
    where: { orderId },
    orderBy: { sortOrder: "asc" },
    select: LINE_ITEM_SELECT,
  });
  const skus = await garmentSkus(tx, lines);
  const lineById = new Map(
    lines.map((l, i) => {
      const item = orderLineLayoutItem(l);
      return [l.id, { number: i + 1, item: item && { ...item, sku: item.sku ?? skus.get(l.id) ?? null } }];
    }),
  );

  // `_2`, `_3` by the time the layout was made, so a rerun numbers them the same.
  const madeAt = (f: (typeof layouts)[number]) => f.layout.originalName.slice(-17);
  layouts.sort((a, b) => madeAt(a).localeCompare(madeAt(b)) || (a.id < b.id ? -1 : 1));
  const ids = new Set(layouts.map((f) => f.id));
  const taken = new Set(all.filter((f) => !ids.has(f.id)).map((f) => f.fileName));
  for (const f of layouts) {
    const line = lineById.get(f.orderLineId);
    if (!line) continue;
    const base = orderLayoutBaseName(f.layout, orderNumber, line.number, line.item);
    let fileName = `${base}.png`;
    for (let n = 2; taken.has(fileName); n++) fileName = `${base}_${n}.png`;
    taken.add(fileName);
    if (fileName === f.fileName) continue;
    await tx.file.update({ where: { id: f.id }, data: { fileName } });
    renamed.set(f.id, fileName);
  }
  return renamed;
}
