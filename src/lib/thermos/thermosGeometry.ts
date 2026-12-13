import * as THREE from "three";
import { MUG_UNIT_PER_CM } from "@/lib/mug/mugGeometry";
import type { ThermosLayout } from "./thermosPrint";
import {
  THERMOS,
  THERMOS_BLACK_HEX,
  THERMOS_BODY_BOTTOM_CM,
  THERMOS_BODY_TOP_CM,
  THERMOS_DOT_HEX,
  THERMOS_LED_HEX,
  THERMOS_PRINT_CENTER_CM,
  THERMOS_RADIUS_CM,
  thermosDisplay,
  type ThermosLook,
} from "./thermosShape";

/**
 * The thermos built from its sizes, like the mugs (`mugGeometry.ts`, same
 * scene scale): no GLB. A straight cylinder — black foot, painted body, black
 * ring, painted lid with a glossy black display let into its top. Closed: there
 * is no inside and no handle. The print is one patch on the front (+Z, towards
 * the camera): 2.5 cm wide, 17 cm tall.
 */

export const THERMOS_MESH = {
  base: "Thermos_Base",
  body: "Thermos_Body",
  ring: "Thermos_Ring",
  lid: "Thermos_Lid",
  disc: "Thermos_Disc",
  display: "Thermos_Display",
  dot: "Thermos_Dot",
} as const;

const SEGMENTS = 128;
/** How far the ring and the foot sit in from the painted surface. */
const RECESS_CM = 0.1;
const EDGE_CM = 0.28;
/** The display sits this much below the lid's rim and bulges back up in the middle. */
const DISC_SINK_CM = 0.07;
const DISC_DOME_CM = 0.1;
/** The print floats this much above the paint (it is a layer of ink; also keeps the surfaces apart). */
const LABEL_LIFT_CM = 0.015;

/** The print area as it stands on the thermos: width round the body, height along it (2.5 × 17). */
export type ThermosPrint = { widthCm: number; heightCm: number };

export interface ThermosLabelPlacement {
  radius: number;
  height: number;
  /** Middle of the print above the table (scene units). */
  centerY: number;
  thetaStart: number;
  thetaLength: number;
}

/** Share of the circumference a print covers (at most all of it). */
export function thermosPrintShare(print: Pick<ThermosPrint, "widthCm">): number {
  return Math.min(1, print.widthCm / (Math.PI * THERMOS.diameterCm));
}

/** Where the print sits: its real size, its middle facing +Z. */
export function thermosLabelPlacement(print: ThermosPrint, centerCm: number = THERMOS_PRINT_CENTER_CM): ThermosLabelPlacement {
  const bodyCm: number = THERMOS_BODY_TOP_CM - THERMOS_BODY_BOTTOM_CM;
  const heightCm: number = Math.min(print.heightCm, bodyCm);
  // Never over the ring or the foot, whatever the constant says.
  const c: number = Math.min(THERMOS_BODY_TOP_CM - heightCm / 2, Math.max(THERMOS_BODY_BOTTOM_CM + heightCm / 2, centerCm));
  const thetaLength: number = thermosPrintShare(print) * Math.PI * 2;
  return {
    radius: (THERMOS_RADIUS_CM + LABEL_LIFT_CM) * MUG_UNIT_PER_CM,
    height: heightCm * MUG_UNIT_PER_CM,
    centerY: c * MUG_UNIT_PER_CM,
    thetaStart: -thetaLength / 2,
    thetaLength,
  };
}

/**
 * The printed patch (centred on its own origin). The texture is the design as
 * the editor draws it: upright (`across`) as it stands, or the lying strip
 * (`along`) turned 90° clockwise — its left edge at the lid, the tops of its
 * letters to the right.
 */
export function thermosLabelGeometry(l: ThermosLabelPlacement, layout: ThermosLayout = "across"): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(l.radius, l.radius, l.height, 48, 1, true, l.thetaStart, l.thetaLength);
  if (layout === "along") {
    const uv = g.getAttribute("uv");
    // u: left → right on the thermos, v: foot → lid. On the strip: from the lid, and from its bottom edge.
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getY(i), uv.getX(i));
  }
  return g;
}

type P = readonly [number, number];

function arc(cx: number, cy: number, r: number, from: number, to: number, steps = 8): P[] {
  return Array.from({ length: steps + 1 }, (_, i): P => {
    const a: number = from + ((to - from) * i) / steps;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
}

function lathe(name: string, pts: readonly P[], material: THREE.Material): THREE.Mesh {
  const geom = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(Math.max(0, x) * MUG_UNIT_PER_CM, y * MUG_UNIT_PER_CM)), SEGMENTS);
  const mesh = new THREE.Mesh(geom, material);
  mesh.name = name;
  return mesh;
}

/** The satin paint of the body and the lid. */
export function thermosPaint(look: ThermosLook): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(look.bodyHex),
    // Not a full metal: under the soft studio light a pure one reads dark grey (as the metallic mugs).
    roughness: look.metallic ? 0.4 : 0.42,
    metalness: look.metallic ? 0.5 : 0,
    clearcoat: look.metallic ? 0.15 : 0.22,
    clearcoatRoughness: 0.4,
  });
}

/** Flat strokes (display digits) lying on the lid, readable from the front. */
function strokesGeometry(strokes: readonly { x0: number; y0: number; x1: number; y1: number; widthCm: number }[], yCm: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const u: number = MUG_UNIT_PER_CM;
  for (const s of strokes) {
    const len: number = Math.hypot(s.x1 - s.x0, s.y1 - s.y0) || 1;
    const nx: number = (-(s.y1 - s.y0) / len) * (s.widthCm / 2);
    const ny: number = ((s.x1 - s.x0) / len) * (s.widthCm / 2);
    const a: P = [s.x0 + nx, s.y0 + ny];
    const b: P = [s.x0 - nx, s.y0 - ny];
    const c: P = [s.x1 - nx, s.y1 - ny];
    const d: P = [s.x1 + nx, s.y1 + ny];
    // Display x → scene x, display y (towards the viewer) → scene z.
    for (const [x, z] of [a, d, c, a, c, b]) pos.push(x * u, yCm * u, z * u);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** The whole thermos standing on y = 0 (the caller centres it), without the print. */
export function buildThermos(look: ThermosLook): THREE.Group {
  const r: number = THERMOS_RADIUS_CM;
  const H: number = THERMOS.heightCm;
  const bottom: number = THERMOS_BODY_BOTTOM_CM;
  const top: number = THERMOS_BODY_TOP_CM;
  const lidY: number = H - THERMOS.lidCm;
  const discR: number = r - THERMOS.discInsetCm;
  const group = new THREE.Group();

  const black = new THREE.MeshPhysicalMaterial({ color: THERMOS_BLACK_HEX, roughness: 0.6 });
  const glass = new THREE.MeshPhysicalMaterial({ color: "#08080a", roughness: 0.3, specularIntensity: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.08, envMapIntensity: 0.45 });
  const led = new THREE.MeshBasicMaterial({ color: THERMOS_LED_HEX, side: THREE.DoubleSide, toneMapped: false });
  const green = new THREE.MeshBasicMaterial({ color: THERMOS_DOT_HEX, side: THREE.DoubleSide, toneMapped: false });
  const paint = thermosPaint(look);
  const lidPaint = thermosPaint(look);

  const foot: number = r - RECESS_CM;
  group.add(lathe(THERMOS_MESH.base, [[0, 0], [foot - 0.2, 0], ...arc(foot - 0.2, 0.2, 0.2, -Math.PI / 2, 0).slice(1), [foot, bottom]], black));
  group.add(
    lathe(
      THERMOS_MESH.body,
      [[foot, bottom], ...arc(r - 0.07, bottom + 0.07, 0.07, -Math.PI / 2, 0), [r, (bottom + top) / 2], ...arc(r - 0.07, top - 0.07, 0.07, 0, Math.PI / 2), [foot, top]],
      paint,
    ),
  );
  group.add(lathe(THERMOS_MESH.ring, [[foot, top], [foot, lidY]], black));
  // Lid: up the side, over a rounded edge, across the rim and down into the seat of the display.
  group.add(
    lathe(
      THERMOS_MESH.lid,
      [[foot, lidY], ...arc(r - 0.07, lidY + 0.07, 0.07, -Math.PI / 2, 0), ...arc(r - EDGE_CM, H - EDGE_CM, EDGE_CM, 0, Math.PI / 2), [discR, H], [discR, H - DISC_SINK_CM]],
      lidPaint,
    ),
  );
  const dome: P[] = Array.from({ length: 13 }, (_, i): P => {
    const x: number = 1 - i / 12;
    return [discR * x, H - DISC_SINK_CM + DISC_DOME_CM * (1 - x * x)];
  });
  group.add(lathe(THERMOS_MESH.disc, dome, glass));

  const shown = thermosDisplay();
  const y: number = H - DISC_SINK_CM + DISC_DOME_CM + 0.02;
  const ringStrokes = shown.rings.flatMap((c) =>
    Array.from({ length: 16 }, (_, i) => {
      const a: number = (i / 16) * Math.PI * 2;
      const b: number = ((i + 1) / 16) * Math.PI * 2;
      return { x0: c.x + c.r * Math.cos(a), y0: c.y + c.r * Math.sin(a), x1: c.x + c.r * Math.cos(b), y1: c.y + c.r * Math.sin(b), widthCm: c.widthCm };
    }),
  );
  const display = new THREE.Mesh(strokesGeometry([...shown.strokes, ...ringStrokes], y), led);
  display.name = THERMOS_MESH.display;
  group.add(display);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(shown.dot.r * MUG_UNIT_PER_CM, 20), green);
  dot.rotation.x = -Math.PI / 2;
  dot.position.set(shown.dot.x * MUG_UNIT_PER_CM, y * MUG_UNIT_PER_CM, shown.dot.y * MUG_UNIT_PER_CM);
  dot.name = THERMOS_MESH.dot;
  group.add(dot);
  return group;
}

/** Views of the 3D thermos: standing, close to an upright design, or lying lid to the left (along text reads normally). */
export type ThermosView = "front" | "close" | "lying";

/** A stretch of the print, from its lid end (cm). */
export type ThermosRange = { fromCm: number; toCm: number };

/** Half-extents the camera must fit (scene units). */
export function thermosFrameHalfExtents(view: ThermosView = "front", range: ThermosRange | null = null): { halfHeight: number; halfWidth: number } {
  const u: number = MUG_UNIT_PER_CM;
  if (view === "lying") return { halfHeight: (THERMOS_RADIUS_CM + 1.2) * u, halfWidth: (THERMOS.heightCm / 2 + 0.7) * u };
  if (view === "close") return { halfHeight: Math.min(THERMOS.heightCm / 2, Math.max(3.4, (range ? range.toCm - range.fromCm : 5) / 2 + 1)) * u, halfWidth: (THERMOS_RADIUS_CM + 0.2) * u };
  return { halfHeight: (THERMOS.heightCm / 2 + 0.7) * u, halfWidth: (THERMOS_RADIUS_CM + 0.5) * u };
}

/** How far the centred thermos must move up for the middle of this stretch of its print to sit at the origin (scene units). */
export function thermosRangeOffset(print: ThermosPrint, range: ThermosRange | null): number {
  const l: ThermosLabelPlacement = thermosLabelPlacement(print);
  const midCm: number = range ? (range.fromCm + range.toCm) / 2 : print.heightCm / 2;
  return (THERMOS.heightCm / 2) * MUG_UNIT_PER_CM - (l.centerY + l.height / 2 - midCm * MUG_UNIT_PER_CM);
}

/** Floor and contact shadow of the studio (the thermos centred on its middle): standing on its foot or lying on its side. */
export function thermosStage(lying = false): { floorY: number; shadowScale: number; shadowFar: number } {
  if (lying) return { floorY: -THERMOS_RADIUS_CM * MUG_UNIT_PER_CM, shadowScale: THERMOS.heightCm * 1.5 * MUG_UNIT_PER_CM, shadowFar: THERMOS.diameterCm * MUG_UNIT_PER_CM };
  return {
    floorY: (-THERMOS.heightCm / 2) * MUG_UNIT_PER_CM,
    shadowScale: THERMOS.diameterCm * 2.6 * MUG_UNIT_PER_CM,
    shadowFar: THERMOS.heightCm * 0.5 * MUG_UNIT_PER_CM,
  };
}
