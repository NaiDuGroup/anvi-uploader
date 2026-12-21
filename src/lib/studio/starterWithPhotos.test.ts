import { beforeAll, describe, expect, it } from "vitest";
import { nodeMeasure, registerCardFonts } from "./cardTestKit";
import { emptyStudioDoc, type StudioDoc, type StudioImageSrc, type StudioKind, type StudioTextLayer } from "./document";
import { fillStarterPhotos, starterWithPhotos, switchTemplateKeepTyped } from "./personalise";
import { photoLayoutsFor } from "./photoLayouts";
import { initialSurfaceBases, studioSurfaces } from "./surfaces";
import { instantiateStudioTemplate, studioTemplatesFor, type StudioTemplate } from "./templates";
import { fitDocTexts } from "./textFit";

/**
 * The owner's bug (2026-12-21): with a photo and a name, the thumbnails of the
 * photo layouts showed the name in the middle, over the photo. The caption is
 * centred while a layout has no photo, and was not measured again once the
 * photos were in. A thumbnail must be the layout a click makes.
 */
const P = (n: number): StudioImageSrc => ({ localId: `img${n}`, naturalW: 1200, naturalH: 800, mime: "image/jpeg" });
const KINDS = ["mug", "notebook"] as const;
const CASES = [
  { name: "photo only", photos: [P(1)], fields: {} },
  { name: "photo + name", photos: [P(1)], fields: { name: "DUNAI" } },
  { name: "two photos + name", photos: [P(1), P(2)], fields: { name: "DUNAI" } },
  { name: "three photos + a long name", photos: [P(1), P(2), P(3)], fields: { name: "Мама Аня и папа Костя" } },
] as const;

const specsOf = (kind: StudioKind) => studioSurfaces(kind).map((s) => ({ ...s, walkIn: true }));
const refit = (kind: StudioKind) => (d: StudioDoc) => fitDocTexts(d, nodeMeasure, "all", specsOf(kind));
const start = (tpl: StudioTemplate, kind: StudioKind, fields: object) => refit(kind)(instantiateStudioTemplate(tpl, kind, specsOf(kind), "ru", fields, "#ffffff"));
/** `starterDoc`: what the thumbnail draws. */
const thumb = (tpl: StudioTemplate, kind: StudioKind, photos: readonly StudioImageSrc[], fields: object) => starterWithPhotos(start(tpl, kind, fields), photos, {}, refit(kind));
/** `pick`: what a click makes of an empty design. */
const picked = (tpl: StudioTemplate, kind: StudioKind, photos: readonly StudioImageSrc[], fields: object) => refit(kind)(fillStarterPhotos(start(tpl, kind, fields), photos, {}));
/** Layer ids are new each time: told by their order. */
const plain = (d: StudioDoc) => d.surfaces[0]!.layers.reduce((json, l, i) => json.replaceAll(l.id, `#${i}`), JSON.stringify(d.surfaces));
const caption = (d: StudioDoc) => d.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text" && l.room != null);
const centre = (l: StudioTextLayer) => [l.x + l.w / 2, l.y + l.h / 2] as const;

describe("a template with the customer's photos", () => {
  beforeAll(() => registerCardFonts());

  for (const kind of KINDS)
    for (const c of CASES)
      it(`${kind}, ${c.name}: every photo layout's thumbnail is the layout a click makes, the caption beside the photo`, () => {
        const { widthMm: W, heightMm: H } = specsOf(kind)[0]!;
        const layouts = photoLayoutsFor(kind);
        expect(layouts.length).toBeGreaterThan(8);
        for (const tpl of layouts) {
          const t = thumb(tpl, kind, c.photos, c.fields);
          expect(plain(t), tpl.id).toBe(plain(picked(tpl, kind, c.photos, c.fields)));
          const l = caption(t);
          if (!l) continue;
          expect(centre(l)[0], tpl.id).toBeCloseTo(l.room!.cx * W, 1);
          expect(centre(l)[1], tpl.id).toBeCloseTo(l.room!.cy * H, 1);
        }
      });

  it("«Панорама с текстом»: the name is white on the dark band again, not dark on the photo", () => {
    const tpl = photoLayoutsFor("mug").find((x) => x.id === "foto-panorama")!;
    expect(caption(start(tpl, "mug", { name: "DUNAI" }))!.color).toBe("#14213d");
    expect(caption(thumb(tpl, "mug", [P(1)], { name: "DUNAI" }))!.color).toBe("#ffffff");
  });

  it("without photos nothing changes (the same document)", () => {
    for (const tpl of photoLayoutsFor("mug")) {
      const d = start(tpl, "mug", { name: "DUNAI" });
      expect(starterWithPhotos(d, [], {}, () => { throw new Error("not needed"); }), tpl.id).toBe(d);
    }
  });

  it("templates of every product come out as a click makes them", () => {
    for (const kind of ["mug", "pen", "thermos", "notebook", "pillow", "puzzle", "mousepad"] as const)
      for (const tpl of studioTemplatesFor(kind)) expect(plain(thumb(tpl, kind, [P(1)], { name: "DUNAI" })), `${kind} ${tpl.id}`).toBe(plain(picked(tpl, kind, [P(1)], { name: "DUNAI" })));
  });

  it("the way through an empty design (`switchTemplateKeepTyped`) keeps the caption in the same place", () => {
    const empty = emptyStudioDoc("mug", initialSurfaceBases(specsOf("mug")));
    for (const tpl of photoLayoutsFor("mug")) {
      const via = refit("mug")(fillStarterPhotos(switchTemplateKeepTyped(empty, start(tpl, "mug", { name: "DUNAI" })), [P(1)], {}));
      const a = caption(via);
      const b = caption(thumb(tpl, "mug", [P(1)], { name: "DUNAI" }));
      expect(a && centre(a), tpl.id).toEqual(b && centre(b));
    }
  });
});
