"use client";

import { useEffect, useMemo, useRef } from "react";
import type { StudioDoc } from "@/lib/studio/document";
import { studioPreviewT } from "@/lib/studio/i18n.preview";
import { studioStartT } from "@/lib/studio/i18n.start";
import { MAGIC_COLD_HEX } from "@/lib/studio/mugViews";
import { useShopLang } from "../ShopLangProvider";
import type { StudioLive3DProps } from "./StudioLive3D";
import { PICTURE_ASPECT, PICTURE_BG, StudioLivePicture, useStableAssets, useStudioProductLook, type StudioProductLook } from "./StudioProductPicture";

/** In place of the 3D where it cannot be drawn: the product drawn flat with the design and, where there is room, one line saying so. */
export function StudioFlatProduct({
  kind,
  item,
  spec,
  doc,
  renderAssets,
  version,
  productColor,
  magic,
  onReady,
  note,
  centerMm,
}: Pick<StudioLive3DProps, "kind" | "item" | "spec" | "doc" | "renderAssets" | "version" | "magic" | "onReady"> & {
  productColor: string;
  note: boolean;
  /** Mug: the wrap point (mm) facing the viewer; default the middle. */
  centerMm?: number;
}) {
  const { lang } = useShopLang();
  const base: StudioProductLook = useStudioProductLook({ kind, item, variant: undefined, productColor });
  const assets = useStableAssets(renderAssets);
  const cold: boolean = magic === "cold" && !!base.mug;
  const look: StudioProductLook = useMemo(
    () => (cold && base.mug ? { ...base, mug: { ...base.mug, bodyHex: MAGIC_COLD_HEX, handleHex: MAGIC_COLD_HEX }, key: `${base.key}:cold` } : base),
    [cold, base],
  );
  // A cold magic mug: the coating hides the print.
  const shown: StudioDoc = useMemo(() => (cold ? { ...doc, surfaces: doc.surfaces.map((s) => ({ ...s, background: null, layers: [] })) } : doc), [cold, doc]);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });
  useEffect(() => onReadyRef.current?.(), []);
  return (
    <div className="absolute inset-0 flex flex-col items-center gap-2 p-1" style={{ background: PICTURE_BG }} data-studio-flat-product>
      <div className="flex min-h-0 w-full flex-1 items-center justify-center" style={{ containerType: "size" }}>
        <div style={{ width: `min(100cqw, calc(100cqh * ${PICTURE_ASPECT[kind]}))` }}>
          <StudioLivePicture doc={shown} spec={spec} assets={assets} look={look} version={version} label={studioStartT(lang)("previewAlt")} centerMm={centerMm} />
        </div>
      </div>
      {note ? <p className="m-0 px-3 pb-2 text-center text-xs font-semibold text-(--muted2)">{studioPreviewT(lang)("no3d")}</p> : null}
    </div>
  );
}
