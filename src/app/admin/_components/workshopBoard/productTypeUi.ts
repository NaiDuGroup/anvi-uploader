import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { PRODUCT_TYPE_ICONS } from "@/lib/productTypeIcons";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { BoardSectionKey, BoardSubcategoryKey } from "@/lib/workshopBoard/types";
import { ThermosIcon } from "@/components/icons/ThermosIcon";

/**
 * Everything the workshop board needs to draw a section (a product type, or
 * UV-DTF stickers split off UV print). A new `ProductType` fails to compile
 * until it gets an entry here.
 */
export interface ProductTypeUi {
  icon: LucideIcon;
  label: (t: TranslationDictionary) => string;
  /** Name on the board when it differs from `label` (analytics keep `label`): «UV» for UV + UV-DTF. */
  boardLabel?: (t: TranslationDictionary) => string;
  /** Section header: border, background and text. */
  sectionClass: string;
  /** Left accent of group cards. */
  groupBorderClass: string;
  /** Overview tile accent: icon tint and the ring when selected. */
  accentTextClass: string;
  activeRingClass: string;
  /** Solid 4 px stripe on the left of the section's queue card. */
  stripeClass: string;
}

/** Section name on the workshop board (overview tile, section header). */
export function boardSectionLabel(ui: ProductTypeUi, t: TranslationDictionary): string {
  return (ui.boardLabel ?? ui.label)(t);
}

export const PRODUCT_TYPE_UI: Record<BoardSectionKey, ProductTypeUi> = {
  large_format_print: {
    icon: PRODUCT_TYPE_ICONS.large_format_print,
    label: (t) => t.workshopBoard.sectionLf,
    sectionClass: "border-sky-200 bg-sky-50 text-sky-900",
    groupBorderClass: "border-l-sky-400",
    accentTextClass: "text-sky-600 bg-sky-50",
    activeRingClass: "ring-sky-400 border-sky-300",
    stripeClass: "bg-sky-500",
  },
  business_card: {
    icon: PRODUCT_TYPE_ICONS.business_card,
    label: (t) => t.workshopBoard.sectionBusinessCard,
    sectionClass: "border-teal-200 bg-teal-50 text-teal-900",
    groupBorderClass: "border-l-teal-400",
    accentTextClass: "text-teal-600 bg-teal-50",
    activeRingClass: "ring-teal-400 border-teal-300",
    stripeClass: "bg-teal-500",
  },
  flyer: {
    icon: PRODUCT_TYPE_ICONS.flyer,
    label: (t) => t.workshopBoard.sectionFlyer,
    sectionClass: "border-orange-200 bg-orange-50 text-orange-900",
    groupBorderClass: "border-l-orange-400",
    accentTextClass: "text-orange-600 bg-orange-50",
    activeRingClass: "ring-orange-400 border-orange-300",
    stripeClass: "bg-orange-500",
  },
  sticker_sheet: {
    icon: PRODUCT_TYPE_ICONS.sticker_sheet,
    label: (t) => t.workshopBoard.sectionStickerSheet,
    sectionClass: "border-lime-200 bg-lime-50 text-lime-900",
    groupBorderClass: "border-l-lime-400",
    accentTextClass: "text-lime-700 bg-lime-50",
    activeRingClass: "ring-lime-400 border-lime-300",
    stripeClass: "bg-lime-500",
  },
  postcard: {
    icon: PRODUCT_TYPE_ICONS.postcard,
    label: (t) => t.workshopBoard.sectionPostcard,
    sectionClass: "border-rose-200 bg-rose-50 text-rose-900",
    groupBorderClass: "border-l-rose-400",
    accentTextClass: "text-rose-700 bg-rose-50",
    activeRingClass: "ring-rose-400 border-rose-300",
    stripeClass: "bg-rose-500",
  },
  mug: {
    icon: PRODUCT_TYPE_ICONS.mug,
    label: (t) => t.workshopBoard.sectionMug,
    sectionClass: "border-amber-200 bg-amber-50 text-amber-900",
    groupBorderClass: "border-l-amber-400",
    accentTextClass: "text-amber-600 bg-amber-50",
    activeRingClass: "ring-amber-400 border-amber-300",
    stripeClass: "bg-amber-500",
  },
  notebook: {
    icon: PRODUCT_TYPE_ICONS.notebook,
    label: (t) => t.workshopBoard.sectionNotebook,
    sectionClass: "border-emerald-200 bg-emerald-50 text-emerald-900",
    groupBorderClass: "border-l-emerald-400",
    accentTextClass: "text-emerald-600 bg-emerald-50",
    activeRingClass: "ring-emerald-400 border-emerald-300",
    stripeClass: "bg-emerald-500",
  },
  pen: {
    icon: PRODUCT_TYPE_ICONS.pen,
    label: (t) => t.workshopBoard.sectionPen,
    sectionClass: "border-pink-200 bg-pink-50 text-pink-900",
    groupBorderClass: "border-l-pink-400",
    accentTextClass: "text-pink-600 bg-pink-50",
    activeRingClass: "ring-pink-400 border-pink-300",
    stripeClass: "bg-pink-500",
  },
  dtf_apparel: {
    icon: PRODUCT_TYPE_ICONS.dtf_apparel,
    label: (t) => t.dtf.workshop.section,
    sectionClass: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-900",
    groupBorderClass: "border-l-fuchsia-400",
    accentTextClass: "text-fuchsia-600 bg-fuchsia-50",
    activeRingClass: "ring-fuchsia-400 border-fuchsia-300",
    stripeClass: "bg-fuchsia-500",
  },
  uv_print: {
    icon: PRODUCT_TYPE_ICONS.uv_print,
    label: (t) => t.uv.workshop.section,
    boardLabel: (t) => t.uv.workshop.boardSection,
    sectionClass: "border-indigo-200 bg-indigo-50 text-indigo-900",
    groupBorderClass: "border-l-indigo-400",
    accentTextClass: "text-indigo-600 bg-indigo-50",
    activeRingClass: "ring-indigo-400 border-indigo-300",
    stripeClass: "bg-indigo-500",
  },
  uv_dtf: {
    icon: PRODUCT_TYPE_ICONS.uv_dtf,
    label: (t) => t.uv.workshop.sectionUvDtf,
    sectionClass: "border-cyan-200 bg-cyan-50 text-cyan-900",
    groupBorderClass: "border-l-cyan-400",
    accentTextClass: "text-cyan-600 bg-cyan-50",
    activeRingClass: "ring-cyan-400 border-cyan-300",
    stripeClass: "bg-cyan-500",
  },
  sublimation_print: {
    icon: PRODUCT_TYPE_ICONS.sublimation_print,
    label: (t) => t.sublimation.workshop.section,
    sectionClass: "border-amber-200 bg-amber-50 text-amber-900",
    groupBorderClass: "border-l-amber-400",
    accentTextClass: "text-amber-700 bg-amber-50",
    activeRingClass: "ring-amber-400 border-amber-300",
    stripeClass: "bg-amber-500",
  },
  paper_print: {
    icon: PRODUCT_TYPE_ICONS.paper_print,
    label: (t) => t.workshopBoard.sectionPaper,
    sectionClass: "border-violet-200 bg-violet-50 text-violet-900",
    groupBorderClass: "border-l-violet-400",
    accentTextClass: "text-violet-600 bg-violet-50",
    activeRingClass: "ring-violet-400 border-violet-300",
    stripeClass: "bg-violet-500",
  },
  custom_item: {
    icon: PRODUCT_TYPE_ICONS.custom_item,
    label: (t) => t.pricePending.customBoardSection,
    sectionClass: "border-stone-200 bg-stone-50 text-stone-900",
    groupBorderClass: "border-l-stone-400",
    accentTextClass: "text-stone-600 bg-stone-50",
    activeRingClass: "ring-stone-400 border-stone-300",
    stripeClass: "bg-stone-500",
  },
  stock_item: {
    icon: PRODUCT_TYPE_ICONS.stock_item,
    label: (t) => t.stockGoods.typeLabel,
    sectionClass: "border-slate-200 bg-slate-50 text-slate-900",
    groupBorderClass: "border-l-slate-400",
    accentTextClass: "text-slate-600 bg-slate-50",
    activeRingClass: "ring-slate-400 border-slate-300",
    stripeClass: "bg-slate-500",
  },
};

// ─── Subcategories (Блокноты / Ручки / Термосы / Кружки / Прочие, UV-DTF · …) ──

type IconComponent = (props: { className?: string }) => ReactNode;

/** A subcategory is drawn as its own framed, tinted card with the item's icon. */
export interface SubcategoryUi {
  icon: IconComponent;
  /** Card frame + light tint. */
  cardClass: string;
  /** Icon tile: background + icon colour. */
  iconClass: string;
  /** Title colour. */
  titleClass: string;
}

const NOTEBOOK_SUB: Omit<SubcategoryUi, "icon"> = {
  cardClass: "border-violet-200 bg-violet-50/60",
  iconClass: "bg-violet-100 text-violet-700",
  titleClass: "text-violet-950",
};
const MUG_SUB: Omit<SubcategoryUi, "icon"> = {
  cardClass: "border-amber-200 bg-amber-50/60",
  iconClass: "bg-amber-100 text-amber-700",
  titleClass: "text-amber-950",
};
const OTHER_SUB: Omit<SubcategoryUi, "icon"> = {
  cardClass: "border-slate-200 bg-slate-50",
  iconClass: "bg-slate-200/70 text-slate-700",
  titleClass: "text-slate-900",
};

export const SUBCATEGORY_UI: Record<BoardSubcategoryKey, SubcategoryUi> = {
  uv_dtf_notebook: { icon: PRODUCT_TYPE_ICONS.notebook, ...NOTEBOOK_SUB },
  uv_dtf_mug: { icon: PRODUCT_TYPE_ICONS.mug, ...MUG_SUB },
  uv_dtf_sticker: {
    icon: PRODUCT_TYPE_ICONS.sticker_sheet,
    cardClass: "border-lime-200 bg-lime-50/60",
    iconClass: "bg-lime-100 text-lime-700",
    titleClass: "text-lime-950",
  },
  uv_dtf_other: { icon: PRODUCT_TYPE_ICONS.custom_item, ...OTHER_SUB },
  notebook: { icon: PRODUCT_TYPE_ICONS.notebook, ...NOTEBOOK_SUB },
  thermos: {
    icon: ThermosIcon,
    cardClass: "border-emerald-200 bg-emerald-50/60",
    iconClass: "bg-emerald-100 text-emerald-700",
    titleClass: "text-emerald-950",
  },
  pen: {
    icon: PRODUCT_TYPE_ICONS.pen,
    cardClass: "border-blue-200 bg-blue-50/60",
    iconClass: "bg-blue-100 text-blue-700",
    titleClass: "text-blue-950",
  },
  mug: { icon: PRODUCT_TYPE_ICONS.mug, ...MUG_SUB },
  other: { icon: PRODUCT_TYPE_ICONS.custom_item, ...OTHER_SUB },
};
