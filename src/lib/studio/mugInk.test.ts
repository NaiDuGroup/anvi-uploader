import { describe, expect, it } from "vitest";
import { contrastRatio, isNearWhite } from "./contrast";
import type { StudioDoc, StudioTextLayer } from "./document";
import { isMagicMugText } from "./magicMug";
import { inkOver, printableColors, whiteOnMug } from "./mugInk";
import { studioMugLook } from "./mugLook";
import { photoLayoutsFor } from "./photoLayouts";
import { evaluateStudioQuality, studioInkFor } from "./quality";
import { studioSurfaces } from "./surfaces";
import { instantiateStudioTemplate, studioTemplatesFor } from "./templates";

const SUBLI = { simpleKind: "mug" as const };
const UV = { simpleKind: "uvItem" as const };
/** Bodies of the coloured sublimation mugs on the stock: gold, silver, glitter, marble. */
const BODIES = ["#c9a33a", "#c4c6c8", "#a98307", "#0e97c6", "#bebebe", "#f3a6b6", "#a6a6a6"];
const specsOn = (body: string) => studioSurfaces("mug").map((s) => ({ ...s, whiteAs: whiteOnMug("mug", SUBLI, body) }));
const texts = (d: StudioDoc) => d.surfaces[0]!.layers.filter((l): l is StudioTextLayer => l.kind === "text");

describe("white on mugs", () => {
  it("is the body's colour on a coloured sublimation mug only", () => {
    for (const b of BODIES) expect(whiteOnMug("mug", SUBLI, b)).toBe(b);
    expect(whiteOnMug("mug", SUBLI, "#ffffff")).toBeUndefined();
    expect(whiteOnMug("mug", SUBLI, "#f5f5f0")).toBeUndefined();
    // BUKS black, RADEK, AKEBIA: UV prints white.
    expect(whiteOnMug("mug", UV, "#1b1b1f")).toBeUndefined();
    expect(whiteOnMug("notebook", SUBLI, "#1b1b1f")).toBeUndefined();
    expect(whiteOnMug("thermos", null, "#1b1b1f")).toBeUndefined();
  });

  it("the ink lies over the body", () => {
    expect(inkOver("#ffffff", "#c9a33a")).toBe("#c9a33a");
    expect(inkOver("#000000", "#c9a33a")).toBe("#000000");
    expect(inkOver("#ff0000", "#c9a33a")).toBe("#c90000");
  });

  it("no template puts white straight on such a body, and its texts can be read there", () => {
    for (const body of BODIES) {
      const specs = specsOn(body);
      for (const tpl of [...photoLayoutsFor("mug"), ...studioTemplatesFor("mug", { body })]) {
        const doc = instantiateStudioTemplate(tpl, "mug", specs, "ru", {}, body);
        expect(doc.surfaces[0]!.background, tpl.id).toBeNull();
        for (const i of evaluateStudioQuality(doc, specs, { productColorHex: body })) expect(i.code === "lowContrast" && i.level === "red", `${tpl.id} on ${body}`).toBe(false);
        for (const t of texts(doc).filter((x) => isNearWhite(x.color))) {
          // Light text only on a dark figure of the template, where it comes out in the body colour.
          const under = doc.surfaces[0]!.layers.find((l) => l.kind === "shape" && l.fill && l.x <= t.x + t.w / 2 && l.x + l.w >= t.x + t.w / 2 && l.y <= t.y + t.h / 2 && l.y + l.h >= t.y + t.h / 2);
          expect(under, `${tpl.id}: ${t.text}`).toBeTruthy();
        }
      }
    }
  });

  it("white is never picked or offered there", () => {
    const [spec] = specsOn("#1b1b1f");
    const s = { ...spec!, layers: [] };
    expect(studioInkFor(s, { x: 0, y: 0, w: 10, h: 10 }, "#1b1b1f")).toBe("#ffffff");
    expect(studioInkFor(s, { x: 0, y: 0, w: 10, h: 10 }, "#1b1b1f", spec)).toBe("#14213d");
    expect(printableColors(["#ffffff", "#faf3dc", "#14213d"], spec!)).toEqual(["#14213d"]);
    expect(printableColors(["#ffffff", "#14213d"], {})).toEqual(["#ffffff", "#14213d"]);
  });

  it("white letters typed on gold are stopped; a UV mug keeps them", () => {
    const body = "#c9a33a";
    const specs = specsOn(body);
    const doc = instantiateStudioTemplate(photoLayoutsFor("mug")[0]!, "mug", specs, "ro", { name: "Ana" }, body);
    const white: StudioDoc = { ...doc, surfaces: doc.surfaces.map((x) => ({ ...x, layers: x.layers.map((l) => (l.kind === "text" ? { ...l, color: "#ffffff" } : l)) })) };
    const low = (d: StudioDoc, sp: ReturnType<typeof studioSurfaces>, b: string) => evaluateStudioQuality(d, sp, { productColorHex: b }).find((i) => i.code === "lowContrast")?.level;
    expect(low(doc, specs, body)).toBeUndefined();
    expect(low(white, specs, body)).toBe("red");
    expect(low(white, studioSurfaces("mug"), "#1b1b1f")).toBeUndefined();
  });

  it("a UV mug's templates are drawn as before", () => {
    const uv = studioSurfaces("mug");
    for (const tpl of studioTemplatesFor("mug", { body: "#1b1b1f" })) {
      const shape = (d: StudioDoc) => d.surfaces[0]!.layers.map((l) => (l.kind === "text" ? l.color : l.kind === "shape" ? l.fill : null));
      const on = instantiateStudioTemplate(tpl, "mug", uv, "ru", {}, "#1b1b1f");
      expect(shape(on)).toEqual(shape(instantiateStudioTemplate(tpl, "mug", uv.map((s) => ({ ...s, whiteAs: undefined })), "ru", {}, "#1b1b1f")));
      for (const t of texts(on)) if (contrastRatio(t.color, "#1b1b1f")! < 1.2) throw new Error(`${tpl.id} unreadable`);
    }
  });
});

describe("heat-changing mugs", () => {
  it("are told by name or SKU, in one place", () => {
    for (const t of ["CTMM-320", "CNC-320", "CMNMI-320", "CTMS-320", "cnc-320", "Cană termo-magică", "Кружка-хамелеон", "cana-magica"]) expect(isMagicMugText(t), t).toBe(true);
    for (const t of ["CAU-320", "Полностью чёрная кружка", "CNC-3201", "S1-KB-320", null]) expect(isMagicMugText(t), String(t)).toBe(false);
  });

  it("the black one shows the design on white when hot, its coating when cold", () => {
    const item = { sku: "CNC-320", bodyColorHex: "#1c1c1c", handleColorHex: "#1c1c1c", innerColorHex: "#1c1c1c" };
    expect(studioMugLook(item)).toMatchObject({ bodyHex: "#ffffff", magic: true, coldBodyHex: "#1c1c1c", innerHex: "#1c1c1c", handleHex: "#1c1c1c" });
    expect(studioMugLook(item, { state: "cold" }).bodyHex).toBe("#1c1c1c");
  });

  it("the glitter thermo mug is black when cold and white when hot, whichever of the two its card says", () => {
    for (const card of ["#ffffff", "#1c1c1c"]) {
      const item = { sku: "CTMS-320", finish: "glitter", bodyColorHex: card, handleColorHex: card, innerColorHex: null, rimColorHex: null };
      expect(studioMugLook(item), card).toMatchObject({ magic: true, finish: "glitter", bodyHex: "#ffffff", handleHex: "#1c1c1c", innerHex: "#ffffff", coldBodyHex: "#1c1c1c" });
      expect(studioMugLook(item, { state: "cold" }), card).toMatchObject({ bodyHex: "#1c1c1c", handleHex: "#1c1c1c", innerHex: "#ffffff" });
    }
  });
});
