"use client";

import { PrintedPhoto } from "@/components/photoCrop/PrintedPhoto";
import { needsLook } from "@/lib/photoCrop/decision";
import { cutPct } from "@/lib/photoCrop/geometry";
import { cropPaper, cropState, entryDecision, type CropEntry } from "@/lib/storefront/photoCropEntry";
import { PRINT_ACCEPT } from "@/lib/storefront/printFiles";
import { betterPhotoSize, CROP_WARN_PCT } from "@/lib/storefront/printFit";
import { photoSizeText, shopPhotoSize } from "@/lib/storefront/printPrices";
import { useShopLang } from "./ShopLangProvider";

const LINK = "min-h-10 px-1 font-semibold text-(--ink) underline";

/** In a photo's row: how it comes out on its paper, with the way to change it. */
export function PhotoCropRow({
  entry: e,
  onChoose,
  onSize,
  onPickAgain,
}: {
  entry: CropEntry;
  onChoose: () => void;
  onSize: (size: string) => void;
  onPickAgain: (file: File) => void;
}) {
  const { t } = useShopLang();
  const state = cropState(e);
  const paper = cropPaper(e.photo.size);
  const s = shopPhotoSize(e.photo.size);
  const size: string = s ? photoSizeText(s) : e.photo.size;
  if (state === "pick_again") {
    return (
      <span role="alert" data-crop-again className="text-sm font-semibold text-(--warn)">
        {t("cropPickAgain", { size })}{" "}
        <label className={`${LINK} cursor-pointer focus-within:outline-2`}>
          {t("cropPickAgainButton")}
          <input
            type="file"
            accept={PRINT_ACCEPT.photo}
            className="sr-only"
            onChange={(ev) => {
              const f = ev.target.files?.[0];
              if (f) onPickAgain(f);
            }}
          />
        </label>
      </span>
    );
  }
  if (state === "reading" && !e.file) {
    return (
      <span role="status" className="text-sm text-(--muted)">
        {t("cropReading")}
      </span>
    );
  }
  if (!e.px || !paper || ["plain", "reading", "exact", "exact_ready"].includes(state)) return null;
  const decision = entryDecision(e);
  const { choice, confirmed } = decision;
  const pct: number = cutPct(e.px, paper, choice);
  const better = !confirmed && (choice.mode === "fill" || decision.square) ? shopPhotoSize(betterPhotoSize(e.px, e.photo.size, e.photo.magnet) ?? "") : null;
  const src = e.preview ?? e.thumb;
  return (
    <div className="flex items-center gap-3">
      {src ? (
        <span className="block w-24 shrink-0">
          <PrintedPhoto src={src} px={e.px} paper={paper} choice={choice} />
        </span>
      ) : null}
      <span className={`text-sm ${!confirmed && (pct >= CROP_WARN_PCT || needsLook(e.px, paper, decision)) ? "font-semibold text-(--warn)" : "text-(--muted)"}`}>
        {confirmed ? t(choice.mode === "whole" ? "cropRowWhole" : "cropRowFill", { size, pct }) : t("cropRowAsk", { size })}{" "}
        <button type="button" onClick={onChoose} className={LINK}>
          {t(confirmed ? "cropRowChange" : "cropRowChoose")}
        </button>
        {better ? (
          <button type="button" onClick={() => onSize(better.id)} className={LINK}>
            {t("printChoose", { size: photoSizeText(better) })}
          </button>
        ) : null}
      </span>
    </div>
  );
}
