import * as THREE from "three";
import { corkTexture } from "./mugCorkTexture";
import { MUG_SURFACE_DEFAULTS, type MugFinish, type MugSurface } from "./mugSurface";

/**
 * Mug part names (kept from the old GLB): the model is now built from sizes
 * in `mugGeometry.ts`, and materials are assigned by these names.
 */
export const MUG_MESH_BODY = "Mug_Body";
export const MUG_MESH_HANDLE = "Mug_Handle";
export const MUG_MESH_INSIDE = "Mug_Inside";
export const MUG_MESH_FRINGE = "Mug_Fringe";
/** Cork cup and lid (their own materials, whatever the mug's colours and finish). */
export const MUG_MESH_CORK = "Mug_Cork";
export const MUG_MESH_LID = "Mug_Lid";
/** Handle vertex attribute (0 = body colour, 1 = handle colour); see `mugGeometry.ts`. */
export const MUG_HANDLE_BLEND_ATTR = "handleBlend";
/** Inside vertex attribute: ambient occlusion (1 = open, lower = darker down the cup). */
export const MUG_AO_ATTR = "mugAo";

export const MUG_BODY_COLOR_HEX = "#f5f5f0";

/** Lids are white plastic. */
const MUG_LID_COLOR_HEX = "#f7f7f5";

/** Ceramic-ish neutral when no preference is stored. */
export const DEFAULT_MUG_HANDLE_COLOR_HEX = "#a8a29e";

/** Quick-pick swatches for admin (hex #RRGGBB). */
export const MUG_HANDLE_PRESET_HEXES = [
  "#c0392b",
  "#2980b9",
  "#27ae60",
  "#2c3e50",
  "#a8a29e",
] as const;

export interface MugCeramicMaterialOptions {
  bodyColorHex?: string;
  handleColorHex: string;
  /** Interior (`Mug_Inside`); null/undefined → same as body */
  innerColorHex?: string | null;
  /** Rim lip (`Mug_Fringe`); null/undefined → same as body */
  rimColorHex?: string | null;
  /** Finish + bottom gradient; omitted → glossy, no gradient. */
  surface?: Partial<MugSurface> | null;
}

/** PBR settings per finish (the inside always stays plain glossy ceramic). */
const FINISH_PARAMS: Record<
  MugFinish,
  { roughness: number; metalness: number; clearcoat: number; glitter: boolean; marble?: boolean; grain?: boolean }
> = {
  glossy: { roughness: 0.35, metalness: 0, clearcoat: 0.6, glitter: false },
  // Matte glaze has a fine sandy grain that catches light unevenly.
  matte: { roughness: 0.88, metalness: 0, clearcoat: 0, glitter: false, grain: true },
  // Not a full mirror: with only the soft studio light to reflect, metalness 1 reads dark grey.
  metallic: { roughness: 0.22, metalness: 0.65, clearcoat: 0.6, glitter: false },
  glitter: { roughness: 0.4, metalness: 0.75, clearcoat: 0.5, glitter: true },
  // Glossy glaze over swirls: the part colour is the pale base, veins go darker and lighter.
  marble: { roughness: 0.3, metalness: 0, clearcoat: 0.7, glitter: false, marble: true },
};

/** Flakes per metre along each axis (~1 mm flakes on a 12 cm mug). */
const GLITTER_DENSITY = 900;
const GLITTER_STRENGTH = 1.4;

type SurfaceUniforms = {
  uMeshToRoot: { value: THREE.Matrix4 };
  uMinY: { value: number };
  uMaxY: { value: number };
  uGradOn: { value: number };
  uGradColor: { value: THREE.Color };
  uGradEnd: { value: number };
  uGlitterOn: { value: number };
  uMarbleOn: { value: number };
  uGrainOn: { value: number };
  uAoOn: { value: number };
};

const VERTEX_DECL = /* glsl */ `
uniform mat4 uMeshToRoot;
attribute float ${MUG_AO_ATTR};
varying vec3 vMugPos;
varying float vMugAo;
`;

const FRAGMENT_DECL = /* glsl */ `
uniform float uMinY;
uniform float uMaxY;
uniform float uGradOn;
uniform vec3 uGradColor;
uniform float uGradEnd;
uniform float uGlitterOn;
uniform float uMarbleOn;
uniform float uGrainOn;
uniform float uAoOn;
varying vec3 vMugPos;
varying float vMugAo;
vec3 mugHash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float mugVNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(mugHash33(i).x, mugHash33(i + vec3(1, 0, 0)).x, f.x);
  float b = mix(mugHash33(i + vec3(0, 1, 0)).x, mugHash33(i + vec3(1, 1, 0)).x, f.x);
  float c = mix(mugHash33(i + vec3(0, 0, 1)).x, mugHash33(i + vec3(1, 0, 1)).x, f.x);
  float d = mix(mugHash33(i + vec3(0, 1, 1)).x, mugHash33(i + vec3(1, 1, 1)).x, f.x);
  return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
}
float mugFbm(vec3 p) {
  float s = 0.0;
  float amp = 0.5;
  for (int k = 0; k < 5; k++) {
    s += amp * mugVNoise(p);
    p = p * 2.03 + 1.7;
    amp *= 0.5;
  }
  return s;
}
`;

const FRAGMENT_COLOR = /* glsl */ `
{
  float mugH = clamp((vMugPos.y - uMinY) / max(uMaxY - uMinY, 1e-5), 0.0, 1.0);
  // Solid at the very bottom, then a soft fade up to uGradEnd.
  float mugG = 1.0 - smoothstep(uGradEnd * 0.2, uGradEnd, mugH);
  diffuseColor.rgb = mix(diffuseColor.rgb, uGradColor, mugG * uGradOn);
  if (uGlitterOn > 0.5) {
    float mugFlake = mugHash33(floor(vMugPos * ${GLITTER_DENSITY.toFixed(1)})).z;
    diffuseColor.rgb *= 0.75 + 0.5 * mugFlake;
  }
  if (uMarbleOn > 0.5) {
    // Domain-warped noise bent into flowing bands: thin darker veins, soft lighter clouds.
    // Large soft swirls (a few per mug), like poured marble glaze: wide darker wisps
    // with a thin sharper core, and pale clouds between them.
    vec3 q = vMugPos * 11.0;
    float warp = mugFbm(q * 0.5 + 3.1);
    float w = mugFbm(q * 0.8 + warp * 3.2);
    float band = abs(sin(q.y * 1.1 + q.x * 0.7 + q.z * 0.4 + w * 6.0));
    float wisp = 1.0 - smoothstep(0.0, 0.55, band);
    float core = 1.0 - smoothstep(0.0, 0.08, band);
    vec3 base = diffuseColor.rgb;
    vec3 col = mix(base, base * 0.78, wisp * 0.55);
    col = mix(col, base * 0.6, core * 0.45);
    diffuseColor.rgb = mix(col, vec3(0.96), smoothstep(0.5, 0.75, w) * 0.5);
  }
}
`;

const FRAGMENT_NORMAL = /* glsl */ `
if (uGlitterOn > 0.5) {
  vec3 mugTilt = mugHash33(floor(vMugPos * ${GLITTER_DENSITY.toFixed(1)}) + 17.0) - 0.5;
  normal = normalize(normal + mugTilt * ${GLITTER_STRENGTH.toFixed(2)});
}
if (uGrainOn > 0.5) {
  // ~0.4 mm sandy grain, smooth (noise, not per-pixel) so it doesn't shimmer while turning.
  vec3 g = vMugPos * 2600.0;
  vec3 tilt = vec3(mugVNoise(g), mugVNoise(g + 31.0), mugVNoise(g + 67.0)) - 0.5;
  normal = normalize(normal + tilt * 0.18);
}
`;

/** Inside of the cup: darken the light (not the glaze colour) with depth. */
const FRAGMENT_AO = /* glsl */ `
if (uAoOn > 0.5) {
  float mugAo = clamp(vMugAo, 0.0, 1.0);
  float mugAoDirect = mix(1.0, mugAo, 0.5);
  float mugAoSpec = mix(1.0, mugAo, 0.6);
  reflectedLight.indirectDiffuse *= mugAo;
  reflectedLight.indirectSpecular *= mugAoSpec;
  reflectedLight.directDiffuse *= mugAoDirect;
  reflectedLight.directSpecular *= mugAoDirect;
  #if defined( USE_CLEARCOAT )
    clearcoatSpecularIndirect *= mugAoSpec;
    clearcoatSpecularDirect *= mugAoDirect;
  #endif
}
`;

/**
 * Physical material with an optional colour band fading up from the bottom
 * and optional glitter flakes. Height comes from the mesh position in the
 * displayed model's space (Y up), so it works for any part of the GLB.
 */
function createSurfaceMaterial(
  color: THREE.Color,
  finish: MugFinish,
  uniforms: SurfaceUniforms,
): THREE.MeshPhysicalMaterial {
  const p = FINISH_PARAMS[finish];
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness: p.roughness,
    metalness: p.metalness,
    clearcoat: p.clearcoat,
    clearcoatRoughness: 0.1,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERTEX_DECL}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\nvMugPos = (uMeshToRoot * vec4(position, 1.0)).xyz;\nvMugAo = ${MUG_AO_ATTR};`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_DECL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${FRAGMENT_COLOR}`)
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>\n${FRAGMENT_NORMAL}`,
      )
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>\n${FRAGMENT_AO}`);
  };
  mat.customProgramCacheKey = () => "mug-surface-v3";
  return mat;
}

/** Bottom / top of a mesh in the root's space (Y up after the GLB root rotation). */
function heightRange(mesh: THREE.Mesh, meshToRoot: THREE.Matrix4): { minY: number; maxY: number } {
  const pos = mesh.geometry.getAttribute("position");
  const v = new THREE.Vector3();
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(meshToRoot);
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  return Number.isFinite(minY) ? { minY, maxY } : { minY: 0, maxY: 1 };
}

/**
 * Assigns non-shared materials so body, handle, inside, and rim can use
 * different colours; the outside gets the finish, the body also the gradient.
 */
export function applyMugCeramicMaterials(
  root: THREE.Object3D,
  options: MugCeramicMaterialOptions,
): void {
  const bodyHex = options.bodyColorHex ?? MUG_BODY_COLOR_HEX;
  const bodyColor = new THREE.Color(bodyHex);
  const handleColor = new THREE.Color(options.handleColorHex);
  const innerColor = new THREE.Color(options.innerColorHex ?? bodyHex);
  const rimColor = new THREE.Color(options.rimColorHex ?? bodyHex);

  const surface: MugSurface = { ...MUG_SURFACE_DEFAULTS, ...(options.surface ?? {}) };
  const gradientColor = surface.gradientColorHex ? new THREE.Color(surface.gradientColorHex) : null;

  // The GLB root itself carries the −90° X turn, so keep it: with no parent,
  // matrixWorld is "mesh → displayed model" (Y up), which is what height needs.
  root.updateMatrixWorld(true);

  // Body height range: the gradient runs over it, and a handle's body-coloured base follows it.
  const bodyMesh = root.getObjectByName(MUG_MESH_BODY);
  const bodyRange = bodyMesh instanceof THREE.Mesh ? heightRange(bodyMesh, bodyMesh.matrixWorld) : null;
  const bodyColorAt = (y: number, target: THREE.Color): THREE.Color => {
    target.copy(bodyColor);
    if (gradientColor && bodyRange) {
      // Same as FRAGMENT_COLOR, so the handle base matches the wall next to it.
      const h = THREE.MathUtils.clamp((y - bodyRange.minY) / Math.max(bodyRange.maxY - bodyRange.minY, 1e-5), 0, 1);
      const end = surface.gradientHeightPct / 100;
      target.lerp(gradientColor, 1 - THREE.MathUtils.smoothstep(h, end * 0.2, end));
    }
    return target;
  };

  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    if (child.name === MUG_MESH_CORK) {
      child.material = new THREE.MeshStandardMaterial({ map: corkTexture(), roughness: 0.95, metalness: 0 });
      return;
    }
    if (child.name === MUG_MESH_LID) {
      child.material = new THREE.MeshStandardMaterial({ color: MUG_LID_COLOR_HEX, roughness: 0.55, metalness: 0, vertexColors: true });
      return;
    }

    const meshToRoot = child.matrixWorld.clone();
    const isBody = child.name !== MUG_MESH_HANDLE && child.name !== MUG_MESH_INSIDE && child.name !== MUG_MESH_FRINGE;
    const isInside = child.name === MUG_MESH_INSIDE;

    let color: THREE.Color;
    if (child.name === MUG_MESH_HANDLE) color = handleColor;
    else if (isInside) color = innerColor;
    else if (child.name === MUG_MESH_FRINGE) color = rimColor;
    else color = bodyColor;

    const { minY, maxY } = heightRange(child, meshToRoot);
    const finish: MugFinish = isInside ? "glossy" : surface.finish;
    // Handle with a body-coloured base at the wall: bake the fade into vertex colours.
    const blend = child.name === MUG_MESH_HANDLE ? child.geometry.getAttribute(MUG_HANDLE_BLEND_ATTR) : undefined;
    if (blend) {
      const rgb = new Float32Array(blend.count * 3);
      const c = new THREE.Color();
      const pos = child.geometry.getAttribute("position");
      const v = new THREE.Vector3();
      for (let i = 0; i < blend.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(meshToRoot);
        bodyColorAt(v.y, c).lerp(handleColor, blend.getX(i));
        rgb[i * 3] = c.r;
        rgb[i * 3 + 1] = c.g;
        rgb[i * 3 + 2] = c.b;
      }
      child.geometry.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
      color = new THREE.Color(1, 1, 1);
    }
    child.material = createSurfaceMaterial(color, finish, {
      uMeshToRoot: { value: meshToRoot },
      uMinY: { value: minY },
      uMaxY: { value: maxY },
      uGradOn: { value: isBody && gradientColor ? 1 : 0 },
      uGradColor: { value: gradientColor ?? new THREE.Color(0, 0, 0) },
      uGradEnd: { value: surface.gradientHeightPct / 100 },
      uGlitterOn: { value: FINISH_PARAMS[finish].glitter ? 1 : 0 },
      uMarbleOn: { value: FINISH_PARAMS[finish].marble ? 1 : 0 },
      uGrainOn: { value: FINISH_PARAMS[finish].grain ? 1 : 0 },
      uAoOn: { value: child.geometry.getAttribute(MUG_AO_ATTR) ? 1 : 0 },
    });
    if (blend) (child.material as THREE.MeshPhysicalMaterial).vertexColors = true;
  });
}
