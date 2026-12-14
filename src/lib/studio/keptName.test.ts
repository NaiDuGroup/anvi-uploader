import { describe, expect, it } from "vitest";
import { layerBounds, ptToMm, rectsIntersect, type StudioDoc, type StudioTextLayer } from "./document";
import { keepName, notShown, withKeptName } from "./keptName";
import { hasNamePlace, orderTemplatesForPhotos, renameInDoc, setSlotPhoto, setSlotText, switchTemplateKeepTyped } from "./personalise";
import { photoLayoutsFor } from "./photoLayouts";
import { evaluateStudioQuality } from "./quality";
import { specsForDoc, studioSurfaces } from "./surfaces";
import { instantiateStudioTemplate, studioTemplatesFor } from "./templates";
import { fitDocTexts, type MeasureText } from "./textFit";
import { printedSurface } from "./walkInPrint";

const KINDS = ["mug", "notebook", "thermos", "pillow"] as const;
type Kind = (typeof KINDS)[number];
const measure: MeasureText = (l) => {
  const s = ptToMm(l.sizePt);
  const lines = l.text.split("\n");
  return { w: Math.max(...lines.map((x) => x.length)) * 0.6 * s, h: lines.length * s * l.lineHeight };
};
const specs = (kind: Kind) => studioSurfaces(kind).map((s) => ({ ...s, walkIn: true }));
const all = (kind: Kind) => [...photoLayoutsFor(kind), ...studioTemplatesFor(kind)];
/** As «Дизайн» opens a template with a name given. */
const open = (kind: Kind, id: string, name = ""): StudioDoc => keepName(fitDocTexts(instantiateStudioTemplate(all(kind).find((t) => t.id === id)!, kind, specs(kind), "ru", name ? { name } : {}), measure, "all"), name);
const texts = (d: StudioDoc) => d.surfaces[0]!.layers.filter((l): l is StudioTextLayer => l.kind === "text");
const printed = (d: StudioDoc) => printedSurface(d.surfaces[0]!).layers.flatMap((l) => (l.kind === "text" ? [l.text.replace(/\s+/g, "").toLowerCase()] : []));

describe("a name the template has no place for", () => {
  it("is printed or said, in every template of every product", () => {
    const silent: string[] = [];
    for (const kind of KINDS)
      for (const t of all(kind)) {
        const d = open(kind, t.id, "Зина");
        if (!printed(d).some((x) => x.includes("зина")) && !notShown(d).some((x) => x.value === "Зина")) silent.push(`${kind} ${t.id}`);
        expect(notShown(d).length > 0, `${kind} ${t.id}`).toBe(!hasNamePlace(t, kind));
      }
    expect(silent).toEqual([]);
    expect(notShown(open("mug", "ny-gold", "Зина"))).toEqual([{ key: "name", value: "Зина" }]);
    expect(notShown(open("mug", "ny-gold"))).toEqual([]);
  });

  it("one tap puts it in a clear place the check has nothing against; a photo all over has none", () => {
    let added = 0;
    for (const kind of KINDS)
      for (const t of all(kind)) {
        const d = open(kind, t.id, "Зина");
        if (!d.kept) continue;
        const spec = specsForDoc(specs(kind), d)[0]!;
        const next = withKeptName(d, spec, measure, "#ffffff");
        if (!next) continue;
        added++;
        const own = texts(next).find((l) => l.text.replace(/\s+/g, "").toLowerCase() === "зина")!;
        expect(notShown(next), t.id).toEqual([]);
        // Nothing the page does to its texts afterwards changes it.
        expect(fitDocTexts(next, measure, "all"), t.id).toEqual(next);
        if (!own.bind) continue; // A sample of the template took it, at its own place.
        expect(next.surfaces[0]!.layers.filter((l) => l.kind !== "shape" && l.id !== own.id && rectsIntersect(layerBounds(l), layerBounds(own))), t.id).toEqual([]);
        expect(evaluateStudioQuality(fitDocTexts(next, measure, "all"), [spec], { productColorHex: "#ffffff" }).filter((i) => i.layerId === own.id), t.id).toEqual([]);
      }
    expect(added).toBeGreaterThan(0);
    expect(withKeptName(open("mug", "ny-gold", "Зина"), specs("mug")[0]!, measure, "#ffffff")).not.toBeNull();
    expect(withKeptName(open("mug", "foto-panorama-no-text", "Зина"), specs("mug")[0]!, measure, "#ffffff")).toBeNull();
  });

  it("takes the sample of «Люблю тебя», and stands under «С Новым годом»", () => {
    const hearts = withKeptName(open("mug", "love-hearts", "Зина"), specs("mug")[0]!, measure, "#ffffff")!;
    expect(texts(hearts)).toHaveLength(texts(open("mug", "love-hearts")).length);
    expect(printed(hearts)).toContain("зина");
    const gold = withKeptName(open("mug", "ny-gold", "Зина"), specs("mug")[0]!, measure, "#ffffff")!;
    const own = texts(gold).find((l) => l.bind === "name")!;
    expect(own.x + own.w / 2).toBeCloseTo(gold.surfaces[0]!.widthMm / 2, 0);
    expect(own.y).toBeGreaterThan(gold.surfaces[0]!.heightMm / 2);
  });

  it("also when a caption stands in the only place; written into it by hand it is not missing any more", () => {
    const d = open("mug", "foto-photo-text");
    const typed = setSlotText(d, texts(d)[0]!.id, "Любимой маме");
    const next = keepName(switchTemplateKeepTyped(typed, open("mug", "foto-text-photo", "Анна")), "Анна");
    expect(printed(next)).toEqual(["любимоймаме"]);
    expect(notShown(next)).toEqual([{ key: "name", value: "Анна" }]);
    expect(notShown(setSlotText(next, texts(next)[0]!.id, "Любимой маме Анна"))).toEqual([]);
    // Part of another word is not the name.
    expect(notShown(setSlotText(next, texts(next)[0]!.id, "Любимой Анначке"))).toHaveLength(1);
  });

  it("goes into the next template that has a place, and is gone when wiped out on «Дизайн»", () => {
    const d = open("mug", "ny-gold", "Зина");
    const next = switchTemplateKeepTyped(d, open("mug", "bday-balloons"));
    expect(printed(next)).toContain("зина");
    expect(notShown(next)).toEqual([]);
    expect(notShown(renameInDoc(d, "Зина", ""))).toEqual([]);
  });

  it("templates with a place for it come first, after what the photos ask for", () => {
    for (const kind of KINDS) {
      const order = orderTemplatesForPhotos(all(kind), kind, 0, true).map((t) => hasNamePlace(t, kind));
      expect(order, kind).toEqual([...order].sort((a, b) => Number(b) - Number(a)));
      expect(orderTemplatesForPhotos(all(kind), kind, 0)).toEqual(all(kind));
      const plain = orderTemplatesForPhotos(all(kind), kind, 1).length;
      expect(orderTemplatesForPhotos(all(kind), kind, 1, true)).toHaveLength(plain);
    }
  });
});

describe("a number as the caption", () => {
  it("takes the caption of the next layout, never the photo", () => {
    for (const kind of ["mug", "notebook"] as const)
      for (const from of photoLayoutsFor(kind))
        for (const to of photoLayoutsFor(kind)) {
          const a = open(kind, from.id);
          const cap = texts(a)[0];
          const b = open(kind, to.id);
          if (!cap || !texts(b)[0]) continue;
          const spot = a.surfaces[0]!.layers.find((l) => l.kind === "image")!;
          const typed = setSlotPhoto(setSlotText(a, cap.id, "30"), spot.id, { src: { localId: "p", naturalW: 4000, naturalH: 3000 } });
          const next = switchTemplateKeepTyped(typed, b);
          expect(texts(next).map((l) => l.text), `${from.id} → ${to.id}`).toEqual(["30"]);
          expect(texts(next)[0]!.id).toBe(texts(b)[0]!.id);
        }
  });

  it("does not take the place of a greeting", () => {
    const d = open("mug", "foto-photo-text");
    const next = switchTemplateKeepTyped(setSlotText(d, texts(d)[0]!.id, "30"), open("mug", "xmas-snow"));
    expect(printed(next)).toEqual(expect.arrayContaining(["30", "счастливогорождества!"]));
  });
});
