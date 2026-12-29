"use client";

import { useEffect, useMemo, type Ref } from "react";
import * as THREE from "three";
import { applyMugCeramicMaterials } from "@/lib/mug/mug3dMaterials";
import { buildMug, mugLabelGeometry, type MugPrintArea } from "@/lib/mug/mugGeometry";
import { MUG_SHAPE_DEFAULTS, parseMugShape, type MugShape } from "@/lib/mug/mugShape";
import type { MugSurface } from "@/lib/mug/mugSurface";

export type MugModelProps = {
  /** Design wrapped around the body; null = bare mug. */
  texture: THREE.Texture | null;
  bodyColorHex: string;
  handleColorHex: string;
  innerColorHex: string;
  rimColorHex: string;
  surface?: Partial<MugSurface> | null;
  shape?: Partial<MugShape> | null;
  /** Physical print size; omitted = legacy 300° wrap. */
  print?: MugPrintArea | null;
};

/** One mug built from its sizes, coloured, with the design wrapped on the front. */
export function MugModel({
  texture,
  bodyColorHex,
  handleColorHex,
  innerColorHex,
  rimColorHex,
  surface,
  shape,
  print,
  labelRef,
}: MugModelProps & { /** The print's mesh (the template thumbnails turn it a little). */ labelRef?: Ref<THREE.Mesh> }) {
  const s: MugShape = useMemo(() => parseMugShape({ ...MUG_SHAPE_DEFAULTS, ...(shape ?? {}) }), [shape]);
  const printW = print?.widthCm;
  const printH = print?.heightCm;

  const mug = useMemo(() => {
    const built = buildMug(s, printW && printH ? { widthCm: printW, heightCm: printH } : null);
    applyMugCeramicMaterials(built.group, {
      bodyColorHex,
      handleColorHex,
      innerColorHex,
      rimColorHex,
      surface,
    });
    return built;
  }, [s, printW, printH, bodyColorHex, handleColorHex, innerColorHex, rimColorHex, surface]);

  useEffect(
    () => () => {
      mug.group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    },
    [mug],
  );

  const l = mug.label;
  // Band hugs the rounded foot edge and lip at its very ends; UVs (print mapping) are the plain cylinder's.
  const labelGeom = useMemo(() => mugLabelGeometry(s, l), [s, l]);
  useEffect(() => () => labelGeom.dispose(), [labelGeom]);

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

  return (
    <group position={[0, -mug.height / 2, 0]}>
      <primitive object={mug.group} />
      {/* No design yet (e.g. admin catalog preview): show the bare mug, not a blank white wrap. */}
      {texture && <mesh ref={labelRef} geometry={labelGeom} material={labelMat} position={[0, l.centerY, 0]} />}
    </group>
  );
}
