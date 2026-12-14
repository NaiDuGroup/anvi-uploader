import { shopSimpleOptionForSku, type ShopProductConfig, type SimpleProductConfig } from "@/lib/storefront/catalogConfig";
import type { ShopCategorySlug, ShopPriceTier, ShopProduct, ShopVariant } from "@/lib/storefront/types";
import type { ShopLang } from "@/lib/storefront/i18n";
import { isMagicMugText } from "@/lib/studio/magicMug";
import { OTHER_MODEL } from "./walkInKinds";

/**
 * The models of `/mug`, `/notebook` and `/pen`: every stock variant that can
 * be ordered there (the stock cards decide, as before, not «Показывать на
 * сайте»), gathered into models the way anvi.md names them. A card the site
 * has no product for is a model of its own; the last one is «Другое». Pure.
 */

/** One orderable stock variant, with this visitor's prices. */
export interface WalkInModelRow {
  id: string;
  /** SKU of its stock item. */
  sku: string;
  name: Record<ShopLang, string>;
  /** Body / cover colour from the card. */
  hex: string;
  images: string[];
  price: number | null;
  tiers: ShopPriceTier[];
  /** Notebook / pen with run-size prices, for a dealer: the price that wins when it is lower. */
  dealerPrice?: number;
}

export type WalkInModelKind = "mug" | "notebook" | "pen";
const CATEGORY: Record<WalkInModelKind, ShopCategorySlug> = { mug: "cani", notebook: "caiete", pen: "pixuri" };
const OTHER_NAME: Record<WalkInModelKind, Record<ShopLang, string>> = {
  mug: { ro: "Altă cană", ru: "Другая кружка", en: "Another mug" },
  notebook: { ro: "Alt carnet", ru: "Другой блокнот", en: "Another notebook" },
  pen: { ro: "Alt pix", ru: "Другая ручка", en: "Another pen" },
};

const PLAIN_MUG = "cana-alba";

function product(kind: WalkInModelKind, slug: string, name: string, variants: ShopVariant[], config: SimpleProductConfig | null): ShopProduct {
  return {
    slug,
    category: CATEGORY[kind],
    name,
    subtitle: "",
    description: "",
    badge: null,
    fromPrice: variants[0]?.price ?? null,
    unitFrom: null,
    image: variants.find((v) => v.images.length > 0)?.images[0] ?? null,
    available: true,
    mode: "simple",
    // The print size comes from the stock card (`/api/<kind>-products`), as in the old editors.
    simpleKind: kind,
    variants,
    dtf: null,
    editorHref: null,
    ...(config?.studioPenShape ? { studioPenShape: config.studioPenShape } : {}),
    printAreaCm: null,
  };
}

export function buildWalkInModels(kind: WalkInModelKind, rows: readonly WalkInModelRow[], configs: readonly ShopProductConfig[], lang: ShopLang): ShopProduct[] {
  const groups = new Map<string, { config: SimpleProductConfig | null; name: string; items: { row: WalkInModelRow; label: string; hex: string; order: number }[] }>();
  for (const row of rows) {
    const hit = shopSimpleOptionForSku(row.sku, configs);
    // A card of the shop's catalogue: its model and the option's colour name; else the card itself.
    const key: string = hit ? hit.product.slug : `sku-${row.sku.toLowerCase()}`;
    const g = groups.get(key) ?? { config: hit?.product ?? null, name: hit ? hit.product.name[lang] : row.name[lang], items: [] };
    g.items.push({ row, label: hit ? hit.option.label[lang] : row.name[lang], hex: hit ? hit.option.hex : row.hex, order: hit ? hit.product.options.indexOf(hit.option) : 0 });
    groups.set(key, g);
  }
  // In the order of the shop's catalogue, the cards it does not know after it.
  // The plain white mug, bought most, is the first and so the one marked.
  const rank = (c: SimpleProductConfig | null): number => (c ? (c.slug === PLAIN_MUG ? -1 : configs.indexOf(c)) : configs.length);
  const models: ShopProduct[] = [...groups].sort((a, b) => rank(a[1].config) - rank(b[1].config)).map(([slug, g]) =>
    product(
      kind,
      slug,
      g.name,
      g.items
        .sort((a, b) => a.order - b.order)
        // Short stock does not hide a colour: the order waits for procurement.
        .map(({ row, label, hex }) => ({ id: row.id, label, hex, images: row.images, price: row.price, ...(row.tiers.length > 0 ? { tiers: row.tiers } : {}), ...(row.dealerPrice != null ? { dealerPrice: row.dealerPrice } : {}), ...(kind === "mug" && isMagicMugText(row.sku, ...Object.values(row.name)) ? { heat: true } : {}), stock: null })),
      g.config,
    ),
  );
  const name: string = OTHER_NAME[kind][lang];
  return [...models, product(kind, OTHER_MODEL, name, [{ id: OTHER_MODEL, label: name, hex: "#ffffff", images: [], price: null, stock: null }], null)];
}
