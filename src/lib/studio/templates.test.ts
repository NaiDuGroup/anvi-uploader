import { describe, expect, it } from "vitest";
import { FONT_OPTIONS } from "@/lib/editor/editorPalette";
import { parseStudioDoc, type StudioImageLayer, type StudioQrLayer, type StudioShapeLayer, type StudioTextLayer } from "./document";
import { STUDIO_PRODUCT_PRINTS } from "./productPrints.testdata";
import { TEXT_YELLOW_PT, evaluateStudioQuality } from "./quality";
import { carryOverTemplate, fieldsFromDoc } from "./smartFields";
import { studioSurfaces } from "./surfaces";
import {
  STUDIO_INDUSTRIES,
  STUDIO_OCCASIONS,
  STUDIO_TEMPLATES,
  STUDIO_TEMPLATE_FONTS,
  instantiateStudioTemplate,
  studioTemplateById,
  studioTemplatesFor,
  templateKinds,
} from "./templates";

const PLACEHOLDER_CODES = new Set(["photoEmpty", "textPlaceholder", "qrEmpty", "sampleNotPrinted"]);
const texts = (d: { surfaces: { layers: unknown[] }[] }) =>
  d.surfaces[0]!.layers.filter((l): l is StudioTextLayer => (l as StudioTextLayer).kind === "text");

describe("studio templates", () => {
  it("has about 20 templates with unique ids, every product covered", () => {
    expect(STUDIO_TEMPLATES.length).toBeGreaterThanOrEqual(20);
    expect(new Set(STUDIO_TEMPLATES.map((t) => t.id)).size).toBe(STUDIO_TEMPLATES.length);
    // The notebook covers and the drawn mugs lead on their product; the rest starts with Christmas.
    expect(STUDIO_TEMPLATES.find((t) => !t.id.startsWith("nb-") && !t.id.startsWith("mug-"))!.occasion).toBe("xmas");
    expect(studioTemplatesFor("mug").find((t) => !t.whiteOnly)!.occasion).toBe("xmas");
    expect(studioTemplatesFor("pen")[0]!.occasion).toBe("xmas");
    expect(studioTemplatesFor("mug").length).toBeGreaterThanOrEqual(20);
    expect(studioTemplatesFor("notebook").length).toBeGreaterThanOrEqual(20);
    expect(studioTemplatesFor("pen").length).toBeGreaterThanOrEqual(8);
    expect(studioTemplatesFor("mug", { occasion: "xmas" }).length).toBeGreaterThanOrEqual(4);
    expect(studioTemplatesFor("mug", { industry: "cafe" }).map((t) => t.id)).toContain("cafe-morning");
    for (const o of STUDIO_OCCASIONS) expect(studioTemplatesFor("mug", { occasion: o }).length, o).toBeGreaterThan(0);
    for (const i of STUDIO_INDUSTRIES) expect(studioTemplatesFor("mug", { industry: i }).length, i).toBeGreaterThan(0);
    expect(studioTemplateById("nope")).toBeNull();
  });

  it("uses only fonts with Cyrillic and ș/ț", () => {
    for (const f of STUDIO_TEMPLATE_FONTS) {
      const opt = FONT_OPTIONS.find((o) => o.family === f);
      expect(opt, f).toBeDefined();
      expect(opt!.latinOnly, f).toBeFalsy();
    }
  });

  for (const tpl of STUDIO_TEMPLATES) {
    for (const kind of templateKinds(tpl)) {
      it(`${tpl.id} on ${kind}: valid document, nothing but placeholders to fix, on every product size`, () => {
        for (const print of [undefined, ...STUDIO_PRODUCT_PRINTS[kind]]) {
          const specs = studioSurfaces(kind, print);
          const size = print ? `${print.widthCm}×${print.heightCm} cm` : "default";
          for (const lang of ["ro", "ru", "en"] as const) {
            const d = instantiateStudioTemplate(tpl, kind, specs, lang);
            expect(parseStudioDoc(d), `${size} ${lang} parse`).not.toBeNull();
            expect(d.templateId).toBe(tpl.id);
            // No warning at all (small text included): a template opens clean.
            // Nothing but places for photos («Photo, full size»): «empty» says the same until one is put in.
            const photosOnly: boolean = d.surfaces[0]!.layers.every((l) => l.kind === "image");
            // Notebook covers (`nb-*`) print no untouched sample: a bare one asks for the text, like a walk-in page.
            const asks: boolean = tpl.id.startsWith("nb-") && kind === "notebook";
            const items = evaluateStudioQuality(d, specs).filter((i) => !PLACEHOLDER_CODES.has(i.code) && !(photosOnly && i.code === "designEmpty") && !(asks && (i.code === "textNeeded" || i.code === "designEmpty")));
            expect(items, `${size} ${lang} quality`).toEqual([]);
            for (const t of texts(d)) expect(t.sizePt, `${size} ${lang} ${t.text}`).toBeGreaterThanOrEqual(TEXT_YELLOW_PT);
            // Pens stay simple.
            if (kind === "pen") expect(texts(d).length).toBeLessThanOrEqual(2);
          }
        }
      });
    }
  }

  it("fills «Datele mele» into every product and carries the text across templates", () => {
    const fields = { name: "Ana Ciobanu", company: "Dor de Cafea", phone: "+373 69 123 456", site: "dordecafea.md", brandColor1: "#b5532f" };
    for (const kind of ["mug", "notebook", "pen"] as const) {
      const d = instantiateStudioTemplate(studioTemplateById("business-card")!, kind, studioSurfaces(kind), "ro", fields);
      const shown = texts(d).map((t) => t.text);
      expect(shown, kind).toContain("Ana Ciobanu");
      expect(texts(d).every((t) => !t.bind || t.text !== "" ), kind).toBe(true);
    }
    // Customer types on the canvas, then switches template: values follow by key, the free text too.
    const specs = studioSurfaces("mug");
    let a = instantiateStudioTemplate(studioTemplateById("corp-contact-qr")!, "mug", specs, "ro", { name: "Ana" });
    a = {
      ...a,
      surfaces: [{ ...a.surfaces[0]!, layers: a.surfaces[0]!.layers.map((l) => (l.kind === "text" && l.bind === "phone" ? { ...l, text: "+373 69 000 111", placeholder: false } : l.kind === "text" && l.bind === "company" ? { ...l, text: "Dor de Cafea", placeholder: false } : l)) }],
    };
    expect(fieldsFromDoc(a)).toMatchObject({ name: "Ana", phone: "+373 69 000 111", company: "Dor de Cafea" });
    const b = carryOverTemplate(a, instantiateStudioTemplate(studioTemplateById("business-card")!, "mug", specs, "ro"));
    const bt = texts(b);
    expect(bt.find((t) => t.bind === "name")?.text).toBe("Ana");
    expect(bt.find((t) => t.bind === "phone")).toMatchObject({ text: "+373 69 000 111", placeholder: false });
    expect(b.id).toBe(a.id);
    const c = carryOverTemplate(b, instantiateStudioTemplate(studioTemplateById("cafe-beans-qr")!, "mug", specs, "ro"));
    expect(texts(c).find((t) => t.bind === "company")?.text).toBe("Dor de Cafea");
    // Free text typed by the customer survives a switch.
    const withFree = { ...c, surfaces: [{ ...c.surfaces[0]!, layers: c.surfaces[0]!.layers.map((l) => (l.kind === "text" && !l.bind ? { ...l, text: "Cu drag!", placeholder: false } : l)) }] };
    const d = carryOverTemplate(withFree, instantiateStudioTemplate(studioTemplateById("xmas-snow")!, "mug", specs, "ro"));
    expect(texts(d).map((t) => t.text)).toContain("Cu drag!");
  });

  it("binds brand colours, the logo spot and the QR to the customer's site", () => {
    const logo = { localId: "logo1", naturalW: 800, naturalH: 800 };
    const d = instantiateStudioTemplate(studioTemplateById("cafe-beans-qr")!, "mug", studioSurfaces("mug"), "ru", { site: "dordecafea.md" });
    const q = d.surfaces[0]!.layers.find((l): l is StudioQrLayer => l.kind === "qr")!;
    expect(q.qr.data.url).toBe("dordecafea.md");
    // On a mug the brand band takes the brand colour (a notebook drops edge-to-edge bands: the cover colour shows).
    const e = instantiateStudioTemplate(studioTemplateById("corp-logo-band")!, "mug", studioSurfaces("mug"), "en", { logo, brandColor1: "#00aa55" });
    expect(e.surfaces[0]!.layers.find((l): l is StudioImageLayer => l.kind === "image")!.src).toEqual(logo);
    expect(e.surfaces[0]!.layers.find((l): l is StudioShapeLayer => l.kind === "shape")!.fill).toBe("#00aa55");
    expect(evaluateStudioQuality(e, studioSurfaces("mug")).filter((i) => i.level === "red")).toEqual([]);
    const nb = instantiateStudioTemplate(studioTemplateById("corp-logo-band")!, "notebook", studioSurfaces("notebook"), "en", { logo, brandColor1: "#00aa55" }, "#9b1c2c");
    expect(nb.surfaces[0]!.layers.some((l) => l.kind === "shape" && l.w >= nb.surfaces[0]!.widthMm * 0.9)).toBe(false);
    expect(nb.surfaces[0]!.layers.find((l): l is StudioImageLayer => l.kind === "image")!.src).toEqual(logo);
  });

  it("on a pen a white template background is dropped and the texts read on the pen colour", () => {
    const specs = studioSurfaces("pen");
    const minimal = STUDIO_TEMPLATES.find((tpl) => templateKinds(tpl).includes("pen") && tpl.background != null && /^#f/i.test(tpl.background))!;
    expect(minimal).toBeDefined();
    const onBlack = instantiateStudioTemplate(minimal, "pen", specs, "ro", {}, "#1b1b1f");
    expect(onBlack.surfaces[0]!.background).toBeNull();
    expect(evaluateStudioQuality(onBlack, specs, { productColorHex: "#1b1b1f" }).filter((i) => i.code === "lowContrast")).toEqual([]);
    // A coloured background (a navy band) stays: it is the design.
    const navy = STUDIO_TEMPLATES.find((tpl) => templateKinds(tpl).includes("pen") && tpl.id === "ny-gold")!;
    expect(instantiateStudioTemplate(navy, "pen", specs, "ro", {}, "#1b1b1f").surfaces[0]!.background).toBe("#0f1a30");
  });

  it("on a coloured mug (BUKS black / navy) no template paints a full-wrap background: the body colour shows", () => {
    const specs = studioSurfaces("mug", { widthCm: 21, heightCm: 9.6, dpi: 300 });
    for (const tpl of STUDIO_TEMPLATES.filter((t) => templateKinds(t).includes("mug") && !t.whiteOnly)) {
      for (const body of ["#000000", "#001d43", "#dc002e"]) {
        const d = instantiateStudioTemplate(tpl, "mug", specs, "ro", {}, body);
        expect(d.surfaces[0]!.background, `${tpl.id} on ${body}`).toBeNull();
        expect(evaluateStudioQuality(d, specs, { productColorHex: body }).filter((i) => i.code === "lowContrast" && i.level === "red"), `${tpl.id} on ${body}`).toEqual([]);
      }
      // A white mug keeps the template as designed.
      expect(instantiateStudioTemplate(tpl, "mug", specs, "ro", {}, "#ffffff").surfaces[0]!.background).toBe(tpl.background);
    }
  });
});
