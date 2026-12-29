"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { MUG_UNIT_PER_CM, mugFrameHalfExtents, mugStage } from "@/lib/mug/mugGeometry";
import { glbMugFrameHalfExtents, mugHasCork, mugUsesGlb } from "@/lib/mug/mugGlb";
import type { MugShape } from "@/lib/mug/mugShape";
import { MUG_CAMERA_DIRECTION, MUG_CAMERA_FOV, MugCameraFit } from "./MugStudioEnvironment";
import { ProductStudio } from "./ProductStudio";

/**
 * A light that stays with the viewer, a little up and to the left: the side one
 * looks at is lit the same after any turn (a fixed lamp left a white body grey on one side).
 */
export function CameraLight({ intensity }: { intensity: number }) {
  const ref = useRef<THREE.DirectionalLight>(null);
  useFrame(({ camera }) => {
    const l = ref.current;
    if (!l) return;
    l.position.set(-0.18, 0.25, 0).multiplyScalar(camera.position.length()).applyQuaternion(camera.quaternion).add(camera.position);
  });
  return <directionalLight ref={ref} intensity={intensity} />;
}

/**
 * Light, table shadow and camera around a customer mug: the live 3D
 * («Оформление», «Проверка») and the template thumbnails of «Дизайн» stand on
 * the same stage, so the steps look alike.
 */
export function MugStage({ shape, fill }: { shape: MugShape; /** Share of the picture height the mug fills; omitted: the roomy fit for any turn. */ fill?: number }) {
  const glb: boolean = mugUsesGlb(shape);
  const frame = useMemo(() => (glb ? glbMugFrameHalfExtents(shape) : mugFrameHalfExtents(shape)), [shape, glb]);
  const stage = useMemo(() => mugStage(shape), [shape]);
  // As seen from the camera the mug is its wall plus the rim and foot ovals: that fills `fill` of the box height.
  const elevation: number = Math.atan2(MUG_CAMERA_DIRECTION[1], MUG_CAMERA_DIRECTION[2]);
  const radius: number = (Math.max(shape.topDiameterCm, shape.bottomDiameterCm) / 2) * MUG_UNIT_PER_CM;
  const seenHalfHeight: number | undefined =
    fill ? (((shape.bodyHeightCm * MUG_UNIT_PER_CM) / 2) * Math.cos(elevation) + radius * Math.sin(elevation)) / fill : undefined;
  return (
    <>
      <ProductStudio floorY={stage.floorY} shadowScale={stage.shadowScale} shadowFar={stage.shadowFar} />
      {/* A soft light from the viewer: white glaze reads white, not light grey, on the side one looks at. */}
      {glb || mugHasCork(shape) ? <CameraLight intensity={1.1} /> : null}
      <MugCameraFit direction={MUG_CAMERA_DIRECTION} halfHeight={frame.halfHeight} halfWidth={frame.halfWidth} fovDeg={MUG_CAMERA_FOV} seenHalfHeight={seenHalfHeight} />
    </>
  );
}
