"use client";

import { Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { MugGlbModel } from "@/app/mug/_components/MugGlbModel";
import { MugModel } from "@/app/mug/_components/MugModel";
import { colorsFromProduct, type MugProductOption } from "@/app/mug/_components/MugProductPicker";
import {
  MUG_CAMERA_DIRECTION,
  MUG_CAMERA_FOV,
  MUG_ORBIT_MAX_POLAR,
  MUG_ORBIT_MIN_POLAR,
  MugCameraFit,
} from "@/app/mug/_components/MugStudioEnvironment";
import { ProductStudio } from "@/app/mug/_components/ProductStudio";
import { NOTEBOOK_CAMERA_DIRECTION, NOTEBOOK_CAMERA_FOV } from "@/app/notebook/_components/Notebook3DPreview";
import { NotebookModel, notebookFrameExtents, useNotebookLook } from "@/app/notebook/_components/NotebookModel";
import { colorsFromNotebookProduct, type NotebookProductOption } from "@/app/notebook/_components/NotebookProductPicker";
import { MUG_UNIT_PER_CM, handleReachCm, mugFrameHalfExtents, mugLabelPlacement, mugStage } from "@/lib/mug/mugGeometry";
import { glbHandleReachCm, glbMugFrameHalfExtents, mugUsesGlb } from "@/lib/mug/mugGlb";
import { MUG_SHAPE_DEFAULTS, parseMugShape } from "@/lib/mug/mugShape";
import { findLayer, type StudioDoc, type StudioKind } from "@/lib/studio/document";
import { renderPreviewCanvas } from "@/lib/studio/exportClient";
import { mugFacingRotation, mugHandlePeekAngle, mugLayerTheta, mugThetaWithHandle, nearestAngle } from "@/lib/studio/mugFocus";
import { MAGIC_COLD_HEX, mugOpeningU, mugThetaOfU } from "@/lib/studio/mugViews";
import { browserPreviewMaxSide } from "@/lib/studio/previewSize";
import type { StudioRenderAssets } from "@/lib/studio/render";
import { use3dAvailable } from "@/lib/studio/webgl";
import type { StudioSurfaceSpec } from "@/lib/studio/surfaces";
import { thermosFrameHalfExtents, thermosRangeOffset, thermosStage, type ThermosRange, type ThermosView } from "@/lib/thermos/thermosGeometry";
import { thermosContentRange, thermosLayoutOf } from "@/lib/thermos/thermosPrint";
import { THERMOS_RADIUS_CM, thermosLook } from "@/lib/thermos/thermosShape";
import type { StudioCatalogItem } from "./StudioApp";
import { StudioFlatProduct } from "./StudioFlatProduct";
import { ThermosModel } from "./ThermosModel";
import { use3dContext } from "./use3dContext";

/**
 * Live 3D preview of the Studio design on the real product model (the
 * catalog mug / notebook built from its sizes, no GLB). Performance:
 * `frameloop="demand"` — a frame is drawn only when the design changes, the
 * mug turns or the user drags; the design texture is a small canvas
 * (1024–1536 px, iPhone canvas limits) redrawn and uploaded only when
 * `version` changes, never per frame. The pen has no 3D model: a flat view.
 */
export interface StudioLive3DProps {
  kind: StudioKind;
  item: StudioCatalogItem | null;
  spec: StudioSurfaceSpec;
  doc: StudioDoc;
  renderAssets: StudioRenderAssets;
  version: number;
  focusLayerId?: string | null;
  /** Colour of the chosen product variant (wins over the catalog item's body colour: the pen strip). */
  productColor?: string | null;
  autoRotate?: boolean;
  interactive?: boolean;
  className?: string;
  style?: CSSProperties;
  onReady?: () => void;
  /** Mug: turn to this wrap position (0 = left edge … 1 = right edge); a new `n` turns again (view buttons). */
  viewRequest?: { u: number; n: number; openBack?: boolean } | null;
  /** Cushion: the side now facing the viewer, told when it changes (turned by hand), not per frame. */
  onFacing?: (side: "front" | "back") => void;
  /** Magic mug: black when cold, the print when hot (null: an ordinary mug). */
  magic?: "cold" | "hot" | null;
  /**
   * Phones: a vertical swipe over the 3D scrolls the page and a horizontal one turns the product. `false` where
   * nothing scrolls (the full-screen preview): there a vertical swipe tilts it.
   */
  pageScrolls?: boolean;
  /** Thermos: standing (default), close to an upright design, or lying lid to the left. */
  thermosView?: ThermosView;
  /**
   * Mug: share of the box height the mug fills (0.8 on «Оформление», 0.72 on «Проверка»); omitted: the
   * roomy fit that keeps the whole mug in view at any turn and box shape.
   */
  mugFill?: number;
  /** Mug: the wrap point (0 = left edge … 1 = right edge) it opens turned to; default the main photo. */
  openingU?: number;
}

/** How far the handle shows past the body (cm) when the mug fills the box (`mugFill`). */
const MUG_CLOSE_HANDLE_PEEK_CM = 1.6;

/** Texture canvas size for the print area at this long side. */
function textureSize(spec: StudioSurfaceSpec, maxSide: number): { w: number; h: number } {
  const k: number = maxSide / Math.max(spec.widthMm, spec.heightMm);
  return { w: Math.max(1, Math.round(spec.widthMm * k)), h: Math.max(1, Math.round(spec.heightMm * k)) };
}

/** Upload the redrawn canvas on the next frame (once per design change, never per frame). */
function markUploaded(tex: THREE.Texture): void {
  tex.needsUpdate = true;
}

/** Keeps the texture canvas in step with the design (inside the r3f tree: it can `invalidate`). */
function TextureSync({
  canvas,
  texture,
  doc,
  spec,
  renderAssets,
  version,
  maxSide,
  onReady,
  cold = false,
}: {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  doc: StudioDoc;
  spec: StudioSurfaceSpec;
  renderAssets: StudioRenderAssets;
  version: number;
  maxSide: number;
  onReady?: () => void;
  cold?: boolean;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const ready = useRef(false);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });
  useEffect(() => {
    renderPreviewCanvas(doc, spec, renderAssets, maxSide, canvas);
    if (cold) {
      // A cold magic mug: the coating hides the print.
      // Nothing is drawn over the body, so its own finish shows (the glitter of CTMS-320).
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    }
    markUploaded(texture);
    invalidate();
    if (!ready.current) {
      ready.current = true;
      onReadyRef.current?.();
    }
  }, [canvas, texture, doc, spec, renderAssets, version, maxSide, invalidate, cold]);
  return null;
}

/**
 * The mug, turned with damping so the edited part of the wrap (or the part a
 * view button asks for) faces the camera. It opens turned to `opening` (the
 * main photo) at once, without a spin.
 */
function FocusSpin({
  target,
  view,
  opening,
  children,
}: {
  target: number | null;
  view: { theta: number; n: number } | null;
  opening: number | null;
  children: React.ReactNode;
}) {
  const group = useRef<THREE.Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const controls = useThree((s) => s.controls) as unknown as { getAzimuthalAngle?: () => number } | null;
  const goal = useRef<number | null>(null);
  const opened = useRef(false);
  const turnTo = (theta: number, now: boolean) => {
    const g = group.current;
    const azimuth: number = controls?.getAzimuthalAngle?.() ?? 0;
    const want: number = mugFacingRotation(theta, azimuth);
    if (now && g) {
      g.rotation.y = want;
      goal.current = null;
    } else goal.current = g ? nearestAngle(g.rotation.y, want) : want;
    invalidate();
  };
  const turnRef = useRef(turnTo);
  useEffect(() => {
    turnRef.current = turnTo;
  });
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (target == null && opening != null) turnRef.current(opening, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the mug first shows
  }, []);
  useEffect(() => {
    if (target != null) turnRef.current(target, false);
  }, [target, controls]);
  const viewN: number | null = view?.n ?? null;
  const viewTheta: number | null = view?.theta ?? null;
  useEffect(() => {
    if (viewN != null && viewTheta != null) turnRef.current(viewTheta, false);
  }, [viewN, viewTheta]);
  useFrame((_, dt) => {
    const g = group.current;
    if (!g || goal.current == null) return;
    const d: number = goal.current - g.rotation.y;
    if (Math.abs(d) < 0.002) {
      g.rotation.y = goal.current;
      goal.current = null;
      return;
    }
    g.rotation.y += d * Math.min(1, dt * 6);
    invalidate();
  });
  return <group ref={group}>{children}</group>;
}

function MugScene({
  item,
  texture,
  focusTheta,
  view,
  opening,
  magic,
  fill,
}: {
  item: StudioCatalogItem | null;
  texture: THREE.CanvasTexture;
  focusTheta: number | null;
  view: { theta: number; n: number } | null;
  opening: number | null;
  magic: "cold" | "hot" | null;
  fill?: number;
}) {
  const base = colorsFromProduct((item ?? undefined) as MugProductOption | undefined);
  // Magic mug: the coating is black when cold and turns clear (white ceramic) when hot; the handle stays black.
  // Inside and rim are white ceramic (coated outside only) unless the item gives them.
  const own = (item ?? {}) as { innerColorHex?: unknown; rimColorHex?: unknown };
  const c = magic
    ? {
        ...base,
        // The glitter is in the coating: hot, the body is plain white ceramic.
        ...(magic === "hot" && base.surface?.finish === "glitter" ? { surface: { ...base.surface, finish: "glossy" as const } } : {}),
        bodyColorHex: magic === "cold" ? MAGIC_COLD_HEX : "#ffffff",
        handleColorHex: MAGIC_COLD_HEX,
        innerColorHex: typeof own.innerColorHex === "string" && own.innerColorHex ? base.innerColorHex : "#ffffff",
        rimColorHex: typeof own.rimColorHex === "string" && own.rimColorHex ? base.rimColorHex : typeof own.innerColorHex === "string" && own.innerColorHex ? base.innerColorHex : "#ffffff",
      }
    : base;
  const shape = useMemo(() => parseMugShape({ ...MUG_SHAPE_DEFAULTS, ...(c.shape ?? {}) }), [c.shape]);
  const glb: boolean = mugUsesGlb(shape);
  const frame = useMemo(() => (glb ? glbMugFrameHalfExtents(shape) : mugFrameHalfExtents(shape)), [shape, glb]);
  const stage = useMemo(() => mugStage(shape), [shape]);
  // As seen from the camera the mug is its wall plus the rim and foot ovals: that fills `fill` of the box height.
  const elevation: number = Math.atan2(MUG_CAMERA_DIRECTION[1], MUG_CAMERA_DIRECTION[2]);
  const radius: number = (Math.max(shape.topDiameterCm, shape.bottomDiameterCm) / 2) * MUG_UNIT_PER_CM;
  const seenHalfHeight: number | undefined =
    fill ? (((shape.bodyHeightCm * MUG_UNIT_PER_CM) / 2) * Math.cos(elevation) + radius * Math.sin(elevation)) / fill : undefined;
  const Model = glb ? MugGlbModel : MugModel;
  return (
    <>
      <ProductStudio floorY={stage.floorY} shadowScale={stage.shadowScale} shadowFar={stage.shadowFar} />
      {/* A soft light from the viewer: white glaze reads white, not light grey, on the side one looks at. */}
      {glb ? <CameraLight intensity={1.1} /> : null}
      <MugCameraFit direction={MUG_CAMERA_DIRECTION} halfHeight={frame.halfHeight} halfWidth={frame.halfWidth} fovDeg={MUG_CAMERA_FOV} seenHalfHeight={seenHalfHeight} />
      <Suspense fallback={null}>
        <FocusSpin target={focusTheta} view={view} opening={opening}>
          <Model
            texture={texture}
            bodyColorHex={c.bodyColorHex}
            handleColorHex={c.handleColorHex}
            innerColorHex={c.innerColorHex}
            rimColorHex={c.rimColorHex}
            surface={c.surface}
            shape={c.shape}
            print={c.print}
          />
        </FocusSpin>
      </Suspense>
    </>
  );
}

/** From above enough to read the lid display; a longer lens than the mugs', or the tall body would look tapered. */
const THERMOS_CAMERA_ELEVATION_DEG = 21;
const THERMOS_CAMERA_FOV = 16;
const thermosCameraDirection = (elevationDeg: number): [number, number, number] => [0, Math.sin(THREE.MathUtils.degToRad(elevationDeg)), Math.cos(THREE.MathUtils.degToRad(elevationDeg))];
const THERMOS_CAMERA_DIRECTION = thermosCameraDirection(THERMOS_CAMERA_ELEVATION_DEG);
/** Close to the design almost straight on: from above, the near wall would look like a cone. */
const THERMOS_CLOSE_ELEVATION_DEG = 6;
const THERMOS_CLOSE_DIRECTION = thermosCameraDirection(THERMOS_CLOSE_ELEVATION_DEG);

/**
 * A light that stays with the viewer, a little up and to the left: the side one
 * looks at is lit the same after any turn (a fixed lamp left a white body grey on one side).
 */
function CameraLight({ intensity }: { intensity: number }) {
  const ref = useRef<THREE.DirectionalLight>(null);
  useFrame(({ camera }) => {
    const l = ref.current;
    if (!l) return;
    l.position.set(-0.18, 0.25, 0).multiplyScalar(camera.position.length()).applyQuaternion(camera.quaternion).add(camera.position);
  });
  return <directionalLight ref={ref} intensity={intensity} />;
}

function ThermosScene({
  item,
  spec,
  texture,
  focusTheta,
  view,
  thermosView,
  range,
}: {
  item: StudioCatalogItem | null;
  spec: StudioSurfaceSpec;
  texture: THREE.CanvasTexture;
  focusTheta: number | null;
  view: { theta: number; n: number } | null;
  thermosView: ThermosView;
  range: ThermosRange | null;
}) {
  const look = thermosLook(item);
  const layout = thermosLayoutOf(spec);
  const lying: boolean = thermosView === "lying";
  // The area as it stands on the thermos: narrow and tall whichever way the design runs.
  const print = { widthCm: Math.min(spec.widthMm, spec.heightMm) / 10, heightCm: Math.max(spec.widthMm, spec.heightMm) / 10 };
  const frame = thermosFrameHalfExtents(thermosView, range);
  const stage = thermosStage(lying);
  // Close up: the design on the front wall, not the middle of the thermos, sits in the middle of the view (seen from above).
  const lift: number = thermosView === "close" ? thermosRangeOffset(print, range) + THERMOS_RADIUS_CM * MUG_UNIT_PER_CM * Math.tan(THREE.MathUtils.degToRad(THERMOS_CLOSE_ELEVATION_DEG)) : 0;
  return (
    <>
      {/* The studio has little light from the front: a straight wall this tall would stay dull, gold brown. */}
      <CameraLight intensity={look.metallic ? 1.9 : 1.15} />
      <ambientLight intensity={0.22} />
      <ProductStudio floorY={stage.floorY + lift} shadowScale={stage.shadowScale} shadowFar={stage.shadowFar} />
      <MugCameraFit direction={thermosView === "close" ? THERMOS_CLOSE_DIRECTION : THERMOS_CAMERA_DIRECTION} halfHeight={frame.halfHeight} halfWidth={frame.halfWidth} fovDeg={THERMOS_CAMERA_FOV} />
      {lying ? (
        // On its side, lid to the left, the print rolled up to the camera: what runs along it reads as a line.
        <group rotation={[-THREE.MathUtils.degToRad(THERMOS_CAMERA_ELEVATION_DEG), 0, Math.PI / 2]}>
          <ThermosModel texture={texture} bodyHex={look.bodyHex} metallic={look.metallic} print={print} layout={layout} />
        </group>
      ) : (
        <FocusSpin target={focusTheta} view={view} opening={0}>
          <group position={[0, lift, 0]}>
            <ThermosModel texture={texture} bodyHex={look.bodyHex} metallic={look.metallic} print={print} layout={layout} />
          </group>
        </FocusSpin>
      )}
    </>
  );
}

function NotebookScene({ item, texture }: { item: StudioCatalogItem | null; texture: THREE.CanvasTexture }) {
  const c = colorsFromNotebookProduct((item ?? undefined) as NotebookProductOption | undefined);
  const look = useNotebookLook(c.look);
  const frame = useMemo(() => notebookFrameExtents(look), [look]);
  return (
    <>
      <ProductStudio floorY={frame.floorY} shadowScale={frame.shadowScale} shadowFar={frame.shadowFar} shadowOpacity={0.4} />
      <MugCameraFit direction={NOTEBOOK_CAMERA_DIRECTION} halfHeight={frame.halfHeight} halfWidth={frame.halfWidth} fovDeg={NOTEBOOK_CAMERA_FOV} />
      <Suspense fallback={null}>
        <NotebookModel
          texture={texture}
          coverColorHex={c.coverColorHex}
          strapColorHex={c.strapColorHex}
          bookmarkColorHex={c.bookmarkColorHex}
          look={look}
          print={c.print}
        />
      </Suspense>
    </>
  );
}

/** Flat view (the pen, or a product without a 3D model): the design on a light product-coloured strip. */
function FlatPreview({
  kind,
  doc,
  spec,
  renderAssets,
  version,
  productColor,
  className,
  style,
  onReady,
  cold = false,
}: {
  kind: StudioKind;
  doc: StudioDoc;
  spec: StudioSurfaceSpec;
  renderAssets: StudioRenderAssets;
  version: number;
  productColor: string;
  className?: string;
  style?: CSSProperties;
  onReady?: () => void;
  cold?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ready = useRef(false);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onReadyRef.current = onReady;
  });
  useEffect(() => {
    if (!ref.current) return;
    renderPreviewCanvas(doc, spec, renderAssets, 900, ref.current);
    if (cold) {
      const ctx = ref.current.getContext("2d");
      if (ctx) {
        ctx.fillStyle = MAGIC_COLD_HEX;
        ctx.fillRect(0, 0, ref.current.width, ref.current.height);
      }
    }
    if (!ready.current) {
      ready.current = true;
      onReadyRef.current?.();
    }
  }, [doc, spec, renderAssets, version, cold]);
  const pen: boolean = kind === "pen";
  return (
    <div className={`flex items-center justify-center overflow-hidden ${className ?? ""}`} style={{ minHeight: 120, ...style }}>
      <div
        className={pen ? "flex items-center rounded-full px-[6%] py-[3%] shadow-[0_8px_20px_rgba(20,33,61,0.18)]" : "shadow-[0_8px_20px_rgba(20,33,61,0.15)]"}
        style={{
          background: pen ? `linear-gradient(180deg, #ffffff 0%, ${productColor} 35%, ${productColor} 65%, rgba(20,33,61,0.25) 100%)` : productColor,
          width: pen ? "86%" : "auto",
          maxWidth: "100%",
        }}
      >
        <canvas ref={ref} className="block h-auto w-full" style={{ maxHeight: pen ? 140 : 360 }} />
      </div>
    </div>
  );
}

export function StudioLive3D(props: StudioLive3DProps) {
  const context = use3dContext();
  return <Live3D key={context.round} {...props} watch={context.watch} lost={context.lost} />;
}

function Live3D({
  kind,
  item,
  spec,
  doc,
  renderAssets,
  version,
  focusLayerId,
  productColor: variantColor,
  autoRotate = false,
  interactive = true,
  className,
  style,
  onReady,
  viewRequest = null,
  magic = null,
  thermosView = "front",
  pageScrolls = true,
  mugFill,
  openingU: openingAsked,
  watch,
  lost,
}: StudioLive3DProps & { watch: ReturnType<typeof use3dContext>["watch"]; lost: boolean }) {
  const thermos: boolean = kind === "thermos";
  const round: boolean = kind === "mug" || thermos;
  const has3d: boolean = kind !== "pen" && item?.has3dPreview !== false;
  const canDraw: boolean = use3dAvailable();
  const [maxSide] = useState<number>(() => browserPreviewMaxSide());
  const size = textureSize(spec, maxSide);
  const docRef = useRef(doc);
  const specRef = useRef(spec);
  const assetsRef = useRef(renderAssets);
  useEffect(() => {
    docRef.current = doc;
    specRef.current = spec;
    assetsRef.current = renderAssets;
  });
  // One canvas + one texture per texture size (a new size needs a new GPU texture).
  // Created in an effect, not memoized: React (dev Strict Mode, remounts) runs the
  // cleanup and the effect again, and the r3f tree inside <Canvas> is a separate
  // root that does not replay its own effects — a memoized canvas zeroed by the
  // cleanup stayed 0×0 (black mug) until the next design change.
  const [gpu, setGpu] = useState<{ canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } | null>(null);
  useEffect(() => {
    const c = document.createElement("canvas");
    c.width = size.w;
    c.height = size.h;
    renderPreviewCanvas(docRef.current, specRef.current, assetsRef.current, maxSide, c);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- GPU resources live with the effect
    setGpu({ canvas: c, texture: tex });
    return () => {
      tex.dispose();
      // Free the backing store right away (iOS counts canvas memory until GC).
      c.width = 0;
      c.height = 0;
    };
  }, [size.w, size.h, maxSide]);
  const canvas: HTMLCanvasElement | null = gpu?.canvas ?? null;
  const texture: THREE.CanvasTexture | null = gpu?.texture ?? null;

  // Print placement on the 3D mug (θ of the wrap's left edge and its arc).
  const placement = useMemo(() => {
    if (kind !== "mug") return null;
    const c = colorsFromProduct((item ?? undefined) as MugProductOption | undefined);
    const shape = parseMugShape({ ...MUG_SHAPE_DEFAULTS, ...(c.shape ?? {}) });
    const radiusCm: number = Math.max(shape.topDiameterCm, shape.bottomDiameterCm) / 2;
    // The «Față» view and the opening turn just enough for the handle to show beside the body.
    const reach: number = mugUsesGlb(shape) ? glbHandleReachCm(shape) : handleReachCm(shape);
    // Close up (the picture box of «Оформление») the handle shows clearly beside the body, as on the drawing.
    return { ...mugLabelPlacement(shape, c.print), handlePeek: mugHandlePeekAngle(radiusCm, reach, mugFill ? MUG_CLOSE_HANDLE_PEEK_CM : undefined) };
  }, [kind, item, mugFill]);

  // Where the mug should turn: the focused layer's centre on the wrap.
  const focusTheta: number | null = useMemo(() => {
    const layer = findLayer(doc, focusLayerId);
    if (!layer) return null;
    // The thermos is printed on its front only.
    if (kind === "thermos") return 0;
    if (!placement) return null;
    const surface = doc.surfaces.find((s) => s.layers.some((l) => l.id === layer.id)) ?? doc.surfaces[0]!;
    return mugLayerTheta(layer, surface, placement.thetaStart, placement.thetaLength);
  }, [kind, placement, doc, focusLayerId]);
  // Where it opens: the main photo (largest one), else the front.
  const [openingU] = useState<number>(() => openingAsked ?? mugOpeningU(doc, spec));
  const opening: number | null = placement ? mugThetaWithHandle(mugThetaOfU(openingU, placement.thetaStart, placement.thetaLength), placement.handlePeek) : null;
  const view = useMemo(
    () =>
      kind === "thermos" && viewRequest
        ? { theta: 0, n: viewRequest.n }
        : placement && viewRequest
        ? { theta: mugThetaWithHandle(mugThetaOfU(viewRequest.u, placement.thetaStart, placement.thetaLength), placement.handlePeek), n: viewRequest.n }
        : null,
    [kind, placement, viewRequest],
  );

  // Close-up of the thermos: where its design is (in steps of 1 cm: typing does not shake the camera).
  const rangeMm = thermos ? thermosContentRange(doc.surfaces[0]!) : null;
  const rangeFrom: number | null = rangeMm ? Math.floor(rangeMm.from / 10) : null;
  const rangeTo: number | null = rangeMm ? Math.ceil(rangeMm.to / 10) : null;
  const thermosRange: ThermosRange | null = rangeFrom != null && rangeTo != null ? { fromCm: rangeFrom, toCm: rangeTo } : null;

  const productColor: string =
    (magic ? (magic === "cold" ? MAGIC_COLD_HEX : "#ffffff") : null) ??
    variantColor ??
    (typeof item?.bodyColorHex === "string" ? item.bodyColorHex : null) ??
    (typeof item?.coverColorHex === "string" ? item.coverColorHex : null) ??
    "#f3f5f8";

  // The drawn mug in place of the 3D faces the same wrap point the 3D would (the view asked for, else the opening asked for).
  const flatU: number | undefined = kind === "mug" ? (viewRequest?.u ?? openingAsked) : undefined;
  const flat = (
    <StudioFlatProduct
      kind={kind}
      item={item}
      spec={spec}
      doc={doc}
      renderAssets={renderAssets}
      version={version}
      productColor={productColor}
      magic={magic}
      onReady={onReady}
      note={interactive}
      centerMm={flatU != null ? flatU * spec.widthMm : undefined}
    />
  );
  if (has3d && !canDraw) {
    return (
      <div className={`relative overflow-hidden ${className ?? ""}`} style={{ minHeight: 120, ...style }}>
        {flat}
      </div>
    );
  }
  if (has3d && (!canvas || !texture)) {
    return <div className={className} style={{ minHeight: 120, background: "radial-gradient(ellipse at 50% 40%, #ffffff 0%, #eef1f5 100%)", ...style }} aria-busy="true" />;
  }
  if (!has3d || !canvas || !texture) {
    return (
      <FlatPreview
        kind={kind}
        doc={doc}
        spec={spec}
        renderAssets={renderAssets}
        version={version}
        productColor={productColor}
        className={className}
        style={style}
        onReady={onReady}
        cold={magic === "cold"}
      />
    );
  }

  return (
    <div
      ref={watch}
      // OrbitControls writes `touch-action: none` on its element, which would trap the page's scroll: the rule wins over it.
      className={`relative overflow-hidden ${interactive && pageScrolls ? "touch-pan-y! [&_*]:touch-pan-y!" : ""} ${className ?? ""}`}
      data-studio-3d-scroll={interactive && pageScrolls ? "page" : undefined}
      style={{ minHeight: 120, background: "radial-gradient(ellipse at 50% 40%, #ffffff 0%, #eef1f5 100%)", ...style }}
    >
      <Canvas
        frameloop="demand"
        dpr={[1, 1.5]}
        camera={{ position: thermos ? THERMOS_CAMERA_DIRECTION : kind === "mug" ? MUG_CAMERA_DIRECTION : NOTEBOOK_CAMERA_DIRECTION, fov: thermos ? THERMOS_CAMERA_FOV : round ? MUG_CAMERA_FOV : NOTEBOOK_CAMERA_FOV }}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
        style={{ touchAction: interactive ? "none" : "auto", pointerEvents: interactive ? "auto" : "none", position: "absolute", inset: 0 }}
      >
        <TextureSync canvas={canvas} texture={texture} doc={doc} spec={spec} renderAssets={renderAssets} version={version} maxSide={maxSide} onReady={onReady} cold={magic === "cold"} />
        {thermos ? (
          <ThermosScene item={item} spec={spec} texture={texture} focusTheta={focusTheta} view={view} thermosView={thermosView} range={thermosRange} />
        ) : kind === "mug" ? (
          <MugScene item={item} texture={texture} focusTheta={focusTheta} view={view} opening={opening} magic={magic} fill={mugFill} />
        ) : (
          <NotebookScene item={item} texture={texture} />
        )}
        <OrbitControls
          // A lying thermos is only looked at a little from the left or right, never end on.
          key={thermosView === "lying" ? "lying" : "standing"}
          {...(thermosView === "lying" ? { minAzimuthAngle: -0.6, maxAzimuthAngle: 0.6 } : {})}
          makeDefault
          enabled={interactive}
          enableZoom={false}
          enablePan={false}
          minPolarAngle={round ? MUG_ORBIT_MIN_POLAR : Math.PI / 12}
          maxPolarAngle={round ? MUG_ORBIT_MAX_POLAR : Math.PI - Math.PI / 12}
          autoRotate={autoRotate}
          autoRotateSpeed={1.5}
          enableDamping
          dampingFactor={0.08}
        />
      </Canvas>
      {lost ? flat : null}
    </div>
  );
}

export default StudioLive3D;
