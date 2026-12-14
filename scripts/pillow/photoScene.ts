/** Browser side of `renderPillowPhotos.ts`: bundled and run in a headless page. */
import * as THREE from "three";
import { buildPillow, type PillowModel } from "@/lib/pillow/pillowModel";
import { pillowMesh } from "@/lib/pillow/pillowMesh";
import { pillowPrintShare, type PillowFabric } from "@/lib/pillow/pillowFabric";
import { pillowEnvironment, PILLOW_KEY_LIGHT } from "@/lib/pillow/pillowStage";
import { drawSample, type SampleId } from "./sampleDesigns";

interface PillowPlace {
  fabric: PillowFabric;
  front?: SampleId;
  back?: SampleId;
  x?: number;
  z?: number;
  turn?: number;
  lean?: number;
  roll?: number;
}

export interface PhotoShot {
  size: number;
  pillows: PillowPlace[];
  /** Camera: degrees above the floor, distance, what it looks at, lens. */
  up: number;
  away: number;
  look: [number, number, number];
  lens: number;
  wall: string;
  samples: number;
}

/** Must match what `renderPillowPhotos.ts` writes. */
export const GRID_CM = 36;
export const GRID_CELLS = 12;

const PRINT_CM: Record<PillowFabric, number> = { satin: 29, linen: 29, sequin: 29 };

function printTexture(id: SampleId): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(drawSample(id, 2048));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

function makeRenderer(size: number): THREE.WebGLRenderer {
  const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(1);
  gl.setSize(size, size);
  gl.toneMapping = THREE.NeutralToneMapping;
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFSoftShadowMap;
  return gl;
}

function keyLight(): THREE.DirectionalLight {
  const l = new THREE.DirectionalLight(0xffffff, PILLOW_KEY_LIGHT.intensity);
  l.position.set(...PILLOW_KEY_LIGHT.position);
  return l;
}

/** A cushion alone, straight on, on nothing: the bare cover the design is drawn on in 2D. */
function blank(fabric: PillowFabric, size: number): { url: string; grid: number[]; share: number } {
  const gl = makeRenderer(size);
  const scene = new THREE.Scene();
  scene.environment = pillowEnvironment(gl).texture;
  scene.environmentIntensity = 0.75;
  scene.add(keyLight());
  const model = buildPillow(fabric, 0.6, { fine: true });
  scene.add(model.group);
  const half = 1.05;
  const cam = new THREE.PerspectiveCamera(10, 1, 1, 60);
  cam.position.set(0, 0, half / Math.tan((5 * Math.PI) / 180));
  gl.render(scene, cam);
  const url: string = gl.domElement.toDataURL("image/png");
  // Where the largest print (36 cm either way) lies in the picture: 13 × 13 points, 0…1 from the top-left corner.
  const m = pillowMesh("front");
  const share: number = pillowPrintShare(fabric, GRID_CM);
  const grid: number[] = [];
  const row: number = m.cells + 1;
  for (let j = 0; j <= GRID_CELLS; j++)
    for (let i = 0; i <= GRID_CELLS; i++) {
      const u: number = (0.5 + (i / GRID_CELLS - 0.5) * share) * m.cells;
      const v: number = (0.5 + (0.5 - j / GRID_CELLS) * share) * m.cells;
      const i0: number = Math.floor(u), j0: number = Math.floor(v), fu: number = u - i0, fv: number = v - j0;
      const p = new THREE.Vector3();
      for (const [di, dj, w] of [[0, 0, (1 - fu) * (1 - fv)], [1, 0, fu * (1 - fv)], [0, 1, (1 - fu) * fv], [1, 1, fu * fv]] as const) {
        const o: number = ((j0 + dj) * row + i0 + di) * 3;
        p.add(new THREE.Vector3(m.position[o], m.position[o + 1], m.position[o + 2]).multiplyScalar(w));
      }
      p.project(cam);
      grid.push(Math.round((p.x + 1) * 5000) / 10000, Math.round((1 - p.y) * 5000) / 10000);
    }
  model.dispose();
  gl.dispose();
  gl.forceContextLoss();
  return { url, grid, share };
}

/** Cushions on a light floor: many passes with the lamp moved a little each time give soft shadows. */
function photo(shot: PhotoShot): string {
  const gl = makeRenderer(shot.size);
  const scene = new THREE.Scene();
  const wall = new THREE.Color(shot.wall);
  scene.background = wall;
  scene.environment = pillowEnvironment(gl).texture;
  scene.environmentIntensity = 0.72;
  const models: PillowModel[] = [];
  for (const p of shot.pillows) {
    const m = buildPillow(p.fabric, pillowPrintShare(p.fabric, PRINT_CM[p.fabric]), { fine: true });
    if (p.front) m.setPrint("front", printTexture(p.front));
    if (p.back) m.setPrint("back", printTexture(p.back));
    m.group.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
      if (o instanceof THREE.Mesh) for (const t of [o.material.map, o.material.normalMap]) if (t) t.anisotropy = 16;
    });
    const k: number = p.fabric === "linen" ? 43 / 40 : 1;
    m.group.scale.setScalar(k);
    m.group.rotation.set(-(p.lean ?? 8) * (Math.PI / 180), ((p.turn ?? 0) * Math.PI) / 180, ((p.roll ?? 0) * Math.PI) / 180, "YXZ");
    m.group.position.set(p.x ?? 0, 0, p.z ?? 0);
    m.group.updateMatrixWorld(true);
    // Stand it on the floor: the lowest point touches, the filling gives a little.
    let low = Infinity;
    const v = new THREE.Vector3();
    for (const side of ["front", "back"] as const) {
      const pos = pillowMesh(side).position;
      for (let i = 0; i < pos.length; i += 3) low = Math.min(low, v.set(pos[i]!, pos[i + 1]!, pos[i + 2]!).applyMatrix4(m.group.matrixWorld).y);
    }
    m.group.position.y = -low - 0.012;
    scene.add(m.group);
    models.push(m);
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.34, color: 0x3a3126 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const key = keyLight();
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.012;
  key.shadow.radius = 2;
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 22 });
  scene.add(key, key.target);
  const cam = new THREE.PerspectiveCamera(shot.lens, 1, 0.1, 100);
  const look = new THREE.Vector3(...shot.look);
  const up: number = (shot.up * Math.PI) / 180;
  cam.position.set(look.x, look.y + Math.sin(up) * shot.away, look.z + Math.cos(up) * shot.away);
  cam.lookAt(look);

  const n: number = shot.size;
  const sum = new Float32Array(n * n * 3);
  const px = new Uint8Array(n * n * 4);
  const ctx = gl.getContext();
  for (let s = 0; s < shot.samples; s++) {
    // Half of the passes from the window, half from all over the ceiling (the shade under the cushion).
    const a: number = s * 2.399963;
    const r: number = Math.sqrt((s + 0.5) / shot.samples);
    if (s % 2 === 0) key.position.set(-4.6 + Math.cos(a) * r * 1.8, 5.2 + Math.sin(a) * r * 1.6, 6.4 + Math.cos(a * 1.7) * r);
    else key.position.set(Math.cos(a) * r * 8, 7, 1.2 + Math.sin(a) * r * 7);
    cam.setViewOffset(n, n, ((s * 0.7548) % 1) - 0.5, ((s * 0.5698) % 1) - 0.5, n, n);
    gl.render(scene, cam);
    ctx.readPixels(0, 0, n, n, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
    for (let i = 0, o = 0; i < px.length; i += 4, o += 3) {
      sum[o]! += px[i]!;
      sum[o + 1]! += px[i + 1]!;
      sum[o + 2]! += px[i + 2]!;
    }
  }
  const out = document.createElement("canvas");
  out.width = n;
  out.height = n;
  const c = out.getContext("2d")!;
  const img = c.createImageData(n, n);
  // The wall brightens towards the window.
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const from: number = ((n - 1 - y) * n + x) * 3;
      const to: number = (y * n + x) * 4;
      const glow: number = 1.035 - 0.085 * Math.min(1, Math.hypot(x / n - 0.36, y / n - 0.3) / 0.85) ** 1.6;
      for (let k = 0; k < 3; k++) img.data[to + k] = (sum[from + k]! / shot.samples) * glow + (((x * 7 + y * 13 + k * 5) % 5) - 2) * 0.15;
      img.data[to + 3] = 255;
    }
  c.putImageData(img, 0, 0);
  models.forEach((m) => m.dispose());
  gl.dispose();
  gl.forceContextLoss();
  return out.toDataURL("image/png");
}

Object.assign(window, { pillowBlank: blank, pillowPhoto: photo });
