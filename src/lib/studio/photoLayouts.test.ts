import { describe, expect, it } from "vitest";
import { buildMugTemplates } from "@/lib/mug/templates";
import { buildNotebookTemplates } from "@/lib/notebook/templates";
import { cmToPx } from "@/lib/printDimensions";
import { SHOP_LANGS } from "@/lib/storefront/i18n";
import type { StudioImageLayer, StudioTextLayer } from "./document";
import { removePhotoSpot, setSlotText } from "./personalise";
import { photoLayoutsFor } from "./photoLayouts";
import { evaluateStudioQuality } from "./quality";
import { studioSurfaces } from "./surfaces";
import { STUDIO_TEMPLATES, instantiateStudioTemplate, studioTemplatesFor } from "./templates";
import { TEXT_FIT_MIN_PT, fitDocTexts, type MeasureText } from "./textFit";
import { ptToMm } from "./document";

/** Letters 0.6 em wide. */
const measure: MeasureText = (l) => {
  const s = ptToMm(l.sizePt);
  const lines = l.text.split("\n");
  return { w: Math.max(...lines.map((x) => x.length)) * 0.6 * s, h: lines.length * s * l.lineHeight };
};
/** Every print size on the stock cards: mugs, A5, mini and square notebooks. */
const PRINTS = { mug: [[21, 9.6], [18.6, 7.2]], notebook: [[14.5, 21], [14, 21], [13.8, 18.2], [13.8, 18], [9.3, 14.3], [9.3, 7.2], [8, 17.7]] } as const;
const KINDS = ["mug", "notebook"] as const;

describe("photo layouts of the old /mug and /notebook pages", () => {
  it("every old layout is there", () => {
    expect(photoLayoutsFor("mug").map((t) => t.id).sort()).toEqual(buildMugTemplates().map((t) => `foto-${t.id.replace(/_/g, "-")}`).sort());
    expect(photoLayoutsFor("notebook").map((t) => t.id).sort()).toEqual(buildNotebookTemplates().map((t) => `foto-${t.id.replace(/_/g, "-")}`).sort());
    expect(photoLayoutsFor("pen")).toEqual([]);
    expect(photoLayoutsFor("thermos")).toEqual([]);
  });

  it("the photos are where the old editor printed them, at every print size", () => {
    for (const kind of KINDS) {
      for (const [widthCm, heightCm] of PRINTS[kind]) {
        const specs = studioSurfaces(kind, { widthCm, heightCm, dpi: 300 });
        const old = (kind === "mug" ? buildMugTemplates : buildNotebookTemplates)(cmToPx(widthCm, 300), cmToPx(heightCm, 300));
        for (const tpl of photoLayoutsFor(kind)) {
          const doc = instantiateStudioTemplate(tpl, kind, specs, "ro");
          const slots = old.find((o) => `foto-${o.id.replace(/_/g, "-")}` === tpl.id)!.photoSlots;
          const photos = doc.surfaces[0]!.layers.filter((l): l is StudioImageLayer => l.kind === "image");
          expect(photos).toHaveLength(slots.length);
          photos.forEach((p, i) => {
            const b = (slots[i]!.borderWidth ?? 0) / 2;
            const mm = (px: number) => (px / 300) * 25.4;
            for (const [got, want] of [[p.x, slots[i]!.x - b], [p.y, slots[i]!.y - b], [p.w, slots[i]!.width + 2 * b], [p.h, slots[i]!.height + 2 * b]] as const) expect(Math.abs(got - mm(want)), `${tpl.id} ${widthCm}×${heightCm}`).toBeLessThan(0.15);
            expect(p.mask).toBe(slots[i]!.mask ?? "rect");
          });
        }
      }
    }
  });

  it("a caption breaks into lines and stays in its place", () => {
    for (const kind of KINDS) {
      for (const [widthCm, heightCm] of PRINTS[kind]) {
        const specs = studioSurfaces(kind, { widthCm, heightCm, dpi: 300 });
        for (const tpl of photoLayoutsFor(kind)) {
          let doc = instantiateStudioTemplate(tpl, kind, specs, "ru");
          const t = doc.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text");
          if (!t) continue;
          doc = fitDocTexts(setSlotText(doc, t.id, "Лучшей маме на всём белом свете"), measure, "all");
          const f = doc.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.id === t.id)!;
          if (f.sizePt > TEXT_FIT_MIN_PT) {
            expect(f.w, tpl.id).toBeLessThanOrEqual(f.room!.w * widthCm * 10 + 0.1);
            expect(f.h, tpl.id).toBeLessThanOrEqual(f.room!.h * heightCm * 10 + 0.1);
          }
          // What was typed comes back to the field, and the same text again changes nothing.
          expect(f.typed ?? f.text).toBe("Лучшей маме на всём белом свете");
          expect(fitDocTexts(doc, measure, "all")).toBe(doc);
          // A shorter one is large again.
          const short = fitDocTexts(setSlotText(doc, t.id, "Мама"), measure, "all").surfaces[0]!.layers.find((l): l is StudioTextLayer => l.id === t.id)!;
          expect(short.sizePt).toBeGreaterThanOrEqual(f.sizePt);
        }
      }
    }
  });

  it("a size set by hand is kept", () => {
    const specs = studioSurfaces("mug");
    const tpl = photoLayoutsFor("mug").find((t) => t.id === "foto-photo-text")!;
    const doc = fitDocTexts(instantiateStudioTemplate(tpl, "mug", specs, "ro"), measure, "all");
    const bigger = { ...doc, surfaces: doc.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => (l.kind === "text" ? { ...l, sizePt: 50 } : l)) })) };
    const t = fitDocTexts(bigger, measure, "all").surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text")!;
    expect(t.sizePt).toBe(50);
  });

  it("an empty photo spot blocks, without the spot (and its polaroid card) the rest is printed", () => {
    const specs = studioSurfaces("mug");
    const tpl = photoLayoutsFor("mug").find((t) => t.id === "foto-polaroid-trio")!;
    let doc = instantiateStudioTemplate(tpl, "mug", specs, "ro", { name: "Ana" });
    expect(evaluateStudioQuality(doc, specs).filter((i) => i.code === "photoEmpty")).toHaveLength(3);
    for (const l of doc.surfaces[0]!.layers.filter((x) => x.kind === "image")) doc = removePhotoSpot(doc, l.id);
    expect(doc.surfaces[0]!.layers.map((l) => l.kind)).toEqual(["text"]);
    expect(evaluateStudioQuality(doc, specs).filter((i) => i.level === "red")).toEqual([]);
  });

  it("the name given before is the caption; white stays on the dark band", () => {
    const specs = studioSurfaces("mug");
    const text = (id: string, color: string) => instantiateStudioTemplate(photoLayoutsFor("mug").find((t) => t.id === id)!, "mug", specs, "ru", { name: "Анна" }, color).surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text")!;
    expect(text("foto-photo-text", "#ffffff")).toMatchObject({ text: "Анна", placeholder: false, color: "#14213d" });
    expect(text("foto-photo-text", "#1c1c1c").color).toBe("#ffffff");
    expect(text("foto-panorama", "#ffffff").color).toBe("#ffffff");
  });

  it("anvi.md's gallery does not have them", () => {
    for (const kind of KINDS) expect(studioTemplatesFor(kind).some((t) => t.id.startsWith("foto-"))).toBe(false);
    expect(STUDIO_TEMPLATES.some((t) => t.onBody || t.keepInk || t.layoutFor)).toBe(false);
    for (const t of photoLayoutsFor("mug")) for (const l of SHOP_LANGS) expect(t.name[l]).toBeTruthy();
  });
});
