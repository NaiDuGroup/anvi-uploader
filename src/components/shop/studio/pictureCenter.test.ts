import { describe, expect, it } from "vitest";
import { studioSurfaces } from "@/lib/studio/surfaces";
import { instantiateStudioTemplate, studioTemplateById } from "@/lib/studio/templates";
import { pictureCenterMm } from "./StudioProductPicture";

describe("a still picture of a design", () => {
  it("«Continui designul început?» and the cart look at a side with the name, not at the gap between the two", () => {
    const specs = studioSurfaces("mug", { widthCm: 21, heightCm: 9.6, dpi: 300 });
    for (const id of ["mug-retro", "mug-capsuni", "mug-floare"]) {
      const doc = instantiateStudioTemplate(studioTemplateById(id)!, "mug", specs, "ro", { name: "Alexandrina" }, "#ffffff");
      const at = pictureCenterMm(doc, specs[0]!, { kind: "mug", wrapRadiusMm: 41 })!;
      expect(Math.min(Math.abs(at - 56), Math.abs(at - 154)), id).toBeLessThan(12);
    }
    expect(pictureCenterMm({ surfaces: [] }, { widthMm: 45 }, { kind: "pen" })).toBeUndefined();
  });
});
