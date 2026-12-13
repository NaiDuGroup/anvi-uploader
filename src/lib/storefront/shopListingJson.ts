import type { Localized } from "./i18n";
import type { AreaCm, ShopJoinTarget, ShopListing, ShopListingFacts, ShopListingIssue } from "./shopListing";
import type { ShopCategorySlug, ShopPriceTier } from "./types";

/** JSON of `/api/admin/stock/items/<id>/shop-listing` and `/api/admin/stock/shop-listings` (staff only, client-safe). */

/**
 * - `on`: the item is on anvi.md now;
 * - `problem`: switched on, but something is missing, so the shop leaves it out;
 * - `hidden`: switched off on its card; `off`: never published.
 */
export type ShopListingState = "on" | "problem" | "hidden" | "off";

export interface ShopListingStateJson {
  itemId: string;
  state: ShopListingState;
  /** Sold by the code catalog (its texts are the developer's). */
  inCode: boolean;
  /** Its product page, while it is on. */
  slug: string | null;
  issues: ShopListingIssue[];
}

export interface ShopListingEditorJson {
  itemId: string;
  state: ShopListingState;
  issues: ShopListingIssue[];
  slug: string | null;
  url: string | null;
  /** «https://anvi.md», for the address preview. */
  origin: string;
  /** `options`: colours of the product; `own`: those that are this item (one item may hold several). */
  codeProduct: { slug: string; name: Localized; category: ShopCategorySlug; options: number; own: Localized[] } | null;
  /** Stored value; null = none. */
  listing: ShopListing | null;
  /** What the form starts with: the stored value, else one prefilled from the card. */
  draft: ShopListing;
  facts: ShopListingFacts;
  targets: ShopJoinTarget[];
  takenSlugs: string[];
  dtfFormats: AreaCm[];
  /** Published items that are colours of this one: hiding it hides them too. */
  joinedCount: number;
  photoUrl: string | null;
  fromPrice: number | null;
  tiers: ShopPriceTier[];
}
