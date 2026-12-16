import { createCanvas } from "@napi-rs/canvas";
import { describe, expect, it } from "vitest";
import { registerCardFonts, nodeAssets, nodeMeasure } from "./cardTestKit";
import { PHOTO_BAND_SHAPE, type StudioDoc, type StudioImageLayer, type StudioTextLayer } from "./document";
import { contrastRatio } from "./contrast";
import { NOTEBOOK_COVER_PREFIX, NOTEBOOK_COVER_TEMPLATES } from "./notebookCoverTemplates";
import { orderTemplatesForPhotos, renameInDoc } from "./personalise";
import { photoLayoutsFor } from "./photoLayouts";
import { inkForProduct } from "./productInk";
import { drawPrintArea } from "./render";
import { studioSurfaces } from "./surfaces";
import { STUDIO_TEMPLATES, instantiateStudioTemplate, notebookTemplateTier, studioTemplateById, studioTemplatesFor, templateBackground, templateKinds } from "./templates";
import { fitDocTexts } from "./textFit";
import { blockingPhotoSpots, printedSurface } from "./walkInPrint";

const BLACK = "#1b1b1b";
const RED = "#9b1c2c";
const NEW_IDS = ["nb-signature", "nb-logo", "nb-profession", "nb-monogram", "nb-picture-quote", "nb-photo-title"];
/** The print.anvi.md gallery: photo layouts, then the Studio templates. */
const gallery = (kind: "mug" | "notebook", photos = 0, named = false) => orderTemplatesForPhotos([...photoLayoutsFor(kind), ...studioTemplatesFor(kind)], kind, photos, named);
const texts = (d: StudioDoc) => d.surfaces[0]!.layers.filter((l): l is StudioTextLayer => l.kind === "text");
const specs = studioSurfaces("notebook");
const open = (id: string, cover: string | null, name?: string) => instantiateStudioTemplate(studioTemplateById(id)!, "notebook", specs, "ru", name ? { name } : {}, cover);

describe("notebook cover templates", () => {
  it("are notebook only, in the owner's order, with three languages", () => {
    expect(NOTEBOOK_COVER_TEMPLATES.map((t) => t.id)).toEqual(NEW_IDS);
    for (const t of NOTEBOOK_COVER_TEMPLATES) {
      expect(templateKinds(t), t.id).toEqual(["notebook"]);
      expect(t.background, t.id).toBeNull();
      expect(t.id.startsWith(NOTEBOOK_COVER_PREFIX)).toBe(true);
      for (const lang of ["ro", "ru", "en"] as const) expect(t.name[lang].length, `${t.id} ${lang}`).toBeGreaterThan(2);
    }
    expect(NOTEBOOK_COVER_TEMPLATES.map((t) => t.name.ru)).toEqual(["Подпись внизу", "Логотип по центру", "Профессия и имя", "Монограмма", "Картинка и цитата", "Фото и надпись"]);
  });

  it("no template paints a background on a notebook, whatever the cover", () => {
    for (const cover of [null, "#ffffff", BLACK, RED, "#1f3a8a"])
      for (const tpl of [...photoLayoutsFor("notebook"), ...studioTemplatesFor("notebook")]) {
        const d = instantiateStudioTemplate(tpl, "notebook", specs, "ro", {}, cover);
        expect(d.surfaces[0]!.background, `${tpl.id} ${cover}`).toBeNull();
        // No backdrop figure either: nothing over half the cover, no band from edge to edge (the see-through caption band of a photo excepted).
        const s = d.surfaces[0]!;
        for (const l of s.layers) if (l.kind === "shape" && l.fill && l.name !== PHOTO_BAND_SHAPE) expect(l.w >= s.widthMm * 0.9 || l.w * l.h >= s.widthMm * s.heightMm * 0.5, `${tpl.id} ${cover} backdrop`).toBe(false);
      }
    expect(templateBackground("notebook", "#14213d", BLACK)).toBeNull();
    // Mugs keep theirs on white.
    expect(templateBackground("mug", "#14213d", "#ffffff")).toBe("#14213d");
  });

  it("stay 1.5 cm or more from the edges, centred", () => {
    for (const id of NEW_IDS) {
      const d = open(id, BLACK);
      for (const l of d.surfaces[0]!.layers) {
        expect(l.x, `${id} ${l.kind} left`).toBeGreaterThanOrEqual(14.9);
        expect(l.x + l.w, `${id} ${l.kind} right`).toBeLessThanOrEqual(specs[0]!.widthMm - 14.9);
        expect(l.y, `${id} ${l.kind} top`).toBeGreaterThanOrEqual(14.9);
        expect(l.y + l.h, `${id} ${l.kind} bottom`).toBeLessThanOrEqual(specs[0]!.heightMm - 14.9);
        expect(Math.abs(l.x + l.w / 2 - specs[0]!.widthMm / 2), `${id} centred`).toBeLessThan(0.5);
      }
    }
  });

  it("light ink on dark covers, dark ink on light ones, and it follows another colour", () => {
    for (const id of NEW_IDS) {
      for (const cover of [BLACK, RED, "#1f3a8a", "#1d4d2f", "#ffffff", "#e8d9c4"]) {
        for (const t of texts(open(id, cover))) expect(contrastRatio(t.color, cover)!, `${id} on ${cover}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // Elegant ones are gold on black.
    expect(texts(open("nb-profession", BLACK)).map((t) => t.color)).toContain("#e2c27a");
    const onBlack = open("nb-signature", BLACK);
    expect(texts(onBlack)[0]!.color).toBe("#ffffff");
    expect(texts(inkForProduct(onBlack, "#ffffff"))[0]!.color).toBe("#14213d");
  });

  it("the name from «Дизайн» goes in; the monogram takes its initials; nothing is kept aside", () => {
    const sig = open("nb-signature", BLACK, "Ион Рабинцев");
    expect(texts(sig)[0]!.text).toBe("Ион Рабинцев");
    const mono = fitDocTexts(open("nb-monogram", BLACK, "Сырбу Григоре"), nodeMeasure);
    expect(texts(mono).map((t) => t.text)).toEqual(["СГ", "Сырбу Григоре"]);
    const renamed = fitDocTexts(renameInDoc(mono, "Сырбу Григоре", "Анна Попеску"), nodeMeasure);
    expect(texts(renamed)[0]!.text).toBe("АП");
  });

  it("an empty photo / logo spot blocks the order and is not printed", () => {
    for (const id of ["nb-logo", "nb-picture-quote", "nb-photo-title"]) {
      const s = open(id, BLACK, "Анна").surfaces[0]!;
      expect(blockingPhotoSpots(s, false).length, id).toBe(1);
    }
    // On a walk-in page an untouched name is a hint only: without a name the signature prints nothing.
    const bare = printedSurface(open("nb-signature", BLACK).surfaces[0]!);
    expect(bare.layers).toEqual([]);
  });

  it("the print PNG of a new template on a black notebook is transparent outside the design", () => {
    registerCardFonts();
    for (const id of NEW_IDS) {
      const d = open(id, BLACK, "Анна Попеску");
      const spec = specs[0]!;
      const w = 280;
      const h = Math.round((w * spec.heightMm) / spec.widthMm);
      const c = createCanvas(w, h);
      const ctx = c.getContext("2d") as unknown as CanvasRenderingContext2D;
      drawPrintArea(ctx, printedSurface(d.surfaces[0]!), spec, nodeAssets, w, h, { asPrinted: true });
      const px = c.getContext("2d").getImageData(0, 0, w, h).data;
      let clear = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] === 0) clear++;
      // Corners are bare and most of the cover shows (real files: ~20 % ink).
      for (const [x, y] of [[2, 2], [w - 3, 2], [2, h - 3], [w - 3, h - 3]]) expect(px[(y * w + x) * 4 + 3], `${id} corner`).toBe(0);
      expect(clear / (w * h), id).toBeGreaterThan(0.6);
    }
  });
});

describe("notebook gallery order", () => {
  it("the new cover designs come first, the full-cover photo layouts last, with or without photos and a name", () => {
    for (const [photos, named] of [[0, false], [0, true], [1, false], [3, true]] as const) {
      const list = gallery("notebook", photos, named);
      expect(list.slice(0, NEW_IDS.length).map((t) => t.id).sort(), `${photos} ${named}`).toEqual([...NEW_IDS].sort());
      const tiers = list.map((t) => notebookTemplateTier(t, "notebook"));
      expect(tiers, `${photos} ${named}`).toEqual([...tiers].sort());
      const full = ["foto-panorama", "foto-panorama-no-text", "foto-split-horizontal", "foto-collage", "foto-grid-quad", "foto-three-photos", "foto-polaroid-trio", "foto-photo-text", "foto-text-photo", "foto-classic"];
      const firstFull = Math.min(...full.map((id) => list.findIndex((t) => t.id === id)));
      expect(list.slice(firstFull).every((t) => notebookTemplateTier(t, "notebook") === 2)).toBe(true);
    }
    expect(gallery("notebook")[0]!.id).toBe("nb-signature");
    // With a photo the cover designs with a photo spot lead.
    expect(gallery("notebook", 1)[0]!.id).toBe("nb-picture-quote");
  });

  it("mugs, thermos, pillows and pens: order and look unchanged", () => {
    for (const kind of ["mug", "thermos", "pillow", "pen"] as const) {
      const list = [...(kind === "mug" ? photoLayoutsFor(kind) : []), ...studioTemplatesFor(kind)];
      expect(list.some((t) => t.id.startsWith(NOTEBOOK_COVER_PREFIX)), kind).toBe(false);
      expect(orderTemplatesForPhotos(list, kind, 0)).toEqual(list);
      for (const t of list) expect(notebookTemplateTier(t, kind)).toBe(0);
    }
    expect(gallery("mug").map((t) => t.id).slice(0, 3)).toEqual(["foto-photo-text", "foto-text-photo", "foto-classic"]);
    // A mug template keeps its background on a white mug.
    const mug = instantiateStudioTemplate(studioTemplateById("xmas-snow")!, "mug", studioSurfaces("mug"), "ro", {}, "#ffffff");
    expect(mug.surfaces[0]!.background).toBe("#14213d");
    expect(STUDIO_TEMPLATES.filter((t) => templateKinds(t).includes("mug")).length).toBe(studioTemplatesFor("mug").length);
  });

  it("drafts keep their template ids", () => {
    for (const id of ["xmas-snow", "school-notebook", "corp-logo-band", "bday-photo", ...NEW_IDS]) expect(studioTemplateById(id), id).not.toBeNull();
    const photo: StudioImageLayer | undefined = open("nb-photo-title", BLACK).surfaces[0]!.layers.find((l): l is StudioImageLayer => l.kind === "image");
    expect(photo?.src).toBeNull();
  });
});
