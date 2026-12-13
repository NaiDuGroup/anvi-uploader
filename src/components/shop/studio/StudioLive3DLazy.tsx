"use client";

import dynamic from "next/dynamic";
import type { StudioLive3DProps } from "./StudioLive3D";

const loading = () => <div className="h-full min-h-[120px] w-full animate-pulse rounded-[10px] bg-(--soft)" aria-hidden="true" />;

const ProductLive3D = dynamic<StudioLive3DProps>(() => import("./StudioLive3D").then((m) => m.StudioLive3D), { ssr: false, loading });
/** The cushion comes without the mug, notebook and thermos models, and they without the cushion. */
const PillowLive3D = dynamic<StudioLive3DProps>(() => import("./StudioPillow3D").then((m) => m.StudioPillow3D), { ssr: false, loading });

/** `StudioLive3D` loaded on demand, so three.js stays out of the editor's first load. */
export function StudioLive3DLazy(props: StudioLive3DProps) {
  return props.kind === "pillow" ? <PillowLive3D {...props} /> : <ProductLive3D {...props} />;
}
