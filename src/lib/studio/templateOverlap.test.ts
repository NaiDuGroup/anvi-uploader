import { beforeAll, describe, expect, it } from "vitest";
import { nodeMeasure, registerCardFonts } from "./cardTestKit";
import type { Rect, StudioKind, StudioLayer, StudioTextLayer } from "./document";
import { studioSurfaces, type StudioSurfaceSpec } from "./surfaces";
import { instantiateStudioTemplate, studioTemplateById, studioTemplatesFor, type StudioTemplate } from "./templates";
import { fitDocTexts, textInkBox } from "./textFit";

/**
 * Russian (and English) words are longer than the Romanian ones a template was
 * drawn with: «С праздником!» stood on the photo, «С днём рождения,» on a
 * balloon (owner, 2026-12-21). No text of a template may touch its photo or
 * logo spot, in any language, on any size the product comes in.
 */
const LANGS = ["ro", "ru", "en"] as const;
const MUG_SIZES = [[21, 9.6], [21, 8], [17, 7]] as const;
const AREAS: [string, StudioKind, readonly StudioSurfaceSpec[]][] = [
  ...MUG_SIZES.map(([widthCm, heightCm]): [string, StudioKind, readonly StudioSurfaceSpec[]] => [`mug ${widthCm}×${heightCm}`, "mug", studioSurfaces("mug", { widthCm, heightCm, dpi: 300 })]),
  ...(["pillow", "notebook", "puzzle", "mousepad", "thermos", "pen"] as const).map((k): [string, StudioKind, readonly StudioSurfaceSpec[]] => [k, k, studioSurfaces(k)]),
];

/** A magazine cover: its words belong on the photo (white on a drawn shade). */
const ON_PHOTO = new Set(["mug-revista"]);

/** Do the letters come onto the layer (a circle by its round edge)? */
function touches(ink: Rect, o: StudioLayer): boolean {
  const w: number = Math.min(ink.x + ink.w, o.x + o.w) - Math.max(ink.x, o.x);
  const h: number = Math.min(ink.y + ink.h, o.y + o.h) - Math.max(ink.y, o.y);
  if (w < 0.5 || h < 0.5) return false;
  if (o.kind !== "image" || o.mask !== "circle") return true;
  const r: number = o.w / 2;
  const cx: number = o.x + r;
  const cy: number = o.y + r;
  return Math.hypot(Math.max(ink.x, Math.min(cx, ink.x + ink.w)) - cx, Math.max(ink.y, Math.min(cy, ink.y + ink.h)) - cy) < r - 0.3;
}

function clashes(tpl: StudioTemplate, kind: StudioKind, specs: readonly StudioSurfaceSpec[], on: (l: StudioLayer) => boolean): string[] {
  return LANGS.flatMap((lang) => {
    const doc = fitDocTexts(instantiateStudioTemplate(tpl, kind, specs, lang, { name: "Анна Мария" }, "#ffffff"), nodeMeasure, "all", specs);
    const layers = doc.surfaces[0]!.layers.filter((l) => !l.hidden);
    return layers
      .filter((l): l is StudioTextLayer => l.kind === "text")
      .flatMap((t) => layers.filter((o) => on(o) && touches(textInkBox(t), o)).map((o) => `${tpl.id} ${lang}: «${t.text}» on ${o.kind}`));
  });
}

describe("template texts stay off the pictures", () => {
  beforeAll(() => registerCardFonts());

  for (const [name, kind, specs] of AREAS)
    it(`${name}: no text on a photo or logo spot, in three languages`, () => {
      const all = studioTemplatesFor(kind).filter((t) => !t.onBody && !ON_PHOTO.has(t.id));
      expect(all.length).toBeGreaterThan(3);
      expect(all.flatMap((t) => clashes(t, kind, specs, (l) => l.kind === "image"))).toEqual([]);
    });

  it("mugs: the snowflakes and balloons stand beside the greeting", () => {
    for (const [name, kind, specs] of AREAS.filter((a) => a[1] === "mug"))
      for (const id of ["xmas-snow", "bday-balloons", "xmas-tree-photo"]) expect(clashes(studioTemplateById(id)!, kind, specs, (l) => l.kind === "shape"), name).toEqual([]);
  });
});
