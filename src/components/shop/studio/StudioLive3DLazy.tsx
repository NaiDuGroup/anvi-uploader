"use client";

import dynamic from "next/dynamic";
import { LazyPartWait } from "@/components/LazyPartWait";
import { lazyPart, type LazyPart } from "@/lib/chunks/lazyPart";
import { useShopLang } from "../ShopLangProvider";
import type { StudioLive3DProps } from "./StudioLive3D";

function Wait({ part }: { part: LazyPart }) {
  return <LazyPartWait part={part} lang={useShopLang().lang} view3d spinner={<div className="h-full min-h-[120px] w-full animate-pulse rounded-[10px] bg-(--soft)" aria-hidden="true" />} />;
}

const productPart = lazyPart();
const ProductLive3D = dynamic<StudioLive3DProps>(() => productPart.load(() => import("./StudioLive3D").then((m) => m.StudioLive3D)), { ssr: false, loading: () => <Wait part={productPart} /> });
/** The cushion comes without the mug, notebook and thermos models, and they without the cushion. */
const pillowPart = lazyPart();
const PillowLive3D = dynamic<StudioLive3DProps>(() => pillowPart.load(() => import("./StudioPillow3D").then((m) => m.StudioPillow3D)), { ssr: false, loading: () => <Wait part={pillowPart} /> });

/** `StudioLive3D` loaded on demand, so three.js stays out of the editor's first load. */
export function StudioLive3DLazy(props: StudioLive3DProps) {
  return props.kind === "pillow" ? <PillowLive3D {...props} /> : <ProductLive3D {...props} />;
}
