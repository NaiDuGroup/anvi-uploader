"use client";

import { Component, Suspense, useEffect, type ReactNode, type RefObject } from "react";
import { createRoot, extend, type ReconcilerRoot, type RootState } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { MugGlbModel } from "@/app/mug/_components/MugGlbModel";
import { MugModel } from "@/app/mug/_components/MugModel";
import { MugStage } from "@/app/mug/_components/MugStage";
import { MUG_CAMERA_DIRECTION, MUG_CAMERA_FOV } from "@/app/mug/_components/MugStudioEnvironment";
import { handleReachCm, mugLabelPlacement } from "@/lib/mug/mugGeometry";
import { MUG_GLB_URL, glbHandleReachCm, mugUsesGlb } from "@/lib/mug/mugGlb";
import type { MugShape } from "@/lib/mug/mugShape";
import { MUG_CLOSE_HANDLE_PEEK_CM, mugFacingRotation, mugHandlePeekAngle, mugStillTurn } from "@/lib/studio/mugFocus";
import { mugLookKey, type StudioMugLook } from "@/lib/studio/mugLook";
import { mugThetaOfU } from "@/lib/studio/mugViews";

/**
 * Still pictures of the 3D mug for the template thumbnails: ONE off-screen
 * WebGL canvas with the mug of «Оформление» (same model, light, materials and
 * camera, `MugStage`), drawn only when asked. Loaded on demand by
 * `mugShots.ts`, which owns its life; nothing else imports it.
 */

export interface MugShotRequest {
  look: StudioMugLook;
  /** Picture size (device pixels); the canvas comes back larger (`OVERSAMPLE`). */
  w: number;
  h: number;
  /** Size of the design canvas (px). */
  designW: number;
  designH: number;
  /** Draws the whole print area into the design canvas. */
  paint: (canvas: HTMLCanvasElement) => void;
  /** Wrap point facing the viewer: 0 = left edge … 1 = right edge. */
  u: number;
}

export interface MugShooter {
  /** The mug on a transparent ground; the canvas is reused by the next shot. Null when the context is gone. */
  shoot: (r: MugShotRequest) => Promise<HTMLCanvasElement | null>;
  dispose: () => void;
}

/** Share of the picture height the mug fills. */
const FILL = 0.86;
/** Drawn this much larger and scaled down by the caller: a small mug gets clean edges and letters. */
const OVERSAMPLE = 2;
/** The first picture waits for the shaders this long at most (they compile in the background where the browser can). */
const COMPILE_WAIT_MS = 4000;

class Guard extends Component<{ onError: (e: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    this.props.onError(e);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Told once everything of this set-up is in the scene (it stands inside the model's Suspense). */
function Ready({ token, onReady }: { token: number; onReady: (token: number) => void }) {
  useEffect(() => onReady(token), [token, onReady]);
  return null;
}

function Scene({ look, texture, turn, label, token, onReady, onError }: { look: StudioMugLook; texture: THREE.CanvasTexture; turn: RefObject<THREE.Group | null>; label: RefObject<THREE.Mesh | null>; token: number; onReady: (token: number) => void; onError: (e: unknown) => void }) {
  // As in «Оформление»: a mug in a cork cup is lathed from its sizes.
  const MugOf = mugUsesGlb(look.shape) ? MugGlbModel : MugModel;
  return (
    <Guard key="mug" onError={onError}>
      <MugStage shape={look.shape} fill={FILL} />
      <Suspense fallback={null}>
        <group ref={turn}>
          <MugOf
            texture={texture}
            bodyColorHex={look.bodyHex}
            handleColorHex={look.handleHex}
            innerColorHex={look.innerHex}
            rimColorHex={look.rimHex}
            surface={{
              // A magic mug is shown hot: its glitter is in the coating, which has cleared.
              finish: look.magic && look.finish === "glitter" ? "glossy" : look.finish,
              gradientColorHex: look.gradientHex,
              gradientHeightPct: look.gradientPct,
            }}
            shape={look.shape as MugShape}
            print={look.print}
            labelRef={label}
          />
        </group>
        <Ready token={token} onReady={onReady} />
      </Suspense>
    </Guard>
  );
}

/** Nothing to see: the model is read before the shooter is handed out, so no picture waits for the network. */
function Model({ onReady }: { onReady: (token: number) => void }) {
  useGLTF(MUG_GLB_URL);
  return <Ready token={0} onReady={onReady} />;
}

function designTexture(w: number, h: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  return t;
}

/** `onLost`: the browser took the context away; this shooter is of no use any more. Throws where 3D cannot start. */
export async function createMugShooter(onLost: () => void): Promise<MugShooter> {
  extend(THREE as unknown as Parameters<typeof extend>[0]);
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 2;
  let dead = false;
  const lost = (e: Event) => {
    e.preventDefault();
    if (!dead) onLost();
  };
  canvas.addEventListener("webglcontextlost", lost);
  const root: ReconcilerRoot<HTMLCanvasElement> = createRoot(canvas);
  await root.configure({
    gl: { antialias: true, alpha: true, powerPreference: "low-power" },
    size: { width: 2, height: 2, top: 0, left: 0 },
    dpr: 1,
    frameloop: "never",
    camera: { position: MUG_CAMERA_DIRECTION, fov: MUG_CAMERA_FOV },
  });
  const turn: { current: THREE.Group | null } = { current: null };
  const label: { current: THREE.Mesh | null } = { current: null };
  let texture: THREE.CanvasTexture | null = null;
  let store: { getState: () => RootState } | null = null;
  let setUp = "";
  let token = 0;
  let compiled = false;
  let waiting: { token: number; resolve: () => void; reject: (e: unknown) => void } | null = null;
  const onReady = (t: number) => {
    if (waiting?.token === t) waiting.resolve();
  };
  const onError = (e: unknown) => {
    // A failed download must not stay remembered for the 3D of the next step.
    useGLTF.clear(MUG_GLB_URL);
    waiting?.reject(e);
  };

  const dispose = (): void => {
    if (dead) return;
    dead = true;
    waiting?.reject(new Error("disposed"));
    canvas.removeEventListener("webglcontextlost", lost);
    const gl = store?.getState().gl;
    root.unmount();
    const image = texture?.image as HTMLCanvasElement | undefined;
    texture?.dispose();
    if (image) image.width = image.height = 0;
    if (gl) {
      // The context goes back at once (the next step starts its own); r3f would keep it for half a second more.
      gl.forceContextLoss();
      gl.forceContextLoss = () => undefined;
    }
  };

  await new Promise<void>((resolve, reject) => {
    waiting = { token: 0, resolve, reject };
    store = root.render(
      <Guard key="model" onError={onError}>
        <Suspense fallback={null}>
          <Model onReady={onReady} />
        </Suspense>
      </Guard>,
    );
  }).catch((e: unknown) => {
    waiting = null;
    dispose();
    throw e;
  });
  waiting = null;

  const prepare = async (r: MugShotRequest): Promise<void> => {
    const key: string = [mugLookKey(r.look), r.look.magic, r.w, r.h, r.designW, r.designH].join("|");
    if (key === setUp) return;
    const old = texture;
    const image = texture?.image as HTMLCanvasElement | undefined;
    if (!texture || image?.width !== r.designW || image.height !== r.designH) texture = designTexture(r.designW, r.designH);
    store?.getState().setSize(r.w * OVERSAMPLE, r.h * OVERSAMPLE, 0, 0);
    const mine: number = ++token;
    await new Promise<void>((resolve, reject) => {
      waiting = { token: mine, resolve, reject };
      store = root.render(<Scene look={r.look} texture={texture!} turn={turn} label={label} token={mine} onReady={onReady} onError={onError} />);
      store.getState().setSize(r.w * OVERSAMPLE, r.h * OVERSAMPLE, 0, 0);
    });
    waiting = null;
    if (old && old !== texture) old.dispose();
    setUp = key;
    if (!compiled && !dead) {
      compiled = true;
      const s: RootState = store!.getState();
      await Promise.race([s.gl.compileAsync(s.scene, s.camera).catch(() => undefined), new Promise((ok) => setTimeout(ok, COMPILE_WAIT_MS))]);
    }
  };

  return {
    shoot: async (r) => {
      await prepare(r);
      if (dead || !store || !texture) return null;
      const s: RootState = store.getState();
      r.paint(texture.image as HTMLCanvasElement);
      texture.needsUpdate = true;
      const place = mugLabelPlacement(r.look.shape, r.look.print);
      const radiusCm: number = Math.max(r.look.shape.topDiameterCm, r.look.shape.bottomDiameterCm) / 2;
      const peek: number = mugHandlePeekAngle(radiusCm, mugUsesGlb(r.look.shape) ? glbHandleReachCm(r.look.shape) : handleReachCm(r.look.shape), MUG_CLOSE_HANDLE_PEEK_CM);
      const still = mugStillTurn(mugThetaOfU(r.u, place.thetaStart, place.thetaLength), peek, place.thetaLength);
      if (turn.current) turn.current.rotation.y = mugFacingRotation(still.face);
      if (label.current) label.current.rotation.y = still.slide;
      s.advance(performance.now() / 1000, false);
      return s.gl.getContext().isContextLost() ? null : canvas;
    },
    dispose,
  };
}
