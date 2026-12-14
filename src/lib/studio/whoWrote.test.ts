import { describe, expect, it } from "vitest";
import { parseStudioDoc, ptToMm, removeLayer, updateLayer, type StudioDoc, type StudioTextLayer } from "./document";
import { newTextLayer } from "./layerFactory";
import { isTemplateWords, nameInDoc, personaliseSlots, renameInDoc, setSlotPhoto, setSlotText, switchTemplateKeepTyped } from "./personalise";
import { addPillowBack } from "./pillow";
import { photoLayoutsFor } from "./photoLayouts";
import { evaluateStudioQuality } from "./quality";
import { specsForDoc, studioSurfaces } from "./surfaces";
import { instantiateStudioTemplate, studioTemplateById, studioTemplatesFor, type StudioTemplate } from "./templates";
import { fitDocTexts, type MeasureText } from "./textFit";
import { thermosTwinTemplateId } from "./tallTemplates";
import { INITIAL_MARK } from "./thermosText";
import { turnThermosDoc } from "./turnThermos";
import { typedText } from "./typedText";
import { neededSample, printedSurface } from "./walkInPrint";

/** «Who wrote it» and «wiped out = untouched», for every template of every product and every way words come and go. */

const KINDS = ["mug", "notebook", "thermos", "pillow"] as const;
type Kind = (typeof KINDS)[number];
const measure: MeasureText = (l) => {
  const s = ptToMm(l.sizePt);
  const lines = l.text.split("\n");
  return { w: Math.max(...lines.map((x) => x.length)) * 0.6 * s, h: lines.length * s * l.lineHeight };
};
const fit = (d: StudioDoc) => fitDocTexts(d, measure, "all");
const specs = (kind: Kind, walkIn = true) => studioSurfaces(kind).map((s) => ({ ...s, ...(walkIn ? { walkIn: true } : {}) }));
const all = (kind: Kind): StudioTemplate[] => [...photoLayoutsFor(kind), ...studioTemplatesFor(kind)];
const open = (kind: Kind, tpl: StudioTemplate | string) => fit(instantiateStudioTemplate(typeof tpl === "string" ? all(kind).find((t) => t.id === tpl)! : tpl, kind, specs(kind), "ru"));
const texts = (d: StudioDoc) => d.surfaces[0]!.layers.filter((l): l is StudioTextLayer => l.kind === "text");
const plain = (t: string) => t.replace(/\s+/g, "").toLowerCase();
const printedWords = (d: StudioDoc) => printedSurface(d.surfaces[0]!).layers.flatMap((l) => (l.kind === "text" ? [plain(l.text)] : []));
const red = (d: StudioDoc, kind: Kind) => evaluateStudioQuality(d, specsForDoc(specs(kind), d), { productColorHex: "#ffffff" }).filter((i) => i.level === "red").map((i) => `${i.code === "textUnfinished" ? "textNeeded" : i.code}:${i.layerId}`);
const slots = (d: StudioDoc) => personaliseSlots(d).flatMap((s) => (s.kind === "text" ? [s] : []));
const write = (d: StudioDoc, id: string, v: string) => fit(setSlotText(d, id, v));

describe("the visitor's words stay his, whatever they are", () => {
  it.each(KINDS)("%s: a phrase of a template typed by the visitor goes with him to every other template", (kind) => {
    // (Both are samples / greetings of templates.)
    const phrase = "Люблю тебя";
    for (const from of all(kind)) {
      const start = open(kind, from);
      const field = slots(start).find((s) => s.field !== "date" && s.text !== "30");
      if (!field) continue;
      const typed = write(start, field.layerId, phrase);
      for (const to of all(kind)) {
        const next = fit(switchTemplateKeepTyped(typed, open(kind, to)));
        const kept = Object.values(next.kept ?? {});
        expect([...printedWords(next), ...kept.map(plain)], `${from.id} → ${to.id}`).toContain(plain(phrase));
        // And on to a third, and back.
        const back = fit(switchTemplateKeepTyped(next, open(kind, from)));
        expect([...printedWords(back), ...Object.values(back.kept ?? {}).map(plain)], `${from.id} → ${to.id} → back`).toContain(plain(phrase));
      }
    }
  });

  it("typed over a greeting with the same words: his; left alone: the template's", () => {
    const d = open("mug", "love-hearts");
    const hi = texts(d).find((l) => !l.bind && !l.placeholder)!;
    const same = write(write(d, hi.id, "x"), hi.id, hi.text);
    expect(printedWords(fit(switchTemplateKeepTyped(same, open("mug", "xmas-snow"))))).toContain(plain(hi.text));
    expect(printedWords(fit(switchTemplateKeepTyped(d, open("mug", "xmas-snow"))))).not.toContain(plain(hi.text));
  });

  it("a document saved before the mark: told by the words, as before", () => {
    const old = (d: StudioDoc): StudioDoc => ({ ...d, surfaces: d.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => (l.kind === "text" ? (({ by: _by, half: _half, ...r }) => r)(l) : l)) })) });
    const d = old(open("mug", "love-hearts"));
    const hi = texts(d).find((l) => !l.bind && !l.placeholder)!;
    expect(printedWords(fit(switchTemplateKeepTyped(d, open("mug", "xmas-snow"))))).not.toContain(plain(hi.text));
    const own = { ...d, surfaces: d.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => (l.id === hi.id ? { ...l, text: "Наши слова" } : l)) })) } as StudioDoc;
    expect(printedWords(fit(switchTemplateKeepTyped(own, open("mug", "xmas-snow"))))).toContain(plain("Наши слова"));
    // «Caietul…» of a notebook draft, worded «Carnetul…» since.
    const nb = old(open("notebook", "school-notebook"));
    const was = texts(nb).find((l) => !l.bind)!;
    expect(isTemplateWords({ ...was, text: "Caietul lui / al ei" })).toBe(true);
    expect(isTemplateWords({ ...was, text: "Caietul meu de rețete" })).toBe(false);
    expect(neededSample(old(open("mug", "bday-balloons")).surfaces[0]!)?.bind).toBe("name");
  });

  it("a thermos turned and turned back keeps a typed phrase", () => {
    for (const tpl of studioTemplatesFor("thermos")) {
      const twin = studioTemplateById(thermosTwinTemplateId(tpl.id));
      const start = open("thermos", tpl);
      const field = slots(start).find((s) => s.field === "name" || s.field === "text");
      if (!twin || !field) continue;
      const typed = write(start, field.layerId, "Люблю тебя");
      const turned = fit(turnThermosDoc(typed, open("thermos", twin), "#ffffff"));
      const has = (d: StudioDoc) => [...printedWords(d), ...Object.values(d.kept ?? {}).map(plain)];
      expect(has(turned), tpl.id).toContain("люблютебя");
      expect(has(fit(turnThermosDoc(turned, null, "#ffffff"))), tpl.id).toContain("люблютебя");
    }
  });

  it("survives saving and opening again", () => {
    const d = open("mug", "bday-balloons");
    const typed = write(d, texts(d).find((l) => l.bind === "name")!.id, "Люблю тебя");
    const saved = parseStudioDoc(JSON.parse(JSON.stringify(typed)));
    expect(saved).not.toBeNull();
    expect(texts(saved!).find((l) => l.bind === "name")?.by).toBe("visitor");
  });
});

describe("wiped out is untouched again", () => {
  it.each(KINDS)("%s: typing a sample's words and wiping them leaves what was before, in every template", (kind) => {
    for (const tpl of all(kind)) {
      const d = open(kind, tpl);
      for (const s of slots(d).filter((x) => x.placeholder)) {
        for (const blank of ["", "  "]) {
          const wiped = write(write(d, s.layerId, "Мария"), s.layerId, blank);
          expect(printedWords(wiped), `${tpl.id} ${s.text}`).toEqual(printedWords(d));
          expect(red(wiped, kind), `${tpl.id} ${s.text}`).toEqual(red(d, kind));
        }
      }
    }
  });

  it.each(KINDS)("%s: everything wiped out, the greeting too: the order stops", (kind) => {
    for (const tpl of all(kind)) {
      let d = open(kind, tpl);
      if (!slots(d).length || d.surfaces[0]!.layers.some((l) => l.kind === "image" || l.kind === "qr")) continue;
      for (const s of slots(d)) d = write(d, s.layerId, "");
      expect(printedWords(d), tpl.id).toEqual([]);
      expect(red(d, kind).length, tpl.id).toBeGreaterThan(0);
    }
  });

  it("half a sentence is stopped also when its ending was deleted in the editor", () => {
    for (const [kind, id, ending] of [["mug", "bday-balloons", "name"], ["pillow", "sq-bday", "name"], ["pillow", "sq-best", null], ["pillow", "sq-kids", "name"]] as const) {
      const d = open(kind, id);
      const end = texts(d).find((l) => (ending ? l.bind === ending : !l.bind && l.placeholder))!;
      const cut = removeLayer(d, end.id);
      expect(red(cut, kind).some((c) => c.startsWith("textNeeded")), id).toBe(true);
      // His own words there instead: finished.
      const lead = texts(cut).find((l) => l.half === end.id)!;
      expect(red(write(cut, lead.id, "Любимой Анне"), kind).filter((c) => c.endsWith(lead.id)), id).toEqual([]);
    }
  });

  it("the back of a cushion copied from the front asks for its own ending", () => {
    const d = open("pillow", "sq-bday");
    const typed = write(d, texts(d).find((l) => l.bind === "name")!.id, "Анна");
    const both = addPillowBack(typed, studioSurfaces("pillow"), "copy");
    expect(neededSample(both.surfaces[1]!)).toBeNull();
  });

  it("the letters of a monogram go with the name, also after a turn and a deleted name", () => {
    const d = open("thermos", "up-monogram");
    const name = texts(d).find((l) => l.bind === "name")!;
    const typed = write(d, name.id, "Мария");
    expect(printedWords(typed)).toEqual(["м", "мария"]);
    expect(printedWords(removeLayer(typed, name.id))).toEqual([]);
    const wiped = write(typed, name.id, "");
    expect(texts(wiped).find((l) => l.name === INITIAL_MARK)?.text).toBe("");
    expect(texts(write(wiped, name.id, "Анна")).find((l) => l.name === INITIAL_MARK)?.text).toBe("А");
  });

  it("wiped out on the other side of a thermos: not back again by turning", () => {
    const d = open("thermos", "band-name");
    const name = (x: StudioDoc) => texts(x).find((l) => l.bind === "name")!;
    const typed = write(d, name(d).id, "Мария");
    const turned = fit(turnThermosDoc(typed, open("thermos", thermosTwinTemplateId("band-name")!), "#ffffff"));
    const back = fit(turnThermosDoc(write(turned, name(turned).id, ""), null, "#ffffff"));
    expect(printedWords(back)).not.toContain("мария");
    expect(red(back, "thermos").length).toBeGreaterThan(0);
  });

  it("wiped out, then another template: its own sample again, nothing of the old name", () => {
    const d = open("mug", "bday-balloons");
    const id = texts(d).find((l) => l.bind === "name")!.id;
    const next = fit(switchTemplateKeepTyped(write(write(d, id, "Мария"), id, ""), open("mug", "love-hearts")));
    const codes = (x: StudioDoc) => red(x, "mug").map((c) => c.split(":")[0]);
    expect(codes(next)).toEqual(codes(open("mug", "love-hearts")));
    expect(printedWords(next)).not.toContain("мария");
  });
});

describe("the name field on «Дизайн»", () => {
  it("shows the name the design has, and changes or wipes it out there", () => {
    const d = open("mug", "bday-balloons");
    expect(nameInDoc(d)).toBe("");
    const typed = write(d, texts(d).find((l) => l.bind === "name")!.id, "Мария");
    expect(nameInDoc(typed)).toBe("Мария");
    expect(printedWords(renameInDoc(typed, "Мария", "Анна"))).toContain("анна");
    expect(printedWords(renameInDoc(typed, "Мария", ""))).not.toContain("мария");
  });

  it("the caption of a photo layout that took the name follows it", () => {
    const d = fit(instantiateStudioTemplate(photoLayoutsFor("mug").find((t) => t.id === "foto-photo-text")!, "mug", specs("mug"), "ru", { name: "Мария" }));
    expect(nameInDoc(d)).toBeNull();
    expect(printedWords(renameInDoc(d, "Мария", "Анна"))).toEqual(["анна"]);
    expect(printedWords(renameInDoc(d, "Мария", ""))).toEqual([]);
    expect(nameInDoc(write(d, texts(d)[0]!.id, ""))).toBe("");
  });
});

describe("a text added in the editor", () => {
  const added = (kind: Kind, words?: string) => {
    const d = open(kind, kind === "thermos" ? "band-winter" : kind === "pillow" ? "sq-ny-tree" : "xmas-snow");
    const l = newTextLayer(d.surfaces[0]!, "body", "Ваш текст здесь");
    const on = { ...d, surfaces: [{ ...d.surfaces[0]!, layers: [...d.surfaces[0]!.layers, l] }, ...d.surfaces.slice(1)] };
    return { l, d: words == null ? on : updateLayer(on, l.id, typedText(l, words)) };
  };

  it("is a sample until something is typed: not printed on a walk-in page, yellow on anvi.md", () => {
    for (const kind of ["mug", "thermos", "pillow"] as const) {
      const { d, l } = added(kind);
      expect(printedWords(d), kind).not.toContain(plain("Ваш текст здесь"));
      const shop = evaluateStudioQuality(d, specsForDoc(studioSurfaces(kind), d), { productColorHex: "#ffffff" });
      expect(shop.some((i) => i.code === "textPlaceholder" && i.level === "yellow" && i.layerId === l.id), kind).toBe(true);
      expect(printedWords(added(kind, "Ваш текст здесь").d), kind).toContain(plain("Ваш текст здесь"));
    }
  });

  it("alone on the product: the order stops", () => {
    const { l } = added("mug");
    const d: StudioDoc = { ...open("mug", "xmas-snow"), templateId: null };
    const bare = { ...d, surfaces: [{ ...d.surfaces[0]!, background: null, layers: [l] }] };
    expect(red(bare, "mug")).toEqual([`textNeeded:${l.id}`]);
  });
});

describe("the band under a caption", () => {
  it("is printed with a photo and a caption only", () => {
    for (const kind of ["mug", "notebook"] as const)
      for (const tpl of photoLayoutsFor(kind)) {
        let d = open(kind, tpl);
        for (const l of d.surfaces[0]!.layers) if (l.kind === "image") d = setSlotPhoto(d, l.id, { src: { localId: "p", naturalW: 4000, naturalH: 3000 } });
        const bands = (x: StudioDoc) => printedSurface(x.surfaces[0]!).layers.filter((l) => l.kind === "shape" && l.shape === "rect" && l.opacity != null).length;
        expect(bands(fit(d)), tpl.id).toBe(0);
        const t = texts(d)[0];
        if (t && d.surfaces[0]!.layers.some((l) => l.kind === "shape" && l.opacity != null && l.shape === "rect")) expect(bands(write(d, t.id, "Мама")), tpl.id).toBe(1);
      }
  });
});
