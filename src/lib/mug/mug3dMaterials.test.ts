import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { applyMugCeramicMaterials, MUG_HANDLE_BLEND_ATTR } from "./mug3dMaterials";
import { buildMug } from "./mugGeometry";
import { MUG_SHAPE_DEFAULTS } from "./mugShape";

function handleBaseColors(gradientColorHex: string | null) {
  const { group } = buildMug({ ...MUG_SHAPE_DEFAULTS, handleStyle: "heart" });
  applyMugCeramicMaterials(group, {
    bodyColorHex: "#ffffff",
    handleColorHex: "#c8102e",
    surface: { gradientColorHex, gradientHeightPct: 80 },
  });
  const handle = group.getObjectByName("Mug_Handle") as THREE.Mesh;
  const blend = handle.geometry.getAttribute(MUG_HANDLE_BLEND_ATTR);
  const color = handle.geometry.getAttribute("color");
  const pos = handle.geometry.getAttribute("position");
  // Lowest vertex with blend 0 = body-coloured base of the lower joint.
  let low = -1;
  for (let i = 0; i < blend.count; i++) {
    if (blend.getX(i) === 0 && (low < 0 || pos.getY(i) < pos.getY(low))) low = i;
  }
  return { handle, rgb: new THREE.Color(color.getX(low), color.getY(low), color.getZ(low)) };
}

describe("applyMugCeramicMaterials", () => {
  it("heart handle base takes the plain body colour", () => {
    const { handle, rgb } = handleBaseColors(null);
    expect(rgb.getHexString()).toBe("ffffff");
    expect((handle.material as THREE.MeshPhysicalMaterial).vertexColors).toBe(true);
  });

  it("heart handle base follows the body's bottom gradient, like the wall next to it", () => {
    const { rgb } = handleBaseColors("#0000ff");
    // Lower joint sits at ~36% of the height, inside an 80% gradient: tinted, not pure white or blue.
    expect(rgb.b).toBeGreaterThan(rgb.r);
    expect(rgb.r).toBeGreaterThan(0.05);
  });
});
