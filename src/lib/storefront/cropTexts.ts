import type { PhotoCropTexts } from "@/lib/photoCrop/texts";
import type { ShopT } from "./i18n";

/** The crop step's words from the storefront dictionary. */
export function shopCropTexts(t: ShopT, confirm: "add" | "save" | "only"): PhotoCropTexts {
  return {
    title: t("cropTitle"),
    introFill: t("cropIntroFill"),
    introWhole: t("cropIntroWhole"),
    introMixed: t("cropIntroMixed"),
    forAll: t("cropForAll"),
    forShown: t("cropForShown"),
    mixedNow: (fill, whole) => t("cropMixedNow", { fill, whole }),
    fill: t("cropFill"),
    whole: t("cropWhole"),
    cut: (pct) => t("cropCut", { pct }),
    margins: t("cropMargins"),
    look: t("cropLook"),
    lookHint: (n) => t("cropLookHint", { n }),
    showLabel: t("cropShowLabel"),
    showToCheck: (n) => t("cropShowToCheck", { n }),
    showAll: (n) => t("cropShowAll", { n }),
    nothingToCheck: t("cropNothingToCheck"),
    open: (name) => t("cropOpen", { name }),
    showChosen: (n) => t("cropShowChosen", { n }),
    confirm: t(confirm === "add" ? "cropConfirmAdd" : confirm === "save" ? "cropConfirmSave" : "cropConfirm"),
    preparing: (done, total) => t("cropPreparing", { done, total }),
    failed: (n) => t("cropFailed", { n }),
    close: t("closeMenu"),
    editorTitle: t("cropEditorTitle"),
    dragHint: t("cropDragHint"),
    wholeHint: t("cropWholeHint"),
    zoom: t("cropZoom"),
    zoomIn: t("cropZoomIn"),
    zoomOut: t("cropZoomOut"),
    reset: t("cropReset"),
    prev: t("cropPrev"),
    next: t("cropNext"),
    position: (i, n) => t("cropPosition", { i, n }),
    done: t("cropDone"),
    lowDpi: (dpi) => t("cropLowDpi", { dpi }),
  };
}
