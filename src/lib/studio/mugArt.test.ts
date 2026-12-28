import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { adaptStudioDoc } from "./adapt";
import { artColorAt, drawArt, STUDIO_ART_IDS, studioArt } from "./art";
import { nodeMeasure, registerCardFonts, renderCardSide } from "./cardTestKit";
import { duplicateLayer, fitDocToSurfaces, isWrapArt, parseStudioDoc, removeLayer, studioTextLayerSchema, updateLayer, type StudioDoc, type StudioImageLayer, type StudioTextLayer } from "./document";
import { STUDIO_FONTS, STUDIO_ONLY_FONTS } from "./fontCatalog";
import { MUG_ART_TEMPLATES } from "./mugArtTemplates";
import { bestMugViewCenter } from "./productMockup";
import { mugOpeningU } from "./mugViews";
import { fillStarterPhotos, personaliseSlots, removePhotoSpot, setSlotPhoto, setSlotText, switchTemplateKeepTyped, templatePhotoSlots } from "./personalise";
import { evaluateStudioQuality } from "./quality";
import { MUG_HANDLE_ZONE_MM, studioSurfaces, surfaceBase } from "./surfaces";
import { designFitsBody, instantiateStudioTemplate, studioOccasionsFor, studioTemplateById, studioTemplatesFor, templateKinds, type TplLayer } from "./templates";
import { fitDocTexts, textInkBox } from "./textFit";
import { columnsLine, stitchGrid } from "./textFx";
import { syncTwins } from "./twins";

const LANGS = ["ro", "ru", "en"] as const;
const SIZES = [{ widthCm: 21, heightCm: 9.6, dpi: 300 }, { widthCm: 21, heightCm: 7, dpi: 300 }, { widthCm: 17, heightCm: 7, dpi: 300 }];
const specs = studioSurfaces("mug", SIZES[0]);
const make = (id: string, lang: (typeof LANGS)[number] = "ro", name = "", on = specs): StudioDoc =>
  fitDocTexts(instantiateStudioTemplate(studioTemplateById(id)!, "mug", on, lang, name ? { name } : {}, "#ffffff"), nodeMeasure, "all", on);
const texts = (d: StudioDoc): StudioTextLayer[] => d.surfaces[0]!.layers.filter((l): l is StudioTextLayer => l.kind === "text");
const photos = (d: StudioDoc): StudioImageLayer[] => d.surfaces[0]!.layers.filter((l): l is StudioImageLayer => l.kind === "image");
const named = (d: StudioDoc): StudioTextLayer[] => texts(d).filter((t) => t.bind === "name");
const layersOf = (l: TplLayer[] | undefined): TplLayer[] => l ?? [];
const PHOTO = { localId: "p1", naturalW: 3000, naturalH: 3000 };

beforeAll(() => registerCardFonts());

describe("drawn mug templates", () => {
  it("are twenty-four, lead the mug gallery, and are for a white mug only", () => {
    expect(MUG_ART_TEMPLATES).toHaveLength(24);
    expect(studioTemplatesFor("mug").slice(0, 24).map((t) => t.id)).toEqual(MUG_ART_TEMPLATES.map((t) => t.id));
    expect(MUG_ART_TEMPLATES.slice(0, 8).map((t) => t.id)).toEqual(["cusatura", "retro", "capsuni", "pisici", "teckel", "fotbal", "lamai", "revista"].map((x) => `mug-${x}`));
    expect(new Set(MUG_ART_TEMPLATES.map((t) => t.id)).size).toBe(24);
    for (const t of MUG_ART_TEMPLATES) expect(templateKinds(t), t.id).toEqual(["mug"]);
    expect(studioTemplatesFor("mug", { body: "#f5f5f0" }).some((t) => t.whiteOnly)).toBe(true);
    for (const body of ["#000000", "#c0182c", "#c9a646"]) {
      const list = studioTemplatesFor("mug", { body });
      expect(list.some((t) => t.whiteOnly), body).toBe(false);
      expect(list.length).toBeGreaterThanOrEqual(20);
    }
  });

  it("give the new occasion chips only to products that have them", () => {
    expect(studioOccasionsFor("mug")).toEqual(expect.arrayContaining(["family", "fun", "xmas"]));
    expect(studioOccasionsFor("mug", "#000000")).not.toContain("fun");
    for (const kind of ["notebook", "pen", "thermos", "pillow"] as const) for (const o of studioOccasionsFor(kind)) expect(studioTemplatesFor(kind, { occasion: o }).length, `${kind} ${o}`).toBeGreaterThan(0);
    expect(studioOccasionsFor("notebook")).not.toContain("fun");
  });

  it("name only drawings that exist", () => {
    const used = new Set<string>();
    for (const t of MUG_ART_TEMPLATES) for (const l of layersOf(t.layouts.landscape)) for (const id of l.k === "shape" && l.shape === "art" ? [l.art] : l.k === "photo" ? [l.sampleArt] : []) used.add(id!);
    for (const id of used) expect(studioArt(id), id).not.toBeNull();
    expect([...used].sort()).toEqual([...STUDIO_ART_IDS].sort());
    expect(studioArt("constructor")).toBeNull();
    for (const id of STUDIO_ART_IDS) for (const p of studioArt(id)!.paths()) expect(p.d, id).not.toMatch(/NaN|undefined/);
  });

  for (const t of MUG_ART_TEMPLATES) {
    it(`${t.id}: opens clean in every language, name and size, texts clear of the handle`, () => {
      for (const print of SIZES) {
        const on = studioSurfaces("mug", print);
        for (const lang of LANGS) {
          for (const name of ["", "Ion", "Alexandrina", "Александра", "Maximilian", "Ștefan-Ionuț"]) {
            const at = `${print.heightCm} ${lang} ${name}`;
            const d = make(t.id, lang, name, on);
            expect(parseStudioDoc(d), at).not.toBeNull();
            const items = evaluateStudioQuality(d, on, { productColorHex: "#ffffff" }).filter((i) => i.code !== "textPlaceholder" && i.code !== "photoEmpty");
            expect(items, at).toEqual([]);
            for (const x of texts(d)) {
              const ink = textInkBox(x);
              expect(ink.x, `${at} ${x.text}`).toBeGreaterThanOrEqual(MUG_HANDLE_ZONE_MM);
              expect(ink.x + ink.w, `${at} ${x.text}`).toBeLessThanOrEqual(210 - MUG_HANDLE_ZONE_MM);
              expect(x.w, `${at} ${x.text}`).toBeLessThanOrEqual(x.fitMm! + 0.02);
            }
          }
        }
      }
    });
  }

  it("draw every letter from a font that has it", async () => {
    // A letter no file has comes out as the empty box of the first font: compare with one that surely has none.
    const family = new Set<string>(STUDIO_FONTS.map((f) => f.family));
    const used = new Set<string>(MUG_ART_TEMPLATES.flatMap((t) => texts(make(t.id)).map((x) => x.fontFamily)));
    for (const f of used) expect(family.has(f), f).toBe(true);
    const art = STUDIO_ONLY_FONTS.filter((f) => used.has(f.family));
    expect(art).toHaveLength(12);
    for (const f of art) {
      const base = texts(make("mug-retro"))[0]!;
      const ink = async (text: string): Promise<string> => {
        const l: StudioTextLayer = { ...base, fontFamily: f.family, text, stroke: undefined, fx: undefined, fitMm: undefined, x: 60, y: 30, w: 30, h: 30, sizePt: 60 };
        const d = { ...make("mug-retro"), surfaces: [{ ...surfaceBase(specs[0]!), background: "#ffffff", layers: [l] }] } as StudioDoc;
        const im = await loadImage(renderCardSide(d, specs[0]!, { widthPx: 420 }));
        const c = createCanvas(420, 192);
        c.getContext("2d").drawImage(im, 0, 0);
        return Buffer.from(c.getContext("2d").getImageData(0, 0, 420, 192).data).toString("base64");
      };
      const missing = await ink("\u0f00");
      const seen = new Set<string>();
      for (const c of "șțȘȚăâîĂÂÎжЖщёЯй") {
        const v = await ink(c);
        expect(v, `${f.family} ${c}`).not.toBe(missing);
        seen.add(v);
      }
      // (Capitals-only fonts draw both cases alike.)
      expect(seen.size, f.family).toBeGreaterThanOrEqual(10);
    }
  });

  it("keep the licence next to every font file", () => {
    const root = path.join(process.cwd(), "src/fonts");
    for (const d of readdirSync(root, { withFileTypes: true })) if (d.isDirectory()) expect(readFileSync(path.join(root, d.name, "OFL.txt"), "utf8"), d.name).toContain("SIL Open Font License".toUpperCase().slice(0, 3));
  });
});

describe("a name in its place", () => {
  it("shrinks for a long name and takes its size back for a short one", () => {
    const short = named(make("mug-retro", "ro", "Ion"))[0]!;
    const long = named(make("mug-retro", "ro", "Maximilian-Alexandru"))[0]!;
    expect(short.autoSize).toBeUndefined();
    expect(long.sizePt).toBeLessThan(short.sizePt);
    const d = make("mug-retro", "ro", "Maximilian-Alexandru");
    const back = fitDocTexts(setSlotText(d, named(d)[0]!.id, "Ion"), nodeMeasure, "all", specs);
    expect(named(back)[0]!.sizePt).toBeCloseTo(short.sizePt, 5);
    expect(named(back)[0]!.stroke!.widthMm).toBeCloseTo(short.stroke!.widthMm, 5);
    // The editor merges a fitted text over the old layer: the mark of the smaller size goes with it.
    expect(named(updateLayer(d, named(d)[0]!.id, named(back)[0]!))[0]!.autoSize).toBeUndefined();
  });

  it("holds a size set by hand", () => {
    const d = make("mug-retro", "ro", "Ion");
    const id = named(d)[0]!.id;
    const small = fitDocTexts(updateLayer(d, id, { sizePt: 20 }), nodeMeasure, "all", specs);
    expect(named(small)[0]!.sizePt).toBe(20);
    const huge = named(fitDocTexts(updateLayer(d, id, { sizePt: 400 }), nodeMeasure, "all", specs))[0]!;
    expect(huge.w).toBeLessThanOrEqual(huge.fitMm! + 0.02);
  });
});

describe("both sides of the mug", () => {
  it("take each other's words, look and size, and a step back is one step", () => {
    const d = make("mug-retro");
    const [a, b] = named(d) as [StudioTextLayer, StudioTextLayer];
    for (const [from, to] of [[a, b], [b, a]] as const) {
      const next = syncTwins(d, updateLayer(d, from.id, { text: "Vlad", placeholder: false, by: "visitor", color: "#112233" }));
      const other = texts(next).find((t) => t.id === to.id)!;
      expect(other).toMatchObject({ text: "Vlad", placeholder: false, by: "visitor", color: "#112233" });
      expect(other.x + other.w / 2).toBeCloseTo(to.x + to.w / 2, 5);
    }
    expect(syncTwins(d, d)).toBe(d);
    const moved = updateLayer(d, a.id, { x: a.x + 5 });
    expect(syncTwins(d, moved)).toBe(moved);
  });

  it("a copy, and a side left alone, are on their own", () => {
    const d = make("mug-retro");
    const [a, b] = named(d) as [StudioTextLayer, StudioTextLayer];
    const c = duplicateLayer(d, a.id);
    expect(texts(c).filter((t) => t.twin === a.twin)).toHaveLength(2);
    const one = syncTwins(d, removeLayer(d, b.id));
    expect(named(one)).toHaveLength(1);
  });

  it("the form asks once; the photo and the free words go to both", () => {
    const d = make("mug-revista");
    const slots = personaliseSlots(d);
    expect(slots.filter((s) => s.kind === "photo")).toHaveLength(1);
    expect(slots.filter((s) => s.kind === "text")).toHaveLength(5);
    expect(templatePhotoSlots(studioTemplateById("mug-revista")!, "mug").photos).toBe(1);
    expect(photos(fillStarterPhotos(d, [PHOTO, { ...PHOTO, localId: "p2" }])).map((p) => p.src?.localId)).toEqual(["p1", "p1"]);
    expect(photos(setSlotPhoto(d, photos(d)[1]!.id, { src: PHOTO })).every((p) => p.src)).toBe(true);
    expect(photos(removePhotoSpot(d, photos(d)[0]!.id))).toHaveLength(0);
    const f = make("mug-fotbal");
    const ten = texts(f).find((t) => t.text === "10")!;
    expect(texts(setSlotText(f, ten.id, "7")).filter((t) => t.text === "7")).toHaveLength(2);
  });

  it("an empty photo spot is reported once and stops the order", () => {
    const items = evaluateStudioQuality(make("mug-melodie"), specs).filter((i) => i.code === "photoEmpty");
    expect(items).toHaveLength(1);
    expect(items[0]!.level).toBe("red");
  });

  it("words and photo survive a change of template, each once", () => {
    let d = make("mug-melodie", "ro", "Ana");
    d = fillStarterPhotos(d, [PHOTO]);
    const next = switchTemplateKeepTyped(d, instantiateStudioTemplate(studioTemplateById("mug-revista")!, "mug", specs, "ro", {}, "#ffffff"));
    expect(photos(next).map((p) => p.src?.localId)).toEqual(["p1", "p1"]);
    expect(named(next).map((t) => t.text)).toEqual(["Ana", "Ana"]);
    const old = switchTemplateKeepTyped(next, instantiateStudioTemplate(studioTemplateById("xmas-tree-photo")!, "mug", specs, "ro", {}, "#ffffff"));
    expect(photos(old).filter((p) => p.src)).toHaveLength(1);
    expect(texts(old).filter((t) => t.text === "Ana")).toHaveLength(1);
  });

  it("the 3D mug opens on the first side", () => {
    expect(mugOpeningU(make("mug-retro"), specs[0]!)).toBeCloseTo(560 / 2100, 1);
  });
});

describe("the drawing on another product", () => {
  it("covers a mug of another height edge to edge", () => {
    const to = studioSurfaces("mug", SIZES[1]);
    const d = fitDocToSurfaces(make("mug-tati", "ro", "Alexandrina"), to.map(surfaceBase));
    expect(d.surfaces[0]!.layers[0]).toMatchObject({ x: 0, y: 0, w: 210, h: 70 });
    const fitted = fitDocTexts(d, nodeMeasure, "all", to);
    expect(evaluateStudioQuality(fitted, to).filter((i) => i.level === "red")).toEqual([]);
  });

  it("stays behind on a notebook or a pen: one side, readable", () => {
    for (const t of MUG_ART_TEMPLATES) {
      for (const kind of ["notebook", "pen"] as const) {
        const to = studioSurfaces(kind);
        const d = adaptStudioDoc(make(t.id, "ro", "Ana"), kind, to, { productColorHex: "#ffffff" });
        expect(parseStudioDoc(d), t.id).not.toBeNull();
        expect(d.surfaces[0]!.layers.some((l) => l.kind === "shape" && l.art?.endsWith("-wrap")), t.id).toBe(false);
        expect(texts(d).filter((x) => x.text === "Ana").length, `${t.id} ${kind}`).toBeLessThanOrEqual(1);
        expect(evaluateStudioQuality(d, to, { productColorHex: "#ffffff" }).filter((i) => i.code === "lowContrast" && i.level === "red"), `${t.id} ${kind}`).toEqual([]);
      }
    }
  });
});

describe("text effects", () => {
  it("documents saved before them parse to the same", () => {
    const old = { id: "a", kind: "text", x: 1, y: 2, w: 30, h: 10, rotation: 0, text: "Ana", fontFamily: "Lobster", bold: true, sizePt: 20, color: "#112233", align: "center", lineHeight: 1.2 };
    expect(studioTextLayerSchema.parse(old)).toEqual(old);
    expect(studioTextLayerSchema.safeParse({ ...old, fx: { k: "glow" } }).success).toBe(false);
  });

  it("stitches a word the same every time, more crosses for more letters", () => {
    const font = (px: number) => `400 ${px}px "Bebas Neue", "Oswald Cyrillic", sans-serif`;
    const a = stitchGrid("ELENA", font);
    expect(a.cells.length).toBeGreaterThan(200);
    expect(stitchGrid("ELENA", font).cells).toEqual(a.cells);
    expect(stitchGrid("ЕЛЕНА", font).cells.length).toBeGreaterThan(200);
    expect(stitchGrid(" ", font).cells).toEqual([]);
  });

  it("a text on a drawing is judged by what is drawn there", () => {
    expect(artColorAt("love-wrap", 560 / 2100, 0.5)).toBe("#e4002b");
    expect(artColorAt("love-wrap", 0.5, 0.5)).toBe("#fff0f0");
    expect(artColorAt("patience-wrap", 0.1, 0.1)).toBe("#ff5a36");
    expect(artColorAt("bow", 0.5, 0.5)).toBeNull();
  });
});

describe("a mug of another colour or shape", () => {
  const print = (widthCm: number, heightCm: number) => studioSurfaces("mug", { widthCm, heightCm, dpi: 300 });

  it("a finished white-mug design does not fit a coloured body, with or without its template's name", () => {
    for (const t of MUG_ART_TEMPLATES) {
      const doc = instantiateStudioTemplate(t, "mug", print(21, 9.6), "ro", { name: "Ion" }, "#ffffff");
      expect(designFitsBody(doc, "#ffffff"), t.id).toBe(true);
      expect(designFitsBody(doc, "#c9a33a"), t.id).toBe(false);
    }
    const retro = instantiateStudioTemplate(studioTemplateById("mug-retro")!, "mug", print(21, 9.6), "ro", {}, "#ffffff");
    expect(designFitsBody({ ...retro, templateId: null }, "#1c1c1c")).toBe(false);
    const old = instantiateStudioTemplate(studioTemplateById("xmas-snow")!, "mug", print(21, 9.6), "ro", {}, "#1c1c1c");
    expect(designFitsBody(old, "#1c1c1c")).toBe(true);
  });

  it("figures stay round on the 17 × 7 cm wrap: a spot drawn round comes out as wide as high", () => {
    const [w, h] = [1700, 700];
    const c = createCanvas(w, h);
    const ctx = c.getContext("2d");
    drawArt(ctx as unknown as CanvasRenderingContext2D, "flowers-wrap", w, h);
    // The blue middle of the pink flower (r 45 units at 330 × 190).
    const d = ctx.getImageData(0, 0, w, h).data;
    const [cx, cy] = [Math.round((330 / 2100) * w), Math.round((190 / 960) * h)];
    const blue = (x: number, y: number): boolean => d[(y * w + x) * 4]! < 60 && d[(y * w + x) * 4 + 2]! > 180;
    let [across, up] = [0, 0];
    for (let i = -80; i <= 80; i++) {
      if (blue(cx + i, cy)) across++;
      if (blue(cx, cy + i)) up++;
    }
    expect(across).toBeGreaterThan(50);
    expect(Math.abs(across - up)).toBeLessThanOrEqual(2);
  });

  it("photo spots, drawn covers and figures keep their proportions there, as a design moved onto it does", () => {
    for (const id of ["mug-revista", "mug-melodie", "mug-funda", "mug-bunica", "mug-ziar"]) {
      const boxes = (d: StudioDoc) => d.surfaces[0]!.layers.filter((l) => l.kind === "image" || (l.kind === "shape" && l.shape === "art" && !isWrapArt(l, d.surfaces[0]!)));
      const tpl = studioTemplateById(id)!;
      const big = instantiateStudioTemplate(tpl, "mug", print(21, 9.6), "ro", {}, "#ffffff");
      const small = instantiateStudioTemplate(tpl, "mug", print(17, 7), "ro", {}, "#ffffff");
      const moved = fitDocToSurfaces(big, print(17, 7).map(surfaceBase));
      expect(boxes(big).length).toBeGreaterThan(0);
      boxes(small).forEach((l, i) => {
        expect(l.w / l.h).toBeCloseTo(boxes(big)[i]!.w / boxes(big)[i]!.h, 5);
        for (const k of ["x", "y", "w", "h"] as const) expect(boxes(moved)[i]![k]).toBeCloseTo(l[k], 5);
      });
    }
  });

  it("the letters with eyes fill their side with a name of five or six letters and stay inside with a long one", () => {
    const specs = print(21, 9.6);
    for (const [who, least] of [["MATEI", 65], ["Матвей", 70], ["Alexandrina", 70], ["Maximilian", 70]] as const) {
      const doc = fitDocTexts(instantiateStudioTemplate(studioTemplateById("mug-litere")!, "mug", specs, "ro", { name: who }, "#ffffff"), nodeMeasure, "all", specs);
      const l = doc.surfaces[0]!.layers.find((x) => x.kind === "text")!;
      expect(l.w, who).toBeGreaterThan(least);
      expect(l.x, who).toBeGreaterThanOrEqual(15);
      expect(l.x + l.w, who).toBeLessThanOrEqual(105);
    }
  });
});

describe("receipt and newspaper", () => {
  it("the amounts stand at one edge whatever the words are, and a line without one stays whole", () => {
    expect(columnsLine("365 × râs = 0 lei")).toEqual({ left: "365 × râs", right: "0 lei" });
    expect(columnsLine("la revedere")).toEqual({ left: "la revedere", right: null });
    const d = make("mug-bon");
    const columns = (x: StudioDoc) => texts(x).filter((t) => t.fx?.k === "columns");
    const items = columns(d)[0]!;
    for (const words of ["1 × cafea = 0 lei", "2 × multe motive ca să râdem = 1 000 lei\nși atât"]) {
      const next = fitDocTexts(syncTwins(d, setSlotText(d, items.id, words)), nodeMeasure, "all", specs);
      const [left, right] = [columns(next).slice(0, 2), columns(next).slice(2)];
      for (const side of [left, right]) {
        expect(side).toHaveLength(2);
        expect(side[0]!.x).toBeCloseTo(side[1]!.x, 1);
        expect(side[0]!.w).toBeCloseTo(side[1]!.w, 1);
      }
    }
  });

  it("the short form asks for the name first and leaves the small texts to the editor, until they are written", () => {
    const small: Record<string, number> = { "mug-bon": 2, "mug-ziar": 1, "mug-tarot": 1 };
    for (const [id, left] of Object.entries(small)) {
      const d = make(id);
      const asked = personaliseSlots(d).filter((s) => s.kind === "text");
      expect(asked[0]!.field, id).toBe("name");
      expect(asked.length, id).toBeLessThanOrEqual(5);
      expect(asked.length, id).toBe(texts(d).length / 2 - left);
    }
    const d = make("mug-ziar");
    const head = texts(d).find((t) => t.text === "Gazeta Familiei")!;
    expect(personaliseSlots(setSlotText(d, head.id, "Gazeta Popescu")).some((s) => s.kind === "text" && s.text === "Gazeta Popescu")).toBe(true);
  });

  it("the newspaper without a photo prints its cake once the spot is taken away, and waits for a photo until then", () => {
    const opened = make("mug-ziar", "ro", "Ana");
    const age = texts(opened).find((t) => t.text === "împlinește 30 de ani!")!;
    // On a page where samples are not printed, half a headline is never ordered.
    const walkIn = specs.map((x) => ({ ...x, walkIn: true }));
    const reds = (x: StudioDoc) => evaluateStudioQuality(x, walkIn).filter((i) => i.level === "red").map((i) => i.layerId);
    expect(reds(removePhotoSpot(opened, photos(opened)[0]!.id))).toEqual([age.id]);
    const d = setSlotText(opened, age.id, "împlinește 40 de ani!");
    expect(evaluateStudioQuality(d, specs).filter((i) => i.code === "photoEmpty" && i.level === "red")).toHaveLength(1);
    const bare = removePhotoSpot(d, photos(d)[0]!.id);
    expect(photos(bare)).toHaveLength(0);
    expect(evaluateStudioQuality(bare, specs).filter((i) => i.level === "red")).toEqual([]);
  });

  it("two different sides: the texts of the coffee faces do not follow each other", () => {
    const d = make("mug-fata");
    const [before, after] = texts(d) as [StudioTextLayer, StudioTextLayer];
    const next = syncTwins(d, setSlotText(d, before.id, "luni"));
    expect(texts(next).map((t) => t.text)).toEqual(["luni", after.text]);
  });

  it("the mug opens on the happy face and on the head of the dog", () => {
    for (const id of ["mug-fata", "mug-teckel"]) {
      expect(mugOpeningU(make(id), specs[0]!), id).toBeGreaterThan(0.68);
      expect(bestMugViewCenter(make(id).surfaces[0]!.layers, 210, 41) / 210, id).toBeGreaterThan(0.68);
    }
  });

  it("the name of the dog stays clear of the head and the butterfly", () => {
    for (const size of SIZES) {
      const on = studioSurfaces("mug", size);
      const s = on[0]!;
      const k = Math.min(s.widthMm / 2100, s.heightMm / 960);
      for (const name of ["Ion", "Bruno", "Georgiana-Maximiliana", "Джульетта"]) {
        const right = named(make("mug-teckel", "ro", name, on))[1]!;
        const ink = textInkBox(right);
        expect(ink.x + ink.w, name).toBeLessThanOrEqual((1540 / 2100) * s.widthMm + (1800 - 80 - 1540) * k);
        expect(ink.y + ink.h, name).toBeLessThanOrEqual(326 * (s.heightMm / 960));
      }
    }
  });
});
