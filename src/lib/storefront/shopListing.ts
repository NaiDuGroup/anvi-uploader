import { z } from "zod";
import { dtfPrintFitsItem } from "@/lib/dtf/dtfLineCalc";
import { dtfIncludedPrintFor, garmentKindForStockItem } from "@/lib/dtf/stockGarments";
import { effectivePrintMethods, PrintMethod } from "@/lib/stock/unified/printMethods";
import { PEN_BARREL_MAX_HEIGHT_CM } from "@/lib/studio/penZone";
import { stockItemPrintArea } from "@/lib/uv/stockItems";
import { MOUSE_PADS_CATEGORY_CODE, PUZZLES_CATEGORY_CODE } from "@/lib/sublimation/sublimationConstants";
import type { DtfItemZoneConfig, ShopOptionConfig, ShopProductConfig } from "./catalogConfig";
import type { Localized } from "./i18n";
import type { ShopCategorySlug } from "./types";

/**
 * «Показывать на сайте» on the stock item card (`StockItem.shopListing`): the
 * owner publishes / hides an item on anvi.md without a developer.
 *
 * - null: as the code catalog says (`SHOP_PRODUCTS`): listed there → shown,
 *   except a product that waits for this switch (`needsSwitch`, the mouse pad).
 * - an item of the code catalog: only `visible` counts (false hides it); its
 *   texts stay in the code.
 * - any other item with `visible: true`: a product of its own, or — with
 *   `joinSlug` — another colour of an existing product.
 *
 * How it is sold (mug with the editor, UV item, DTF item…) is derived from
 * the stock category and the print methods (`deriveShopListingKind`), never
 * chosen by hand; what cannot be derived safely is refused with a reason.
 * Pure and client-safe: the card shows the same checklist the server enforces,
 * and the catalog runs the same check on every load, so an item that stops
 * being sellable (price removed, switched off) leaves the shop.
 */

// ─── Stored value ───────────────────────────────────────────────────────────

export const SHOP_LISTING_VERSION = 1;

export const SHOP_LISTING_CATEGORIES = [
  "cani",
  "caiete",
  "tricouri",
  "pixuri",
  "genti",
  "jucarii",
  "sticle",
  "termosuri",
  "jocuri",
  "craciun",
  "cadouri",
] as const satisfies readonly ShopCategorySlug[];

export const SHOP_LISTING_LIMITS = { name: 90, subtitle: 120, description: 2000, optionLabel: 40, slug: 60 } as const;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
/** Control characters except the line break (kept in descriptions, a space elsewhere). */
const CONTROL_RE = /(?!\n)[\p{Cc}\p{Zl}\p{Zp}]/gu;

function cleanText(raw: string, multiline: boolean): string {
  const t: string = raw.replace(/\r\n?/g, "\n").replace(CONTROL_RE, " ");
  return (multiline ? t.replace(/\n{3,}/g, "\n\n") : t.replace(/\s+/g, " ")).trim();
}

function localizedSchema(max: number, multiline = false) {
  const text = z
    .string()
    .max(max * 2)
    .transform((v) => cleanText(v, multiline))
    .pipe(z.string().max(max))
    .default("");
  return z.object({ ro: text, ru: text, en: text }).strict().default({ ro: "", ru: "", en: "" });
}

/** The stored / sent listing. Texts are plain text; the pages render them as such. */
export const shopListingSchema = z
  .object({
    v: z.literal(SHOP_LISTING_VERSION),
    visible: z.boolean(),
    category: z.enum(SHOP_LISTING_CATEGORIES).nullable().default(null),
    /** `/p/<slug>`; "" until the first publication (or for an item that is another product's colour). */
    slug: z.union([z.literal(""), z.string().max(SHOP_LISTING_LIMITS.slug).regex(SLUG_RE)]).default(""),
    name: localizedSchema(SHOP_LISTING_LIMITS.name),
    subtitle: localizedSchema(SHOP_LISTING_LIMITS.subtitle),
    description: localizedSchema(SHOP_LISTING_LIMITS.description, true),
    optionLabel: localizedSchema(SHOP_LISTING_LIMITS.optionLabel),
    hex: z.string().regex(HEX_RE).default("#ffffff"),
    /** «Это другой цвет товара …»: the product (code or published) this item is another option of. */
    joinSlug: z.string().max(SHOP_LISTING_LIMITS.slug).regex(SLUG_RE).nullable().default(null),
    /** DTF item (bag): printed on the back too. */
    twoSides: z.boolean().default(false),
    /** Set by the server on the first publication: the slug is fixed from then on. */
    publishedAt: z.string().max(40).nullable().default(null),
  })
  .strict();

export type ShopListing = z.infer<typeof shopListingSchema>;

export const EMPTY_SHOP_LISTING: ShopListing = {
  v: SHOP_LISTING_VERSION,
  visible: false,
  category: null,
  slug: "",
  name: { ro: "", ru: "", en: "" },
  subtitle: { ro: "", ru: "", en: "" },
  description: { ro: "", ru: "", en: "" },
  optionLabel: { ro: "", ru: "", en: "" },
  hex: "#ffffff",
  joinSlug: null,
  twoSides: false,
  publishedAt: null,
};

/**
 * Read of the DB column; null when empty. An unreadable value counts as
 * hidden: it never publishes an item, and never sells one switched off.
 */
export function parseShopListing(raw: unknown): ShopListing | null {
  if (raw == null) return null;
  const parsed = shopListingSchema.safeParse(raw);
  return parsed.success ? parsed.data : { ...EMPTY_SHOP_LISTING };
}

// ─── The stock item as the checks see it ────────────────────────────────────

export interface ShopListingVariantFacts {
  isActive: boolean;
  hasPrice: boolean;
  color: string;
  size: string;
}

export interface ShopListingFacts {
  nameRo: string;
  nameRu: string;
  nameEn: string;
  isActive: boolean;
  hasPhoto: boolean;
  attributes: Record<string, unknown>;
  /** Own print methods; empty = the category's. */
  printMethods: string[];
  category: {
    code: string;
    kind: string;
    isActive: boolean;
    nameRo: string;
    nameRu: string;
    nameEn: string;
    printMethods: string[];
  };
  variants: ShopListingVariantFacts[];
}

export interface AreaCm {
  widthCm: number;
  heightCm: number;
}

// ─── How it is sold ─────────────────────────────────────────────────────────

/**
 * - `mug`: sublimation mug with the 3D editor / Studio; `uvMug`: UV mug (Studio);
 * - `notebook`; `uvPen`: UV pen (Studio); `pen`: the old pen editor's (code
 *   catalog only, a stock pen may join it);
 * - `thermos`: a thermos; as a product of its own a plain UV item (the Studio
 *   draws the 500 ml display thermos only), as a colour of that one with its Studio;
 * - `uvItem`: any other UV item, the print in the item price; `sublItem`:
 *   sublimation blank that is not a mug;
 * - `tshirt`, `cap`, `dtfItem` (bag, toy, bodysuit: the item plus a print by the price list).
 */
export type ShopListingKind =
  | "mug"
  | "uvMug"
  | "notebook"
  | "uvPen"
  | "pen"
  | "thermos"
  | "uvItem"
  | "sublItem"
  | "tshirt"
  | "cap"
  | "dtfItem";

/** What has to be filled in (the owner can do it on the card). */
export type ShopListingFixableIssue =
  | "item_inactive"
  | "category_inactive"
  | "no_active_variant"
  | "no_price"
  | "no_photo"
  | "no_print_method"
  | "need_area"
  | "mug_area_too_big"
  | "pen_area_too_high"
  | "area_too_small"
  | "name_ro"
  | "name_ru"
  | "category"
  | "option_label"
  | "slug_taken"
  | "join_not_found"
  | "join_incompatible"
  | "join_other_area"
  | "join_target_label"
  | "has_joined";

/** Not derivable safely: «нужна помощь разработчика». */
export const SHOP_LISTING_DEVELOPER_ISSUES = [
  "not_a_product",
  "gift_set",
  "mouse_pad",
  "apparel_kind",
  "socks",
  "print_method",
  "several_variants",
  "several_colors",
  "included_print",
] as const;
export type ShopListingDeveloperIssue = (typeof SHOP_LISTING_DEVELOPER_ISSUES)[number];

export type ShopListingIssue = ShopListingFixableIssue | ShopListingDeveloperIssue;

export function isDeveloperIssue(issue: ShopListingIssue): issue is ShopListingDeveloperIssue {
  return (SHOP_LISTING_DEVELOPER_ISSUES as readonly string[]).includes(issue);
}

type Derived = { kind: ShopListingKind; areaCm: AreaCm | null } | { issue: ShopListingIssue };

/** The one print method a general item is sold with: the category's own, else UV → DTF → sublimation. */
function mainMethod(f: ShopListingFacts, methods: readonly PrintMethod[]): PrintMethod | null {
  const byCategory = methods.find((m) => f.category.printMethods.includes(m));
  return byCategory ?? [PrintMethod.Uv, PrintMethod.Dtf, PrintMethod.Sublimation].find((m) => methods.includes(m)) ?? null;
}

/**
 * Product kind of a stock item, following how similar items are configured in
 * the code catalog; an issue when it cannot be sold without a developer.
 */
export function deriveShopListingKind(f: ShopListingFacts): Derived {
  if (f.category.kind !== "product") return { issue: "not_a_product" };
  if (f.category.code === "gift_sets") return { issue: "gift_set" };
  // The shop sells the one pad of the code catalog; another pad has no page of its own.
  if (f.category.code === MOUSE_PADS_CATEGORY_CODE) return { issue: "mouse_pad" };
  const methods: PrintMethod[] = effectivePrintMethods(f);
  if (methods.length === 0) return { issue: "no_print_method" };
  const area = stockItemPrintArea(f.attributes);
  const areaCm: AreaCm | null = area ? { widthCm: area.widthCm, heightCm: area.heightCm } : null;
  const has = (m: PrintMethod): boolean => methods.includes(m);

  switch (f.category.code) {
    case "mugs":
      if (has(PrintMethod.Sublimation)) return { kind: "mug", areaCm };
      return has(PrintMethod.Uv) ? { kind: "uvMug", areaCm } : { issue: "print_method" };
    case "notebooks":
      return has(PrintMethod.Uv) ? { kind: "notebook", areaCm } : { issue: "print_method" };
    case "pens":
      return has(PrintMethod.Uv) ? { kind: "uvPen", areaCm } : { issue: "print_method" };
    case "thermoses":
      return has(PrintMethod.Uv) ? { kind: "thermos", areaCm } : { issue: "print_method" };
    case "tshirts":
      return has(PrintMethod.Dtf) ? { kind: "tshirt", areaCm: null } : { issue: "print_method" };
    case "caps":
      return has(PrintMethod.Dtf) ? { kind: "cap", areaCm: null } : { issue: "print_method" };
    case "socks":
      // The price holds a logo and its place is not a cap front: the shop has no such page.
      return { issue: "socks" };
    case "apparel":
      // T-shirt places (chest, back) suit a polo; shorts, suits and sweatshirts need their own.
      return has(PrintMethod.Dtf) && garmentKindForStockItem(f) === "polo"
        ? { kind: "tshirt", areaCm: null }
        : { issue: "apparel_kind" };
  }
  switch (mainMethod(f, methods)) {
    case PrintMethod.Uv:
      return { kind: "uvItem", areaCm };
    case PrintMethod.Dtf:
      return { kind: "dtfItem", areaCm };
    case PrintMethod.Sublimation:
      return { kind: "sublItem", areaCm };
    default:
      return { issue: "print_method" };
  }
}

function attrNumber(attributes: Record<string, unknown>, key: string): number | null {
  const v: unknown = attributes[key];
  const n: number = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** «Кружка 180 мл» → 180. */
export function volumeMlFromNames(names: readonly string[]): number | null {
  for (const n of names) {
    const m = /(\d{2,4})\s*(?:мл|ml)(?![a-zа-яё])/i.exec(n);
    if (m) return Number(m[1]);
  }
  return null;
}

/** A wrap this much larger than the mug's volume allows is a wrong size (walls, handle gap, rounding). */
const VOLUME_TOLERANCE = 0.75;

/**
 * The print area does not fit the mug: wider than its circumference, higher
 * than its body, or — the sizes on a card are often the form's defaults —
 * larger than a cylinder of the volume in its name can have (21×9.6 on a
 * 180 ml mug: such a wrap belongs to ~340 ml).
 */
export function mugAreaTooBig(
  area: AreaCm,
  f: Pick<ShopListingFacts, "attributes" | "nameRo" | "nameRu" | "nameEn">,
): boolean {
  const top: number | null = attrNumber(f.attributes, "topDiameterCm");
  const bottom: number | null = attrNumber(f.attributes, "bottomDiameterCm") ?? top;
  if (top != null && bottom != null && area.widthCm > Math.PI * Math.max(top, bottom) + 0.2) return true;
  const height: number | null = attrNumber(f.attributes, "bodyHeightCm");
  if (height != null && area.heightCm > height + 0.1) return true;
  const ml: number | null = volumeMlFromNames([f.nameRu, f.nameRo, f.nameEn]);
  // A wrap w × h closes a cylinder of w²·h / 4π cm³.
  return ml != null && ml < ((area.widthCm ** 2 * area.heightCm) / (4 * Math.PI)) * VOLUME_TOLERANCE;
}

// ─── «Это другой цвет товара …» ─────────────────────────────────────────────

/** A product another item may join as one more option. */
export interface ShopJoinTarget {
  slug: string;
  name: Localized;
  kind: ShopListingKind;
  category: ShopCategorySlug;
  /** Artwork size of the product (mugs, notebooks, sublimation blanks); null = per option. */
  areaCm: AreaCm | null;
  /** Exactly `areaCm`: the 3D and the print file are made for this one band (the Studio thermos). */
  exactArea?: boolean;
  /** Its own colour is named (else the colour picker would show an empty label). */
  hasLabel: boolean;
}

/** Kind of a catalog product; null = nothing may join it (a pen set printed on its case). */
export function configListingKind(c: ShopProductConfig): ShopListingKind | null {
  if (c.mode === "dtf") return c.garment === "item" ? "dtfItem" : c.garment;
  // The pillow knows its three covers (print size, 3D, insert): another item is a product of its own, never one more cover.
  if (c.studioKind === "pillow") return null;
  // The puzzle likewise: its formats (print file, pieces, shape) are in the code; another puzzle card is never one more option of it.
  if (c.studioKind === "puzzle" || c.studioKind === "mousepad") return null;
  if (c.kind !== "uvItem") return c.kind;
  if (c.studioKind === "mug") return "uvMug";
  if (c.studioKind === "thermos") return "thermos";
  if (c.studioKind === "pen") return c.studioPenShape === "case" ? null : "uvPen";
  return "uvItem";
}

export function shopJoinTargets(products: readonly ShopProductConfig[]): ShopJoinTarget[] {
  return products.flatMap((c) => {
    const kind = configListingKind(c);
    if (!kind) return [];
    return [
      {
        slug: c.slug,
        name: c.name,
        kind,
        category: c.category,
        ...(kind === "thermos" && c.mode === "simple"
          ? { areaCm: c.fallbackPrintAreaCm ?? null, exactArea: true }
          : { areaCm: c.mode === "simple" && c.kind !== "uvItem" ? (c.printAreaCm ?? null) : null }),
        hasLabel: c.options.every((o) => o.label.ro.trim() !== "" && o.label.ru.trim() !== ""),
      },
    ];
  });
}

export function joinKindsMatch(item: ShopListingKind, target: ShopListingKind): boolean {
  // A bottle or a box never becomes a colour of the Studio thermos; a thermos may join a plain UV product.
  return item === target || (item === "uvPen" && target === "pen") || (item === "thermos" && target === "uvItem");
}

/** Same artwork size: code mugs say 20×9, their cards 21×9.6; 17×7 is another print. */
export function sameJoinArea(a: AreaCm, b: AreaCm): boolean {
  return Math.abs(a.widthCm - b.widthCm) <= 1.5 && Math.abs(a.heightCm - b.heightCm) <= 1;
}

/** An item of this print size can be a colour of the product. */
export function joinAreaFits(area: AreaCm, target: Pick<ShopJoinTarget, "areaCm" | "exactArea">): boolean {
  const t = target.areaCm;
  if (!t) return true;
  if (!target.exactArea) return sameJoinArea(area, t);
  return Math.abs(area.widthCm - t.widthCm) < 0.001 && Math.abs(area.heightCm - t.heightCm) < 0.001;
}

// ─── The checklist ──────────────────────────────────────────────────────────

export interface ShopListingContext {
  targets: readonly ShopJoinTarget[];
  /** Slugs of other products / pages of the shop (the item's own excluded). */
  takenSlugs?: ReadonlySet<string>;
  /** DTF price-list formats; a DTF item must take at least one. */
  dtfFormats?: readonly AreaCm[];
  /** Other items published as colours of this one. */
  joinedCount?: number;
}

export interface ShopListingEvaluation {
  kind: ShopListingKind | null;
  areaCm: AreaCm | null;
  /** Empty = the item can be on the site. */
  issues: ShopListingIssue[];
  target: ShopJoinTarget | null;
}

/** Everything that keeps the item off the site, in the order of the card. */
export function evaluateShopListing(
  f: ShopListingFacts,
  listing: ShopListing,
  ctx: ShopListingContext,
): ShopListingEvaluation {
  const issues: ShopListingIssue[] = [];
  const add = (i: ShopListingIssue): void => {
    if (!issues.includes(i)) issues.push(i);
  };
  const derived = deriveShopListingKind(f);
  const kind: ShopListingKind | null = "kind" in derived ? derived.kind : null;
  const areaCm: AreaCm | null = "kind" in derived ? derived.areaCm : null;
  if ("issue" in derived) add(derived.issue);

  if (!f.isActive) add("item_inactive");
  if (!f.category.isActive) add("category_inactive");
  const active = f.variants.filter((v) => v.isActive);
  if (active.length === 0) add("no_active_variant");
  // A size without a price could be picked on the page and not be sold.
  else if (active.some((v) => !v.hasPrice)) add("no_price");
  if (!f.hasPhoto) add("no_photo");

  const garment: boolean = kind === "tshirt" || kind === "cap" || kind === "dtfItem";
  if (kind && active.length > 1) {
    // One item = one colour on the shop: the other colours would silently not be sold.
    if (!garment) add("several_variants");
    else if (new Set(active.map((v) => v.color.trim().toLowerCase())).size > 1) add("several_colors");
  }
  if (kind && garment) {
    const included = dtfIncludedPrintFor(f.attributes, garmentKindForStockItem(f), f.category.code);
    // The shop prices T-shirts and bags as item + print, a cap with its 9×5 logo and a toy with its category's print.
    const standard: boolean = kind === "cap" ? included?.widthCm === 9 && included.heightCm === 5 : JSON.stringify(included) === JSON.stringify(dtfIncludedPrintFor(null, garmentKindForStockItem(f), f.category.code));
    if (!standard) add("included_print");
  }
  if (kind && kind !== "tshirt" && kind !== "cap") {
    if (!areaCm) add("need_area");
    else if ((kind === "mug" || kind === "uvMug") && mugAreaTooBig(areaCm, f)) add("mug_area_too_big");
    else if (kind === "uvPen" && areaCm.heightCm > PEN_BARREL_MAX_HEIGHT_CM + 1e-9) add("pen_area_too_high");
    else if (
      kind === "dtfItem" &&
      ctx.dtfFormats?.length &&
      !ctx.dtfFormats.some((p) => dtfPrintFitsItem(p.widthCm, p.heightCm, areaCm))
    ) {
      add("area_too_small");
    }
  }

  let target: ShopJoinTarget | null = null;
  if (listing.joinSlug) {
    if ((ctx.joinedCount ?? 0) > 0) add("has_joined");
    target = ctx.targets.find((t) => t.slug === listing.joinSlug) ?? null;
    if (!target) add("join_not_found");
    else {
      if (kind && !joinKindsMatch(kind, target.kind)) add("join_incompatible");
      else if (areaCm && !joinAreaFits(areaCm, target)) add("join_other_area");
      if (!target.hasLabel) add("join_target_label");
    }
  } else {
    if (!listing.name.ro) add("name_ro");
    if (!listing.name.ru) add("name_ru");
    if (!listing.category) add("category");
    if (listing.slug && ctx.takenSlugs?.has(listing.slug)) add("slug_taken");
  }
  // The page, the editor and the cart all name the colour, also when there is only one.
  if (!listing.optionLabel.ro || !listing.optionLabel.ru) add("option_label");
  return { kind, areaCm, issues, target };
}

// ─── Listing → catalog config ───────────────────────────────────────────────

/** Blank languages filled in (EN ← RO): a page never shows an empty name. */
export function filledLocalized(t: Localized): Localized {
  const ro: string = t.ro || t.ru || t.en;
  return { ro, ru: t.ru || ro, en: t.en || ro };
}

export function listingOption(sku: string, listing: ShopListing): ShopOptionConfig {
  return { sku, label: filledLocalized(listing.optionLabel), hex: listing.hex.toLowerCase(), fromStock: true };
}

/** A white or the form's default off-white body. */
const WHITE_RE = /^#f[0-9a-f]f[0-9a-f]f[0-9a-f]$/i;

/** RADEK / AKEBIA look: a white mug whose colour is inside. */
export function mugColorInside(attributes: Record<string, unknown>): boolean {
  const hex = (key: string): string | null => {
    const v: unknown = attributes[key];
    return typeof v === "string" && HEX_RE.test(v) ? v : null;
  };
  const inner: string | null = hex("innerColorHex");
  const body: string | null = hex("bodyColorHex");
  return inner != null && !WHITE_RE.test(inner) && (body == null || WHITE_RE.test(body));
}

/** Print sides of a published bag / toy; the notes are what the workshop reads (≤ 80 characters). */
function listingZones(nameRu: string, twoSides: boolean): DtfItemZoneConfig[] {
  const name: string = nameRu.length > 55 ? `${nameRu.slice(0, 54).trimEnd()}…` : nameRu;
  const zones: DtfItemZoneConfig[] = [
    { side: "front", label: { ro: "Față", ru: "Лицевая сторона", en: "Front" }, note: `${name}: лицевая сторона` },
  ];
  if (twoSides) {
    zones.push({
      side: "back",
      label: { ro: "Spate", ru: "Обратная сторона", en: "Back" },
      note: `${name}: обратная сторона`,
    });
  }
  return zones;
}

/** The product of a published item (checked by `evaluateShopListing`); null when it has issues or joins another. */
export function listingProductConfig(
  sku: string,
  f: ShopListingFacts,
  listing: ShopListing,
  evaluation: Pick<ShopListingEvaluation, "kind" | "areaCm" | "issues">,
): ShopProductConfig | null {
  const { kind, areaCm } = evaluation;
  if (!kind || evaluation.issues.length > 0 || !listing.category || !listing.slug || listing.joinSlug) return null;
  const base = {
    slug: listing.slug,
    category: listing.category,
    name: filledLocalized(listing.name),
    subtitle: filledLocalized(listing.subtitle),
    description: filledLocalized(listing.description),
    options: [listingOption(sku, listing)],
  };
  switch (kind) {
    case "mug":
      return {
        ...base,
        mode: "simple",
        kind: "mug",
        ...(areaCm ? { printAreaCm: areaCm } : {}),
        showTiers: true,
        // Without the 3D preview the old editor has nothing to show: the Studio only.
        ...(f.attributes.has3dPreview === false ? { studioKind: "mug" as const } : { editorHref: "/mug" }),
      };
    case "notebook":
      return {
        ...base,
        mode: "simple",
        kind: "notebook",
        editorHref: "/notebook",
        ...(areaCm ? { printAreaCm: areaCm } : {}),
        showTiers: true,
      };
    case "uvMug":
      return {
        ...base,
        mode: "simple",
        kind: "uvItem",
        studioKind: "mug",
        showTiers: true,
        ...(mugColorInside(f.attributes) ? { studioColorInside: true } : {}),
      };
    case "uvPen":
      return { ...base, mode: "simple", kind: "uvItem", studioKind: "pen", showTiers: true };
    case "thermos":
    case "uvItem":
      return { ...base, mode: "simple", kind: "uvItem", showTiers: true };
    case "sublItem":
      return {
        ...base,
        mode: "simple",
        kind: "sublItem",
        ...(areaCm ? { printAreaCm: areaCm } : {}),
        showTiers: true,
        // Puzzles go on the sheets by themselves: pictures only.
        ...(f.category.code === PUZZLES_CATEGORY_CODE ? { imagesOnly: true as const } : {}),
      };
    case "tshirt":
      return { ...base, mode: "dtf", garment: "tshirt" };
    case "cap":
      return { ...base, mode: "dtf", garment: "cap" };
    case "dtfItem":
      return { ...base, mode: "dtf", garment: "item", zones: listingZones(base.name.ru, listing.twoSides) };
    case "pen":
      return null;
  }
}

// ─── Slugs and defaults ─────────────────────────────────────────────────────

const TRANSLIT: Readonly<Record<string, string>> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "j", з: "z", и: "i", к: "k", л: "l", м: "m", н: "n",
  о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "t", ч: "c", ш: "s", щ: "s", ъ: "",
  ы: "i", ь: "", э: "e", ю: "iu", я: "ia",
};

/** «Cană albă mică, 180 ml» → `cana-alba-mica-180-ml`. */
export function shopSlugFromName(name: string): string {
  const ascii: string = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[а-я]/g, (c) => TRANSLIT[c] ?? "");
  const slug: string = ascii.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug.slice(0, SHOP_LISTING_LIMITS.slug - 4).replace(/-+$/g, "");
}

/** The slug, or the first free `slug-2`, `slug-3`… */
export function freeShopSlug(wanted: string, taken: ReadonlySet<string>): string {
  const base: string = wanted || "produs";
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

const DEFAULT_SHOP_CATEGORY: Readonly<Record<string, ShopCategorySlug>> = {
  mugs: "cani",
  notebooks: "caiete",
  pens: "pixuri",
  tshirts: "tricouri",
  caps: "tricouri",
  apparel: "tricouri",
  bodysuits: "tricouri",
  bags: "genti",
  plush_toys: "jucarii",
  bottles: "sticle",
  thermoses: "termosuri",
  board_games: "jocuri",
  puzzles: "jocuri",
  christmas: "craciun",
  pillows: "cadouri",
  keychains: "cadouri",
  clocks: "cadouri",
  mouse_pads: "cadouri",
  misc_goods: "cadouri",
};

/** Shop section an item most likely belongs to, from its stock category. */
export function defaultShopCategory(stockCategoryCode: string): ShopCategorySlug | null {
  return DEFAULT_SHOP_CATEGORY[stockCategoryCode] ?? null;
}
