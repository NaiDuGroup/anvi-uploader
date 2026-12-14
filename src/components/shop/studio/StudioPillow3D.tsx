"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { isPillowFabric, pillowPrintShare, type PillowFabric } from "@/lib/pillow/pillowFabric";
import { buildPillow, type PillowModel } from "@/lib/pillow/pillowModel";
import { PILLOW_KEY_LIGHT, pillowEnvironment, pillowFrame } from "@/lib/pillow/pillowStage";
import type { StudioDoc } from "@/lib/studio/document";
import { renderPreviewCanvas } from "@/lib/studio/exportClient";
import { mugFacingRotation, nearestAngle } from "@/lib/studio/mugFocus";
import { facingSide } from "@/lib/pillow/pillowFacing";
import { PILLOW_BACK_ID, PILLOW_FRONT_ID } from "@/lib/studio/pillow";
import { browserPreviewMaxSide, PREVIEW_SIDE_LARGE } from "@/lib/studio/previewSize";
import type { StudioRenderAssets } from "@/lib/studio/render";
import type { StudioSurfaceSpec } from "@/lib/studio/surfaces";
import { use3dAvailable } from "@/lib/studio/webgl";
import { StudioFlatProduct } from "./StudioFlatProduct";
import type { StudioLive3DProps } from "./StudioLive3D";
import { use3dContext } from "./use3dContext";

/**
 * The cushion in live 3D (`StudioLive3DLazy` picks it for `pillow`): our own
 * computed shape, the design dyed into the cloth on both sides. A frame is
 * drawn only when something changes; a design texture is redrawn only when the
 * design does. It turns to the side being edited, or the one asked for with
 * the «Față / Spate» buttons.
 */

const LENS = 20;
/** Never quite head on: a little turned it reads as a cushion, not a picture. */
const RESTING_TURN = -0.2;

/** The canvas + texture of one side; null while the document has no such side. */
function useSideTexture(doc: StudioDoc, surfaceId: string, spec: StudioSurfaceSpec, assets: StudioRenderAssets, version: number, side: number) {
  const has: boolean = doc.surfaces.some((s) => s.id === surfaceId);
  const own: StudioSurfaceSpec = useMemo(() => ({ ...spec, id: surfaceId }), [spec, surfaceId]);
  // A picture of another shape needs a texture of its own: the old one keeps its size on the GPU.
  const shape: number = spec.heightMm / spec.widthMm;
  const [gpu, setGpu] = useState<{ canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } | null>(null);
  useEffect(() => {
    if (!has) return;
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- GPU resources live with the effect
    setGpu({ canvas, texture });
    return () => {
      texture.dispose();
      // Free the backing store right away (iOS counts canvas memory until GC).
      canvas.width = 0;
      canvas.height = 0;
      setGpu(null);
    };
  }, [has, side, shape]);
  return { gpu: has ? gpu : null, spec: own, doc, assets, version, side };
}

type SideTexture = ReturnType<typeof useSideTexture>;

/** Uploaded with the next frame (once per design change, never per frame). */
function markRedrawn(texture: THREE.Texture): void {
  texture.needsUpdate = true;
}

/** Redraws a side's texture when the design changes (inside the r3f tree: it can `invalidate`). */
function SideSync({ t, model, which }: { t: SideTexture; model: PillowModel; which: "front" | "back" }) {
  const invalidate = useThree((s) => s.invalidate);
  const { gpu, spec, doc, assets, version, side } = t;
  useEffect(() => {
    if (gpu) {
      renderPreviewCanvas(doc, spec, assets, side, gpu.canvas);
      markRedrawn(gpu.texture);
    }
    model.setPrint(which, gpu?.texture ?? null);
    invalidate();
  }, [gpu, spec, doc, assets, version, side, model, which, invalidate]);
  return null;
}

function Studio() {
  const get = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const { gl, scene } = get();
    const before = { mapping: gl.toneMapping, exposure: gl.toneMappingExposure };
    gl.toneMapping = THREE.NeutralToneMapping;
    gl.toneMappingExposure = 1;
    const room = pillowEnvironment(gl);
    scene.environment = room.texture;
    scene.environmentIntensity = 0.75;
    invalidate();
    return () => {
      scene.environment = null;
      room.dispose();
      gl.toneMapping = before.mapping;
      gl.toneMappingExposure = before.exposure;
    };
  }, [get, invalidate]);
  return <directionalLight position={PILLOW_KEY_LIGHT.position} intensity={PILLOW_KEY_LIGHT.intensity} />;
}

/** The whole cushion in view whatever the proportions of the frame, also while it turns. */
function Fit({ halfWidth, halfHeight }: { halfWidth: number; halfHeight: number }) {
  const get = useThree((s) => s.get);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  useLayoutEffect(() => {
    if (width <= 0 || height <= 0) return;
    const t: number = Math.tan(THREE.MathUtils.degToRad(LENS / 2));
    const away: number = Math.max((halfHeight * 1.14) / t, (halfWidth * 1.14) / (t * (width / height)));
    const up: number = THREE.MathUtils.degToRad(7);
    get().camera.position.set(0, Math.sin(up) * away, Math.cos(up) * away);
    get().invalidate();
  }, [get, width, height, halfWidth, halfHeight]);
  return null;
}

/** The soft shadow on the table: a blurred oval that turns with the cushion (no extra drawing passes). */
function useShadowTexture(): THREE.CanvasTexture {
  const texture = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const x = c.getContext("2d");
    if (x) {
      const g = x.createRadialGradient(64, 64, 6, 64, 64, 64);
      g.addColorStop(0, "rgba(52,44,34,0.55)");
      g.addColorStop(0.45, "rgba(52,44,34,0.26)");
      g.addColorStop(1, "rgba(52,44,34,0)");
      x.fillStyle = g;
      x.fillRect(0, 0, 128, 128);
    }
    return new THREE.CanvasTexture(c);
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

type FacingListener = (side: "front" | "back") => void;

function Turn({ back, openBack, n, onFacing, children }: { back: boolean; openBack: boolean; n: number; onFacing?: FacingListener; children: React.ReactNode }) {
  const group = useRef<THREE.Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const controls = useThree((s) => s.controls) as unknown as { getAzimuthalAngle?: () => number } | null;
  const goal = useRef<number | null>(null);
  const opened = useRef(false);
  const controlsRef = useRef(controls);
  const openBackRef = useRef(openBack);
  const onFacingRef = useRef(onFacing);
  const facing = useRef<"front" | "back" | null>(null);
  useEffect(() => {
    controlsRef.current = controls;
    openBackRef.current = openBack;
    onFacingRef.current = onFacing;
  });
  useEffect(() => {
    const g = group.current;
    if (!g) return;
    // First drawn on the side the customer was looking at before.
    const toBack: boolean = opened.current ? back : openBackRef.current;
    // Asked for a side: whatever it shows at the end is reported afresh.
    facing.current = null;
    const want: number = mugFacingRotation(toBack ? Math.PI : 0, controlsRef.current?.getAzimuthalAngle?.() ?? 0) + RESTING_TURN;
    if (!opened.current) {
      opened.current = true;
      g.rotation.y = want;
    } else goal.current = nearestAngle(g.rotation.y, want);
    invalidate();
  }, [back, n, invalidate]);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    if (goal.current == null) {
      // Turned by hand (or by itself): tell the other side once it clearly faces the viewer.
      const next = facingSide(facing.current, (controlsRef.current?.getAzimuthalAngle?.() ?? 0) - g.rotation.y);
      if (next !== facing.current) {
        facing.current = next;
        onFacingRef.current?.(next);
      }
      return;
    }
    const d: number = goal.current - g.rotation.y;
    if (Math.abs(d) < 0.003) {
      g.rotation.y = goal.current;
      goal.current = null;
      invalidate();
      return;
    }
    g.rotation.y += d * Math.min(1, dt * 5);
    invalidate();
  });
  return <group ref={group}>{children}</group>;
}

function Cushion({ fabric, share, shareH, fine, front, back, showBack, openBack, n, onFacing }: { fabric: PillowFabric; share: number; shareH: number; fine: boolean; front: SideTexture; back: SideTexture; showBack: boolean; openBack: boolean; n: number; onFacing?: FacingListener }) {
  const model: PillowModel = useMemo(() => buildPillow(fabric, share, { fine, shareH }), [fabric, share, shareH, fine]);
  useEffect(() => () => model.dispose(), [model]);
  const frame = useMemo(() => pillowFrame(), []);
  const shadow = useShadowTexture();
  return (
    <>
      <Studio />
      <Fit halfWidth={frame.halfWidth} halfHeight={frame.halfHeight} />
      <SideSync t={front} model={model} which="front" />
      <SideSync t={back} model={model} which="back" />
      <Turn back={showBack} openBack={openBack} n={n} onFacing={onFacing}>
        <primitive object={model.group} />
        <mesh rotation-x={-Math.PI / 2} position={[0, frame.floorY + 0.006, 0]} scale={[frame.halfWidth * 2.5, frame.depth * 4.4, 1]} renderOrder={-1}>
          <planeGeometry />
          <meshBasicMaterial map={shadow} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      </Turn>
    </>
  );
}

export function StudioPillow3D(props: StudioLive3DProps) {
  const context = use3dContext();
  return <Live key={context.round} {...props} watch={context.watch} lost={context.lost} />;
}

function Live({
  kind,
  item,
  spec,
  doc,
  renderAssets,
  version,
  autoRotate = false,
  interactive = true,
  className,
  style,
  onReady,
  viewRequest = null,
  onFacing,
  pageScrolls = true,
  watch,
  lost,
}: StudioLive3DProps & { watch: ReturnType<typeof use3dContext>["watch"]; lost: boolean }) {
  const fabric: PillowFabric = isPillowFabric(item?.fabric) ? item.fabric : "satin";
  const canDraw: boolean = use3dAvailable();
  const [maxSide] = useState<number>(() => browserPreviewMaxSide());
  // The small card over the canvas needs no more than it shows.
  const side: number = interactive ? Math.min(1280, maxSide) : 512;
  const front = useSideTexture(doc, PILLOW_FRONT_ID, spec, renderAssets, version, canDraw ? side : 1);
  const back = useSideTexture(doc, PILLOW_BACK_ID, spec, renderAssets, version, canDraw ? side : 1);
  const showBack: boolean = viewRequest ? viewRequest.u >= 0.5 : spec.id === PILLOW_BACK_ID;
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });
  useEffect(() => onReadyRef.current?.(), []);

  const shownSpec: StudioSurfaceSpec = { ...spec, id: showBack ? PILLOW_BACK_ID : PILLOW_FRONT_ID };
  const flat = (
    <StudioFlatProduct kind={kind} item={item} spec={shownSpec} doc={doc} renderAssets={renderAssets} version={version} productColor={typeof item?.bodyColorHex === "string" ? item.bodyColorHex : "#ffffff"} magic={null} note={interactive} />
  );
  if (!canDraw) {
    return (
      <div className={`relative overflow-hidden ${className ?? ""}`} style={{ minHeight: 120, ...style }}>
        {flat}
      </div>
    );
  }
  return (
    <div
      ref={watch}
      className={`relative overflow-hidden ${interactive && pageScrolls ? "touch-pan-y! [&_*]:touch-pan-y!" : ""} ${className ?? ""}`}
      data-studio-3d-scroll={interactive && pageScrolls ? "page" : undefined}
      data-studio-pillow-3d={fabric}
      style={{ minHeight: 120, background: "radial-gradient(ellipse at 50% 40%, #f7f5f1 0%, #e6e3dd 100%)", ...style }}
    >
      <Canvas
        frameloop="demand"
        dpr={[1, 1.75]}
        camera={{ position: [0, 1, 10], fov: LENS }}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
        style={{ touchAction: interactive ? "none" : "auto", pointerEvents: interactive ? "auto" : "none", position: "absolute", inset: 0 }}
      >
        <Cushion
          fabric={fabric}
          share={pillowPrintShare(fabric, spec.widthMm / 10)}
          shareH={pillowPrintShare(fabric, spec.heightMm / 10)}
          fine={maxSide >= PREVIEW_SIDE_LARGE && interactive}
          front={front}
          back={back}
          showBack={showBack}
          openBack={viewRequest?.openBack ?? showBack}
          onFacing={interactive ? onFacing : undefined}
          n={viewRequest?.n ?? 0}
        />
        <OrbitControls
          makeDefault
          enabled={interactive}
          enableZoom={false}
          enablePan={false}
          minPolarAngle={Math.PI / 3}
          maxPolarAngle={Math.PI / 2 + 0.06}
          autoRotate={autoRotate}
          autoRotateSpeed={2.4}
          enableDamping
          dampingFactor={0.08}
        />
      </Canvas>
      {lost ? flat : null}
    </div>
  );
}
