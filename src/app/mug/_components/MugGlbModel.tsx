"use client";

import { Component, useEffect, useMemo, type ReactNode, type Ref } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { applyMugCeramicMaterials } from "@/lib/mug/mug3dMaterials";
import { mugLabelGeometry } from "@/lib/mug/mugGeometry";
import { buildGlbMug, mugGlbSource } from "@/lib/mug/mugGlb";
import { MUG_GLB_URL } from "@/lib/mug/mugGlbConfig";
import { MUG_SHAPE_DEFAULTS, parseMugShape, type MugShape } from "@/lib/mug/mugShape";
import { MugModel, type MugModelProps } from "./MugModel";

/**
 * The studio's own mug model (GLB) fitted to the catalog mug's sizes, coloured
 * like `MugModel`, with the same print band. Suspends while the GLB loads;
 * falls back to the lathed `MugModel` if the file lacks a part.
 */
export function MugGlbModel({ labelRef, ...props }: MugModelProps & { /** The print's mesh (the template thumbnails turn it a little). */ labelRef?: Ref<THREE.Mesh> }) {
  const { texture, bodyColorHex, handleColorHex, innerColorHex, rimColorHex, surface, shape, print } = props;
  const { scene } = useGLTF(MUG_GLB_URL);
  const src = useMemo(() => mugGlbSource(scene), [scene]);
  const s: MugShape = useMemo(() => parseMugShape({ ...MUG_SHAPE_DEFAULTS, ...(shape ?? {}) }), [shape]);
  const printW = print?.widthCm;
  const printH = print?.heightCm;

  const mug = useMemo(() => {
    if (!src) return null;
    const built = buildGlbMug(src, s, printW && printH ? { widthCm: printW, heightCm: printH } : null);
    applyMugCeramicMaterials(built.group, { bodyColorHex, handleColorHex, innerColorHex, rimColorHex, surface });
    return built;
  }, [src, s, printW, printH, bodyColorHex, handleColorHex, innerColorHex, rimColorHex, surface]);

  useEffect(
    () => () => {
      mug?.group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    },
    [mug],
  );

  const l = mug?.label ?? null;
  const labelGeom = useMemo(() => (l ? mugLabelGeometry(s, l) : null), [s, l]);
  useEffect(() => () => labelGeom?.dispose(), [labelGeom]);
  const labelMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.25,
        metalness: 0.0,
        map: texture,
        transparent: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    [texture],
  );
  useEffect(() => () => labelMat.dispose(), [labelMat]);

  if (!mug || !l || !labelGeom) return <MugModel {...props} />;
  return (
    <group position={[0, -mug.height / 2, 0]}>
      <primitive object={mug.group} />
      {texture && <mesh ref={labelRef} geometry={labelGeom} material={labelMat} position={[0, l.centerY, 0]} />}
    </group>
  );
}

/**
 * The GLB mug for the live 3D: if its file cannot be loaded (a dropped
 * connection), the mug lathed from its sizes stands there instead of a page
 * error, and the next mount asks for the file again.
 */
export function MugGlbOrLathed(props: MugModelProps) {
  return (
    <GlbGuard fallback={<MugModel {...props} />}>
      <MugGlbModel {...props} />
    </GlbGuard>
  );
}

class GlbGuard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    useGLTF.clear(MUG_GLB_URL);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Start fetching the GLB early (the Studio opens on «Модель» / «Дизайн», long before the 3D shows). */
export function preloadMugGlb(): void {
  useGLTF.preload(MUG_GLB_URL);
}
