import * as THREE from "three";
import { PILLOW_FABRIC_HEX, pillowSideFabric, type PillowFabric } from "./pillowFabric";
import { pillowMesh, pillowSeam, type PillowMesh, type PillowMeshSide } from "./pillowMesh";
import { pillowPattern, type PillowPattern } from "./pillowTextures";

/**
 * The cushion in three.js. The print is dyed into the cloth, not laid on it:
 * the shader multiplies the design over the fabric's own colour, so white
 * stays fabric (beige on linen, where there is no white ink) and the weave,
 * the folds and the gloss run through the picture.
 */

export interface PillowModel {
  group: THREE.Group;
  setPrint: (side: PillowMeshSide, texture: THREE.Texture | null) => void;
  dispose: () => void;
}

function geometryOf(m: PillowMesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(m.uv, 2));
  const colors = new Float32Array(m.shade.length * 3);
  m.shade.forEach((v, i) => colors.fill(v, i * 3, i * 3 + 3));
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  return g;
}

function tiled(data: Uint8ClampedArray, p: PillowPattern): THREE.DataTexture {
  // Patterns are drawn top down, textures start at the bottom.
  const flipped = new Uint8Array(data.length);
  const line: number = p.size * 4;
  for (let y = 0; y < p.size; y++) flipped.set(data.subarray(y * line, (y + 1) * line), (p.size - 1 - y) * line);
  const t = new THREE.DataTexture(flipped, p.size, p.size, THREE.RGBAFormat);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(p.repeat, p.repeat);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function fabricMaterial(fabric: PillowFabric, hex: string, fine: boolean): { material: THREE.MeshPhysicalMaterial; textures: THREE.Texture[] } {
  const p: PillowPattern = pillowPattern(fabric, fine);
  const map: THREE.Texture = tiled(p.tone, p);
  const normalMap: THREE.Texture = tiled(p.normal, p);
  const base = { color: new THREE.Color(hex), map, normalMap, vertexColors: true };
  const material =
    fabric === "satin"
      ? new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.4, metalness: 0, sheen: 0.4, sheenRoughness: 0.35, sheenColor: new THREE.Color("#ffffff"), normalScale: new THREE.Vector2(0.5, 0.5) })
      : fabric === "linen"
        ? new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.95, metalness: 0, sheen: 0.25, sheenRoughness: 0.9, sheenColor: new THREE.Color("#f3e6cc"), normalScale: new THREE.Vector2(0.9, 0.9) })
        : new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.16, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12, iridescence: 0.35, iridescenceIOR: 1.3, normalScale: new THREE.Vector2(1, 1) });
  return { material, textures: [map, normalMap] };
}

interface PrintUniforms {
  pillowPrint: { value: THREE.Texture | null };
  pillowPrintOn: { value: number };
  pillowPrintShare: { value: THREE.Vector2 };
}

function withPrint(material: THREE.MeshPhysicalMaterial, share: THREE.Vector2): PrintUniforms {
  const uniforms: PrintUniforms = { pillowPrint: { value: null }, pillowPrintOn: { value: 0 }, pillowPrintShare: { value: share } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vPillowUv;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPillowUv = uv;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vPillowUv;\nuniform sampler2D pillowPrint;\nuniform float pillowPrintOn;\nuniform vec2 pillowPrintShare;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        {
          vec2 q = (vPillowUv - 0.5) / pillowPrintShare + 0.5;
          vec4 ink = texture2D(pillowPrint, q);
          vec2 soft = fwidth(q) * 0.75 + 0.0008;
          vec2 in2 = smoothstep(-soft, soft, q) * (1.0 - smoothstep(1.0 - soft, 1.0 + soft, q));
          float a = pillowPrintOn * in2.x * in2.y * ink.a;
          diffuseColor.rgb *= mix(vec3(1.0), ink.rgb, a);
        }`,
      );
  };
  return uniforms;
}

/** The sewn edge: a thin welt round the cushion. */
function seamGeometry(): THREE.BufferGeometry {
  const pts: Float32Array = pillowSeam();
  const curve = new THREE.CatmullRomCurve3(
    Array.from({ length: pts.length / 12 }, (_, i) => new THREE.Vector3(pts[i * 12], pts[i * 12 + 1], pts[i * 12 + 2])),
    true,
    "centripetal",
  );
  return new THREE.TubeGeometry(curve, 384, 0.0055, 5, true);
}

/** `shareH`: the height's share when the print is not a square. */
export function buildPillow(fabric: PillowFabric, printShare: number, opts: { fine?: boolean; shareH?: number } = {}): PillowModel {
  const group = new THREE.Group();
  const trash: { dispose: () => void }[] = [];
  const prints = {} as Record<PillowMeshSide, PrintUniforms>;
  for (const side of ["front", "back"] as const) {
    const own: PillowFabric = pillowSideFabric(fabric, side);
    const { material, textures } = fabricMaterial(own, PILLOW_FABRIC_HEX[own], opts.fine === true);
    prints[side] = withPrint(material, new THREE.Vector2(printShare, opts.shareH ?? printShare));
    const geometry = geometryOf(pillowMesh(side));
    group.add(new THREE.Mesh(geometry, material));
    trash.push(geometry, material, ...textures);
  }
  const seam = seamGeometry();
  const seamMaterial = new THREE.MeshStandardMaterial({ color: new THREE.Color(PILLOW_FABRIC_HEX[fabric]).multiplyScalar(0.9), roughness: 0.9 });
  group.add(new THREE.Mesh(seam, seamMaterial));
  trash.push(seam, seamMaterial);
  return {
    group,
    setPrint: (side, texture) => {
      prints[side].pillowPrint.value = texture;
      prints[side].pillowPrintOn.value = texture ? 1 : 0;
    },
    dispose: () => trash.forEach((t) => t.dispose()),
  };
}
