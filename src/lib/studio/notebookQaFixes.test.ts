import { describe, expect, it } from "vitest";
import { nodeMeasure } from "./cardTestKit";
import { layerBounds, type StudioShapeLayer, type StudioTextLayer } from "./document";
import { STUDIO_PRODUCT_PRINTS } from "./productPrints.testdata";
import { contrastRatio } from "./contrast";
import { evaluateStudioQuality } from "./quality";
import { notebookStrapZoneMm, studioSurfaces } from "./surfaces";
import { instantiateStudioTemplate, studioTemplateById } from "./templates";
import { fitDocTexts, textInkBox } from "./textFit";
import { initialsOf } from "./thermosText";
import { studioVerifyNotes } from "./verifyChecklist";
import { printedSurface, samplesNotPrinted } from "./walkInPrint";

/** Live QA of the notebook templates, 2026-12-16. */
const RED = "#9b1c2c";
const sizes = [undefined, ...STUDIO_PRODUCT_PRINTS.notebook];

describe("notebook covers on anvi.md: an untouched sample is not printed (as on print.anvi.md)", () => {
  const specs = studioSurfaces("notebook");
  const doc = instantiateStudioTemplate(studioTemplateById("nb-profession")!, "notebook", specs, "ro", { name: "Victoria Ivanova" }, RED);
  const title = doc.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text" && l.bind === "title")!;

  it("the profession sample is left out of the picture / print file and listed under «Не печатается»", () => {
    expect(title.placeholder).toBe(true);
    expect(samplesNotPrinted(specs[0], doc.templateId)).toBe(true);
    expect(printedSurface(doc.surfaces[0]!).layers.some((l) => l.id === title.id)).toBe(false);
    const notes = studioVerifyNotes(doc);
    expect(notes.samples).toEqual([]);
    expect(notes.notPrinted.map((n) => n.text)).toContain("MEDIC STOMATOLOG");
    // No «sample left, prints like this» warning; the typed name is enough to order.
    const codes = evaluateStudioQuality(doc, specs, { productColorHex: RED }).map((i) => i.code);
    expect(codes).not.toContain("textPlaceholder");
    expect(codes).not.toContain("textNeeded");
  });

  it("nothing typed at all: the text is asked for (red), like on a walk-in page", () => {
    const bare = instantiateStudioTemplate(studioTemplateById("nb-signature")!, "notebook", specs, "ro", {}, RED);
    expect(evaluateStudioQuality(bare, specs, { productColorHex: RED }).some((i) => i.code === "textNeeded" && i.level === "red")).toBe(true);
  });

  it("old templates keep anvi.md's behaviour (sample printed, listed as such); gallery thumbnails keep their samples", () => {
    const old = instantiateStudioTemplate(studioTemplateById("xmas-snow")!, "notebook", specs, "ro", {}, RED);
    expect(samplesNotPrinted(specs[0], old.templateId)).toBe(false);
    expect(studioVerifyNotes(old).samples.length).toBeGreaterThan(0);
    expect(samplesNotPrinted({ walkIn: false }, doc.templateId)).toBe(false);
    expect(samplesNotPrinted({ walkIn: true }, old.templateId)).toBe(true);
  });
});

describe("notebook: nothing under the elastic band", () => {
  it("the band zone is ≈ 1.5 cm on A5", () => {
    expect(notebookStrapZoneMm(148)).toBeGreaterThanOrEqual(15);
    expect(notebookStrapZoneMm(148)).toBeLessThan(17);
  });

  it("long names and professions shrink into the template's box (≤ 0.78 of the width), clear of the band", () => {
    const cases: [string, Record<string, string>][] = [
      ["nb-signature", { name: "Alexandra Constantinescu-Vasilescu" }],
      ["nb-profession", { name: "Alexandra Constantinescu", title: "PROFESOARĂ DE MATEMATICĂ" }],
      ["nb-monogram", { name: "Alexandra Constantinescu-Vasilescu" }],
      ["nb-photo-title", { name: "Alexandra Constantinescu-Vasilescu" }],
      ["xmas-snow", { name: "Familia Constantinescu-Vasilescu" }],
    ];
    for (const print of sizes) {
      const specs = studioSurfaces("notebook", print);
      for (const [id, fields] of cases) {
        const doc = fitDocTexts(instantiateStudioTemplate(studioTemplateById(id)!, "notebook", specs, "ro", fields, "#e8d1a6"), nodeMeasure, "all");
        const s = doc.surfaces[0]!;
        const zone: number = notebookStrapZoneMm(s.widthMm);
        for (const l of s.layers.filter((x): x is StudioTextLayer => x.kind === "text" && !x.hidden)) {
          const ink = textInkBox(l);
          const tag = `${id} ${s.widthMm}mm «${l.text}»`;
          expect(ink.x + ink.w, tag).toBeLessThanOrEqual(s.widthMm - zone + 0.5);
          expect(ink.x, tag).toBeGreaterThanOrEqual(zone - 0.5);
          expect(ink.w / s.widthMm, tag).toBeLessThanOrEqual(0.8);
        }
      }
    }
  });

  it("old templates' small figures (hearts, snowflakes) move out of the band zone; the thermos / mug are untouched", () => {
    for (const print of sizes) {
      const specs = studioSurfaces("notebook", print);
      for (const id of ["love-hearts", "xmas-snow", "bday-balloons", "bday-kids-stars"]) {
        const s = instantiateStudioTemplate(studioTemplateById(id)!, "notebook", specs, "ro", {}, RED).surfaces[0]!;
        const edge: number = s.widthMm - notebookStrapZoneMm(s.widthMm);
        for (const l of s.layers.filter((x): x is StudioShapeLayer => x.kind === "shape" && x.w < s.widthMm * 0.3)) {
          const b = layerBounds(l);
          expect(b.x + b.w, `${id} ${s.widthMm}mm ${l.shape}`).toBeLessThanOrEqual(edge + 0.01);
        }
      }
    }
    // A mug keeps the template's layout (hearts near the edge are fine there).
    const mug = instantiateStudioTemplate(studioTemplateById("love-hearts")!, "mug", studioSurfaces("mug"), "ro", {}, "#ffffff").surfaces[0]!;
    expect(mug.layers.some((l) => l.kind === "shape" && (layerBounds(l).x + layerBounds(l).w) / mug.widthMm > 0.88)).toBe(true);
  });
});

describe("monogram initials", () => {
  it("three names: the first and the last («Ana Maria Popescu» → AP)", () => {
    expect(initialsOf("Ana Maria Popescu")).toBe("AP");
    expect(initialsOf("Ana Maria")).toBe("AM");
    expect(initialsOf("Ana-Maria")).toBe("AM");
    expect(initialsOf("Alexandra Constantinescu-Vasilescu")).toBe("AC");
    expect(initialsOf("Анна Мария Попова")).toBe("АП");
    const doc = instantiateStudioTemplate(studioTemplateById("nb-monogram")!, "notebook", studioSurfaces("notebook"), "ro", { name: "Ana Maria Popescu" }, RED);
    expect(doc.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text" && l.name === "initial")?.text).toBe("AP");
  });
});

describe("notebook auto-ink: a decoration keeps its colour only while it reads (≥ 3:1, text ≥ 4.5:1)", () => {
  const surface = (id: string, cover: string) => instantiateStudioTemplate(studioTemplateById(id)!, "notebook", studioSurfaces("notebook"), "ro", {}, cover).surfaces[0]!;
  /** Every automatic ink on the bare cover reads on it. */
  const allRead = (id: string, cover: string) => {
    for (const l of surface(id, cover).layers) {
      if ((l.kind !== "text" && l.kind !== "shape") || !l.autoInk) continue;
      const c: string = l.kind === "text" ? l.color : (l.fill ?? l.stroke)!;
      expect(contrastRatio(c, cover), `${id} on ${cover}: ${l.kind} ${c}`).toBeGreaterThanOrEqual(l.kind === "text" ? 4.5 : 3);
    }
  };

  it("red cover: the round frames of beauty-salon and wedding-gold are not gold (white / readable)", () => {
    for (const cover of ["#b63935", "#a3202a", "#dc002e"]) {
      for (const id of ["beauty-salon", "wedding-gold"]) {
        allRead(id, cover);
        const frames = surface(id, cover).layers.filter((l): l is StudioShapeLayer => l.kind === "shape" && l.shape === "ellipse");
        expect(frames.length, id).toBeGreaterThan(0);
        for (const f of frames) expect(contrastRatio((f.stroke ?? f.fill)!, cover), `${id} ${cover}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("turquoise cover: medical-cross does not melt into the cover", () => {
    for (const cover of ["#1fa5a5", "#17a2b8", "#40c4c4"]) allRead("medical-cross", cover);
  });

  it("light FRUTI covers: the balloons stay several colours", () => {
    for (const cover of ["#ece8dd", "#eae4e8"]) {
      const f = surface("bday-balloons", cover).layers.filter((l): l is StudioShapeLayer => l.kind === "shape" && l.shape === "balloon").map((l) => l.fill!.toLowerCase());
      expect(new Set(f).size, cover).toBeGreaterThanOrEqual(3);
      expect(f, cover).toContain("#e5484d");
      allRead("bday-balloons", cover);
    }
  });
});
