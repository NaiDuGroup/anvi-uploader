"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { THERMOS } from "@/lib/thermos/thermosShape";
import { MUG_UNIT_PER_CM } from "@/lib/mug/mugGeometry";
import type { ThermosLayout } from "@/lib/thermos/thermosPrint";
import { buildThermos, thermosLabelGeometry, thermosLabelPlacement, type ThermosPrint } from "@/lib/thermos/thermosGeometry";

/** The thermos in a colour with the design on its front, centred on its own middle. `print`: the area as it stands on it. */
export function ThermosModel({ texture, bodyHex, metallic, print, layout }: { texture: THREE.Texture; bodyHex: string; metallic: boolean; print: ThermosPrint; layout: ThermosLayout }) {
  const group = useMemo(() => buildThermos({ bodyHex, metallic }), [bodyHex, metallic]);
  useEffect(
    () => () => {
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      });
    },
    [group],
  );
  const label = useMemo(() => thermosLabelPlacement({ widthCm: print.widthCm, heightCm: print.heightCm }), [print.widthCm, print.heightCm]);
  const labelGeom = useMemo(() => thermosLabelGeometry(label, layout), [label, layout]);
  useEffect(() => () => labelGeom.dispose(), [labelGeom]);
  const labelMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0, map: texture, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }),
    [texture],
  );
  useEffect(() => () => labelMat.dispose(), [labelMat]);
  return (
    <group position={[0, (-THERMOS.heightCm / 2) * MUG_UNIT_PER_CM, 0]}>
      <primitive object={group} />
      <mesh geometry={labelGeom} material={labelMat} position={[0, label.centerY, 0]} />
    </group>
  );
}
