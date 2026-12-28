/** Colours of the crop step on each site: storefront tokens / the walk-in page's gray and gold. */
export interface CropSkin {
  /** Wrapper of what is rendered on <body> (the storefront's tokens live on `.shop-root`). */
  root: string;
  text: string;
  muted: string;
  soft: string;
  line: string;
  selected: string;
  primary: string;
  plain: string;
  warnText: string;
  warnBadge: string;
  warnRing: string;
  error: string;
  bar: string;
  accent: string;
}

export const SHOP_CROP_SKIN: CropSkin = {
  root: "shop-root contents",
  text: "text-(--ink)",
  muted: "text-(--muted2)",
  soft: "bg-(--soft)",
  line: "border-(--line2)",
  selected: "bg-(--ink) text-white",
  primary: "shop-btn-dark rounded-xl bg-(--ink) font-extrabold text-white",
  plain: "rounded-xl border-[1.5px] border-(--line2) bg-white font-bold text-(--ink)",
  warnText: "text-(--warn)",
  warnBadge: "bg-(--warn) text-white",
  warnRing: "ring-2 ring-(--warn)",
  error: "bg-(--err-soft) text-(--err)",
  bar: "bg-(--gold)",
  accent: "accent-(--ink)",
};

export const WALK_IN_CROP_SKIN: CropSkin = {
  root: "contents",
  text: "text-gray-900",
  muted: "text-gray-500",
  soft: "bg-gray-100",
  line: "border-gray-200",
  selected: "bg-gold text-white",
  primary: "rounded-md bg-gold font-medium text-white shadow hover:bg-gold-dark",
  plain: "rounded-md border border-gray-200 bg-white font-medium text-gray-900 shadow-sm hover:bg-gray-100",
  warnText: "text-amber-700",
  warnBadge: "bg-amber-700 text-white",
  warnRing: "ring-2 ring-amber-600",
  error: "border border-red-200 bg-red-50 text-red-700",
  bar: "bg-gold",
  accent: "accent-gray-700",
};

/** Dialogs go to the end of the page; inside the storefront's root, where its font is set. */
export function cropDialogHost(): Element {
  return document.querySelector(".shop-root") ?? document.body;
}
