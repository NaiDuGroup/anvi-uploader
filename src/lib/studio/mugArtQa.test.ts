import { createCanvas, loadImage } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { nodeMeasure, registerCardFonts, renderCardSide } from "./cardTestKit";
import { removeLayer, type StudioDoc, type StudioImageLayer, type StudioTextLayer } from "./document";
import { MUG_ART_TEMPLATES } from "./mugArtTemplates";
import { mugLookKey, studioMugLook } from "./mugLook";
import { PATCH_MUG_HEX, patchMugShell } from "./patchMug";
import { removePhotoSpot, setSlotPhoto, setSlotText } from "./personalise";
import { evaluateStudioQuality } from "./quality";
import { studioSurfaces, type StudioSurfaceSpec } from "./surfaces";
import { designFitsBody, instantiateStudioTemplate, studioOccasionsFor, studioTemplateById, studioTemplatesFor } from "./templates";
import { fitDocTexts, textInkBox } from "./textFit";

/** Defects of the independent live test (2026-12-28), one check each. */

type Lang = "ro" | "ru";
const SIZES = [[21, 9.6], [21, 7], [17, 7]] as const;
const sized = ([w, h]: readonly [number, number]): StudioSurfaceSpec[] => studioSurfaces("mug", { widthCm: w, heightCm: h, dpi: 300 });
const specs = sized(SIZES[0]);
const walkIn = specs.map((s) => ({ ...s, walkIn: true }));
const fit = (d: StudioDoc, on = specs): StudioDoc => fitDocTexts(d, nodeMeasure, "all", on);
const make = (id: string, lang: Lang = "ro", name = "", on = specs): StudioDoc => fit(instantiateStudioTemplate(studioTemplateById(id)!, "mug", on, lang, name ? { name } : {}, "#ffffff"), on);
const texts = (d: StudioDoc): StudioTextLayer[] => d.surfaces[0]!.layers.filter((l): l is StudioTextLayer => l.kind === "text");
const photos = (d: StudioDoc): StudioImageLayer[] => d.surfaces[0]!.layers.filter((l): l is StudioImageLayer => l.kind === "image");
const found = (d: StudioDoc, on: StudioSurfaceSpec[] = specs) => evaluateStudioQuality(d, on).map((i) => `${i.level}:${i.code}`);
const pixels = async (d: StudioDoc, on: StudioSurfaceSpec, widthPx = 1050) => {
  const im = await loadImage(renderCardSide(d, on, { widthPx, asPrinted: true }));
  const c = createCanvas(im.width, im.height);
  const ctx = c.getContext("2d");
  ctx.drawImage(im, 0, 0);
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  return { k: im.width / on.widthMm, at: (x: number, y: number): [number, number, number] => { const i = (Math.floor(y) * im.width + Math.floor(x)) * 4; return [data[i]!, data[i + 1]!, data[i + 2]!]; } };
};

beforeAll(() => registerCardFonts());

describe("a black mug with a white print patch", () => {
  const card = { sku: "CASDAS-320", nameRo: "cana neagra", nameRu: "cana neagra", nameEn: "cana neagra", bodyColorHex: "#f5f5f0", handleColorHex: "#a8a29e", innerColorHex: "#f5f5f0", rimColorHex: "#f5f5f0" };

  it("is not a white mug: no template for white ones, and it looks black round the print", () => {
    const shell = patchMugShell(card);
    expect(shell).toBe(PATCH_MUG_HEX);
    expect(studioTemplatesFor("mug", { body: shell }).filter((t) => t.whiteOnly)).toEqual([]);
    expect(studioOccasionsFor("mug", shell)).not.toContain("fun");
    expect(designFitsBody(make("mug-retro"), shell)).toBe(false);
    const look = studioMugLook(card);
    expect([look.bodyHex, look.handleHex, look.innerHex, look.rimHex]).toEqual(Array(4).fill(PATCH_MUG_HEX));
    expect(mugLookKey(look)).not.toBe(mugLookKey(studioMugLook({ ...card, sku: "X", nameRo: "Cană albă", nameRu: "", nameEn: "" })));
  });

  it("is told from white, part-black and heat-changing mugs", () => {
    const named = (nameRo: string, more = {}) => patchMugShell({ ...card, sku: "NEW-1", nameRo, nameRu: "", nameEn: "", ...more });
    expect(named("Cană neagră")).toBe(PATCH_MUG_HEX);
    expect(named("Кружка чёрная 320 мл")).toBe(PATCH_MUG_HEX);
    for (const other of ["Cană albă / neagră", "Cană cu interior negru, neagră", "Кружка белая с чёрной ручкой", "Кружка с чёрным ободком", "Cană magică neagră", "KUMBO roșu", ""]) expect(named(other), other).toBeNull();
    // Colours somebody filled in are the mug's own.
    expect(named("Cană neagră", { bodyColorHex: "#ffffff" })).toBeNull();
    expect(patchMugShell(null)).toBeNull();
    expect(studioMugLook({ ...card, sku: "CNC-320" }).bodyHex).toBe("#ffffff");
  });
});

describe("a long second line", () => {
  const LONG = { ro: "foarte frumoasă și fericită în septembrie", ru: "самая красивая и счастливая в сентябре" } as const;
  /** Texts laid over a photo, speckles, stitches, grass stripes or a colour change on purpose: only their place counts. */
  const OVER_ART = new Set(["mug-revista", "mug-maine", "mug-cusatura", "mug-fotbal", "mug-melodie"]);

  it("stays in its place, and the drawing stays out of that place", async () => {
    for (const size of SIZES) {
      const on = sized(size);
      for (const t of MUG_ART_TEMPLATES) {
        const drawn = make(t.id, "ro", "", on);
        const bare = await pixels({ ...drawn, surfaces: drawn.surfaces.map((s) => ({ ...s, layers: s.layers.filter((l) => l.kind !== "text") })) }, on[0]!);
        for (const lang of ["ro", "ru"] as const) {
          const d = make(t.id, lang, "", on);
          for (const line of texts(d).filter((l) => l.bind !== "name" && l.fx?.k !== "columns")) {
            const next = texts(fit(setSlotText(d, line.id, `${line.text.split("\n")[0]} ${LONG[lang]}`), on)).find((l) => l.id === line.id)!;
            const where = `${t.id} ${size.join("×")} ${lang} «${line.text}»`;
            expect(next.w, where).toBeLessThanOrEqual(next.fitMm! + 0.05);
            // (A headline may lean on a petal: «mama».)
            if (OVER_ART.has(t.id) || line.sizePt > 30) continue;
            // The largest a line can be and still fill its place: that is where it would meet the drawing.
            let full = line;
            for (let words = line.text.split("\n")[0]!; full.autoSize == null && words.length < 80; words += "ne") full = texts(fit(setSlotText(d, line.id, words), on)).find((l) => l.id === line.id)!;
            const ink = textInkBox(full);
            const seen = new Map<string, number>();
            let all = 0;
            for (let y = ink.y * bare.k + 1; y < (ink.y + ink.h) * bare.k - 1; y++) {
              for (const side of [full.x, full.x + full.w - 3]) {
                for (let x = side * bare.k; x < (side + 3) * bare.k; x++) {
                  const p = bare.at(x, y).map((v) => v >> 5).join();
                  seen.set(p, (seen.get(p) ?? 0) + 1);
                  all++;
                }
              }
            }
            expect(Math.max(...seen.values()) / all, where).toBeGreaterThan(0.98);
          }
        }
      }
    }
  }, 60_000);

  it("warns when it gets hard to read, and says to make it shorter", () => {
    const d = make("mug-retro");
    const year = texts(d).find((l) => l.bind !== "name")!;
    const wrote = (words: string) => fit(setSlotText(d, year.id, words));
    expect(found(wrote("EDIȚIE LIMITATĂ · FABRICAT ÎN 1988")).filter((c) => /text(Long|Tiny)/.test(c))).toEqual([]);
    expect(found(wrote("EDIȚIE FOARTE LIMITATĂ DE COLECȚIE · 1988"))).toContain("yellow:textLong");
    // Once for both sides, and never a stop.
    expect(found(wrote("EDIȚIE FOARTE LIMITATĂ PENTRU COLECȚIONARI ȘI PRIETENI · 1988")).filter((c) => c.endsWith("textLong") || c.startsWith("red"))).toEqual(["yellow:textLong"]);
    // A shorter line gets its size back.
    const back = texts(fit(setSlotText(wrote("EDIȚIE FOARTE LIMITATĂ PENTRU COLECȚIONARI · 1988"), year.id, "1988"))).find((l) => l.id === year.id)!;
    expect(back.sizePt).toBe(year.sizePt);
  });
});

describe("what is left unwritten", () => {
  it("walk-in: the football shirt asks for its number; the year lines may stay out", () => {
    const d = make("mug-fotbal", "ro", "Robert");
    const number = texts(d).find((l) => l.text === "10")!;
    expect(evaluateStudioQuality(d, walkIn).filter((i) => i.level === "red").map((i) => [i.code, i.layerId])).toEqual([["textNeeded", number.id]]);
    expect(found(setSlotText(d, number.id, "7"), walkIn).filter((c) => c.startsWith("red"))).toEqual([]);
    for (const id of ["mug-retro", "mug-tati", "mug-floare"]) expect(found(make(id, "ro", "Robert"), walkIn).filter((c) => c.startsWith("red")), id).toEqual([]);
  });

  it("anvi.md: a wiped-out name is named once and does not stop the order", () => {
    for (const words of ["", "   "]) {
      const d = make("mug-angajat", "ro", "Mihai");
      const next = setSlotText(d, texts(d).find((l) => l.bind === "name")!.id, words);
      const items = evaluateStudioQuality(next, specs).filter((i) => i.code === "nameEmpty");
      expect(items.map((i) => i.level), JSON.stringify(words)).toEqual(["yellow"]);
      expect(found(next).filter((c) => c.startsWith("red"))).toEqual([]);
    }
    expect(found(make("mug-angajat", "ro", "Mihai"))).not.toContain("yellow:nameEmpty");
  });
});

describe("the magazine cover without a photo", () => {
  const drawnIn = (d: StudioDoc): number => d.surfaces[0]!.layers.filter((l) => l.kind === "shape" && l.art === "magazine-cat").length;

  it("gets its drawn cat on both sides from the form, on the one side in the editor", async () => {
    const d = make("mug-revista", "ro", "Pufi");
    expect(found(d).filter((c) => c === "red:photoEmpty")).toHaveLength(1);
    const bare = removePhotoSpot(d, photos(d)[0]!.id);
    expect(photos(bare)).toHaveLength(0);
    expect(drawnIn(bare)).toBe(2);
    expect(found(bare)).toEqual(found(setSlotPhoto(d, photos(d)[0]!.id, { src: { localId: "p", naturalW: 3000, naturalH: 3000 } })));
    // Under the shade and the words, where the photo was.
    expect(bare.surfaces[0]!.layers.map((l) => l.id)).toEqual(d.surfaces[0]!.layers.map((l) => l.id));
    const p = await pixels(bare, specs[0]!);
    const [r, g, b] = p.at((560 / 10) * p.k, (400 / 10) * p.k);
    expect(r > g && g > b && b < 120, `${r},${g},${b}`).toBe(true);
    const one = removeLayer(d, photos(d)[0]!.id);
    expect([drawnIn(one), photos(one).length]).toEqual([1, 1]);
    // The drawing itself can be taken away too.
    expect(drawnIn(removeLayer(bare, photos(d)[0]!.id))).toBe(1);
  });

  it("other photo spots just go", () => {
    for (const id of ["mug-melodie", "mug-ziar"]) {
      const d = make(id);
      expect(removePhotoSpot(d, photos(d)[0]!.id).surfaces[0]!.layers).toHaveLength(d.surfaces[0]!.layers.length - 2);
    }
  });
});
