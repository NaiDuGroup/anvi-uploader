import { describe, expect, it } from "vitest";
import { emptyStudioDoc, ptToMm, type StudioDoc, type StudioImageLayer, type StudioTextLayer } from "./document";
import { removePhotoSpot, setSlotPhoto, setSlotText } from "./personalise";
import { PHOTO_LAYOUTS, photoLayoutsFor } from "./photoLayouts";
import { evaluateStudioQuality } from "./quality";
import { initialSurfaceBases, specsForDoc, studioSurfaces } from "./surfaces";
import { instantiateStudioTemplate, studioTemplatesFor, templateKinds } from "./templates";
import { captionsAtHome, fitDocTexts, type MeasureText } from "./textFit";
import { studioVerifyNotes } from "./verifyChecklist";
import { layoutOwnLayers, neededSample, printedSurface } from "./walkInPrint";

const KINDS = ["mug", "notebook", "thermos", "pillow"] as const;
const measure: MeasureText = (l) => {
  const s = ptToMm(l.sizePt);
  const lines = l.text.split("\n");
  return { w: Math.max(...lines.map((x) => x.length)) * 0.6 * s, h: lines.length * s * l.lineHeight };
};
const PHOTO = { localId: "p1", naturalW: 4000, naturalH: 3000 };
const specsOf = (kind: (typeof KINDS)[number]) => studioSurfaces(kind).map((s) => ({ ...s, walkIn: true }));
const make = (kind: (typeof KINDS)[number], id: string, color = "#ffffff"): StudioDoc => {
  const tpl = [...photoLayoutsFor(kind), ...studioTemplatesFor(kind)].find((t) => t.id === id)!;
  return fitDocTexts(instantiateStudioTemplate(tpl, kind, specsOf(kind), "ru", {}, color), measure, "all");
};
const text = (d: StudioDoc) => d.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.kind === "text")!;
const photos = (d: StudioDoc) => d.surfaces[0]!.layers.filter((l): l is StudioImageLayer => l.kind === "image");
const withPhoto = (d: StudioDoc, i = 0, src: StudioImageLayer["src"] = PHOTO) => fitDocTexts(setSlotPhoto(d, photos(d)[i]!.id, { src }), measure, "all");
const codes = (d: StudioDoc, kind: (typeof KINDS)[number], level: "red" | "yellow" = "red") => evaluateStudioQuality(d, specsForDoc(specsOf(kind), d), { productColorHex: "#ffffff" }).filter((i) => i.level === level).map((i) => i.code);

describe("walk-in: samples are not printed", () => {
  it("«Фото + текст» with only a photo prints the photo alone", () => {
    const d = withPhoto(make("mug", "foto-photo-text"));
    expect(text(d).text).toContain("Ваш");
    expect(printedSurface(d.surfaces[0]!).layers.map((l) => l.kind)).toEqual(["image"]);
    expect(codes(d, "mug")).toEqual([]);
    expect(codes(d, "mug", "yellow")).toEqual([]);
    // «Проверка» names what is left out.
    expect(studioVerifyNotes(d, true)).toMatchObject({ samples: [], notPrinted: [{ what: "sampleText" }] });
  });

  it("no template of any product prints a sample; what it says itself stays", () => {
    for (const kind of KINDS) {
      for (const tpl of [...photoLayoutsFor(kind), ...studioTemplatesFor(kind)]) {
        const d = instantiateStudioTemplate(tpl, kind, specsOf(kind), "ru");
        for (const s of d.surfaces) {
          const printed = printedSurface(s).layers.filter((l): l is StudioTextLayer => l.kind === "text");
          expect(printed.some((l) => l.placeholder), tpl.id).toBe(false);
          expect(printed.length).toBe(s.layers.filter((l) => l.kind === "text" && !l.placeholder && l.name !== "initial").length);
          // Nothing printed, or half a sentence: the order stops and the text is asked for.
          const lone = printed.length === 0 || printed.some((l) => /,$/.test(l.text));
          const samples = s.layers.some((l) => l.kind === "text" && l.placeholder);
          const noQr = !s.layers.some((l) => l.kind === "qr");
          if (samples && lone && noQr) expect(neededSample(s), tpl.id).not.toBeNull();
          if (!lone && !samples) expect(neededSample(s), tpl.id).toBeNull();
        }
      }
    }
    expect(templateKinds(PHOTO_LAYOUTS[0]!)).toEqual(["mug", "notebook"]);
  });

  it("«С Новым годом!» goes without a name, «С днём рождения,» and a bare pattern ask for it", () => {
    expect(codes(make("mug", "ny-gold"), "mug")).toEqual([]);
    expect(codes(make("mug", "xmas-snow"), "mug")).toEqual([]);
    expect(codes(make("mug", "bday-balloons"), "mug")).toEqual(["textNeeded"]);
    expect(codes(make("mug", "school-notebook"), "mug")).toEqual(["textNeeded"]);
    expect(codes(make("pillow", "sq-best"), "pillow")).toEqual(["textNeeded"]);
    expect(codes(make("thermos", "band-name"), "thermos")).toEqual(["textNeeded"]);
    const d = make("mug", "bday-balloons");
    const name = d.surfaces[0]!.layers.find((l) => l.kind === "text" && l.placeholder)!;
    expect(codes(setSlotText(d, name.id, "Анна"), "mug")).toEqual([]);
  });

  it("the monogram of a sample name is a sample too", () => {
    const d = make("thermos", "up-monogram");
    expect(printedSurface(d.surfaces[0]!).layers.some((l) => l.kind === "text")).toBe(false);
    expect(codes(d, "thermos")).toEqual(["textNeeded"]);
  });

  it("anvi.md judges and prints as before", () => {
    const d = withPhoto(make("mug", "love-hearts"));
    const shop = evaluateStudioQuality(d, studioSurfaces("mug"), { productColorHex: "#ffffff" });
    expect(shop.some((i) => i.code === "textPlaceholder")).toBe(true);
    expect(shop.some((i) => i.code === "textNeeded")).toBe(false);
    expect(studioVerifyNotes(d).samples).toHaveLength(1);
  });
});

describe("photo layouts without photos", () => {
  it("the caption stands in the middle without any photo, beside the photo with one", () => {
    for (const kind of ["mug", "notebook"] as const) {
      const { widthMm: W, heightMm: H } = specsOf(kind)[0]!;
      for (const tpl of photoLayoutsFor(kind)) {
        let d = make(kind, tpl.id);
        if (!text(d)) continue;
        d = fitDocTexts(setSlotText(d, text(d).id, "Мама Аня"), measure, "all");
        const c = (x: StudioDoc) => [text(x).x + text(x).w / 2, text(x).y + text(x).h / 2];
        expect(c(d)[0], tpl.id).toBeCloseTo(W / 2, 1);
        expect(c(d)[1], tpl.id).toBeCloseTo(H / 2, 1);
        expect(codes(d, kind), tpl.id).toEqual([]);
        // Neither the polaroid cards nor the band under the caption.
        expect(printedSurface(d.surfaces[0]!).layers.filter((l) => l.kind === "shape" && l.shape === "rect"), tpl.id).toEqual([]);
        const room = text(d).room!;
        const on = withPhoto(d);
        expect(c(on)[0], tpl.id).toBeCloseTo(room.cx * W, 1);
        expect(c(on)[1], tpl.id).toBeCloseTo(room.cy * H, 1);
        expect(c(withPhoto(on, 0, null))[1], tpl.id).toBeCloseTo(H / 2, 0);
        // The gallery shows it at its place.
        expect(c(captionsAtHome(d, measure))[1], tpl.id).toBeCloseTo(room.cy * H, 1);
      }
    }
  });

  it("«Панорама»: the caption is white over the photo and dark on a white mug, light on a dark cover", () => {
    const d = make("mug", "foto-panorama");
    expect(text(d).color).toBe("#14213d");
    expect(text(withPhoto(d)).color).toBe("#ffffff");
    expect(text(make("notebook", "foto-panorama", "#1b1b1f")).color).toBe("#ffffff");
  });

  it("a caption moved by hand stays", () => {
    const d = withPhoto(make("mug", "foto-photo-text"));
    const t = text(d);
    const moved = { ...d, surfaces: d.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => (l.id === t.id ? { ...l, x: 20, y: 5 } : l)) })) };
    const off = text(withPhoto(moved, 0, null));
    expect(off.y + off.h / 2).toBeCloseTo(5 + t.h / 2, 1);
  });

  it("nothing at all is stopped with one finding; one photo of three is enough", () => {
    expect(codes(make("mug", "foto-three-photos"), "mug")).toEqual(["photoOrText"]);
    expect(codes(make("mug", "foto-panorama-no-text"), "mug")).toEqual(["photoOrText"]);
    expect(codes(withPhoto(make("mug", "foto-polaroid-trio")), "mug")).toEqual([]);
    const gallery = make("mug", "love-two-photos");
    expect(codes(gallery, "mug")).toContain("photoEmpty");
    expect(codes(removePhotoSpot(withPhoto(gallery), photos(gallery)[1]!.id), "mug")).toEqual([]);
  });
});

describe("«Слишком близко к краю»", () => {
  it("is not said about an unchanged photo layout, and is about a caption pushed to the edge", () => {
    for (const kind of ["mug", "notebook"] as const) {
      for (const tpl of photoLayoutsFor(kind)) {
        let d = make(kind, tpl.id);
        if (text(d)) d = fitDocTexts(setSlotText(d, text(d).id, "Семья"), measure, "all");
        for (let i = 0; i < photos(d).length; i++) d = withPhoto(d, i);
        const own = new Set(d.surfaces.flatMap(layoutOwnLayers));
        const left = evaluateStudioQuality(d, specsOf(kind), { productColorHex: "#ffffff" }).filter((i) => !(i.code === "safeZone" && own.has(i.layerId!)));
        expect(left.map((i) => i.code), `${kind} ${tpl.id}`).toEqual([]);
      }
    }
    const d = withPhoto(make("mug", "foto-photo-text"));
    const t = text(d);
    expect(layoutOwnLayers(d.surfaces[0]!)).toContain(t.id);
    const moved = { ...d.surfaces[0]!, layers: d.surfaces[0]!.layers.map((l) => (l.id === t.id ? { ...l, y: 0.5 } : l)) };
    expect(layoutOwnLayers(moved)).not.toContain(t.id);
  });
});

describe("a small photo", () => {
  it("warns on a walk-in page and stops on anvi.md", () => {
    const d = withPhoto(make("mug", "foto-panorama-no-text"), 0, { localId: "s", naturalW: 600, naturalH: 300 });
    expect(codes(d, "mug")).toEqual([]);
    expect(codes(d, "mug", "yellow")).toEqual(["photoBlurred"]);
    expect(evaluateStudioQuality(d, studioSurfaces("mug")).find((i) => i.code === "photoDpi")?.level).toBe("red");
  });

  it("an empty design is still empty", () => {
    expect(codes(emptyStudioDoc("mug", initialSurfaceBases(specsOf("mug"))), "mug")).toEqual(["designEmpty"]);
  });
});
