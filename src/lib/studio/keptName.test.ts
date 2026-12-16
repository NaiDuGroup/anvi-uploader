import { describe, expect, it } from "vitest";
import { layerBounds, ptToMm, rectsIntersect, type Rect, type StudioDoc, type StudioShapeLayer, type StudioTextLayer } from "./document";
import { keepName, notShown, withKeptName } from "./keptName";
import { studioStartT } from "./i18n.start";
import { hasNamePlace, orderTemplatesForPhotos, renameInDoc, setSlotPhoto, setSlotText, switchTemplateKeepTyped } from "./personalise";
import { photoLayoutsFor } from "./photoLayouts";
import { evaluateStudioQuality } from "./quality";
import { specsForDoc, studioSurfaces } from "./surfaces";
import { instantiateStudioTemplate, notebookTemplateTier, studioTemplatesFor } from "./templates";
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

  // Told by points, not by the code under test: some of the name on the shape and some off it, or the shape's line through the name.
  const across = (l: StudioShapeLayer, r: Rect): boolean => {
    const a = ((l.rotation ?? 0) * Math.PI) / 180;
    const [cx, cy] = [l.x + l.w / 2, l.y + l.h / 2];
    const on = (x: number, y: number): boolean => {
      const u = ((x - cx) * Math.cos(a) + (y - cy) * Math.sin(a)) / (l.w / 2);
      const v = (-(x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)) / (l.h / 2);
      return l.shape === "ellipse" ? u * u + v * v <= 1 : Math.abs(u) <= 1 && Math.abs(v) <= 1;
    };
    const seen = new Set<boolean>();
    for (let i = 0; i <= 60; i++) for (let j = 0; j <= 20; j++) seen.add(on(r.x + (r.w * i) / 60, r.y + (r.h * j) / 20));
    if (seen.size === 2) return true;
    for (let i = 0; i < 400; i++) {
      const t = (i / 400) * 4;
      const [u, v] = l.shape === "ellipse" ? [Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2)] : t < 1 ? [2 * t - 1, -1] : t < 2 ? [1, 2 * t - 3] : t < 3 ? [5 - 2 * t, 1] : [-1, 7 - 2 * t];
      const [dx, dy] = [(u * l.w) / 2, (v * l.h) / 2];
      const [x, y] = [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
      if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return true;
    }
    return false;
  };

  it.each([["short", "Ян"], ["long", "Александра-Виктория Константинова"]])("a %s name never lies across the edge of a band, a frame or a figure, in any template", (_, name) => {
    const bad: string[] = [];
    let added = 0;
    for (const kind of KINDS)
      for (const t of all(kind)) {
        const d = open(kind, t.id, name);
        if (!d.kept) continue;
        const next = withKeptName(d, specsForDoc(specs(kind), d)[0]!, measure, "#ffffff");
        if (!next) continue;
        added++;
        const before = new Map(texts(d).map((l) => [l.id, l.text]));
        const own = texts(next).find((l) => before.get(l.id) !== l.text && l.by === "visitor")!;
        for (const l of next.surfaces[0]!.layers) if (l.kind === "shape" && !l.hidden && (l.fill || l.stroke) && across(l, layerBounds(own))) bad.push(`${kind} ${t.id}: ${l.shape}`);
      }
    expect(bad).toEqual([]);
    expect(added).toBeGreaterThan(3);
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

  it("the customer's own file has no template to go back to", () => {
    expect(studioStartT("ru")("keptNotPrinted", { what: "Имя: Зина" })).not.toContain("обратно");
    expect(studioStartT("ro")("keptNotPrinted", { what: "" })).not.toContain("înapoi");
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
      // A notebook keeps its tiers (cover designs, others, full-cover photos): the name sorts within each.
      const tiers = kind === "notebook" ? ([0, 1, 2] as const) : ([0] as const);
      const named = orderTemplatesForPhotos(all(kind), kind, 0, true);
      for (const tier of tiers) {
        const order = named.filter((t) => notebookTemplateTier(t, kind) === tier).map((t) => hasNamePlace(t, kind));
        expect(order, `${kind} ${tier}`).toEqual([...order].sort((a, b) => Number(b) - Number(a)));
      }
      expect(named.map((t) => notebookTemplateTier(t, kind))).toEqual(named.map((t) => notebookTemplateTier(t, kind)).sort());
      const plainOrder = [...all(kind)].map((t, i) => ({ t, i })).sort((a, b) => notebookTemplateTier(a.t, kind) - notebookTemplateTier(b.t, kind) || a.i - b.i).map((x) => x.t);
      expect(orderTemplatesForPhotos(all(kind), kind, 0)).toEqual(plainOrder);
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
