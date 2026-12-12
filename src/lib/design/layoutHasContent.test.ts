import { describe, expect, it } from "vitest";
import { layoutEmptyHintKind, layoutHasContent } from "./layoutHasContent";
import { MUG_TEMPLATES } from "@/lib/mug/templates";
import { PEN_TEMPLATES } from "@/lib/pen/templates";
import { NOTEBOOK_TEMPLATES } from "@/lib/notebook/templates";

const slot = { x: 0, y: 0, width: 10, height: 10 };
const photoTpl = { photoSlots: [slot], textSlot: { x: 0 } };
const noTextTpl = { photoSlots: [slot], noText: true, textSlot: { x: 0 } };
const textOnlyTpl = { photoSlots: [], textSlot: { x: 0 } };

describe("layoutHasContent", () => {
  it("is false for no template", () => {
    expect(layoutHasContent(null, ["blob:a"], "Hi")).toBe(false);
  });

  it("is false with no photo and empty / blank text", () => {
    expect(layoutHasContent(photoTpl, [], "")).toBe(false);
    expect(layoutHasContent(photoTpl, [], "   \n\t")).toBe(false);
    expect(layoutHasContent(photoTpl, [], null)).toBe(false);
  });

  it("text alone is enough", () => {
    expect(layoutHasContent(photoTpl, [], " Ana ")).toBe(true);
    expect(layoutHasContent(textOnlyTpl, [], "Ana")).toBe(true);
  });

  it("one photo alone is enough", () => {
    expect(layoutHasContent(photoTpl, ["blob:a"], "")).toBe(true);
    expect(layoutHasContent(noTextTpl, ["blob:a"], "")).toBe(true);
  });

  it("ignores text on noText templates and templates without a text slot", () => {
    expect(layoutHasContent(noTextTpl, [], "Ana")).toBe(false);
    expect(layoutHasContent({ photoSlots: [slot], textSlot: null }, [], "Ana")).toBe(false);
  });

  it("ignores empty entries and photos beyond the template's slots", () => {
    expect(layoutHasContent(photoTpl, ["", undefined as unknown as string], "")).toBe(false);
    expect(layoutHasContent(textOnlyTpl, ["blob:left-from-other-template"], "")).toBe(false);
  });

  it("works with the real catalog templates", () => {
    const mugPano = MUG_TEMPLATES.find((t) => t.id === "panorama_no_text")!;
    expect(layoutHasContent(mugPano, [], "Ana")).toBe(false);
    expect(layoutHasContent(mugPano, ["blob:a"], "")).toBe(true);
    const nbPano = NOTEBOOK_TEMPLATES.find((t) => t.id === "panorama_no_text")!;
    expect(layoutHasContent(nbPano, [], "Ana")).toBe(false);
    for (const id of ["logo_only", "photo_only"]) {
      const pen = PEN_TEMPLATES.find((t) => t.id === id)!;
      expect(layoutHasContent(pen, [], "Ana")).toBe(false);
      expect(layoutHasContent(pen, ["blob:a"], "")).toBe(true);
    }
    const penText = PEN_TEMPLATES.find((t) => t.id === "text_only")!;
    expect(layoutHasContent(penText, [], "")).toBe(false);
    expect(layoutHasContent(penText, [], "Ana")).toBe(true);
  });
});

describe("layoutEmptyHintKind", () => {
  it("asks for a photo or text when the template renders text", () => {
    expect(layoutEmptyHintKind(null)).toBe("photoOrText");
    expect(layoutEmptyHintKind(photoTpl)).toBe("photoOrText");
    expect(layoutEmptyHintKind(textOnlyTpl)).toBe("photoOrText");
  });

  it("asks for a photo only on templates without text", () => {
    expect(layoutEmptyHintKind(noTextTpl)).toBe("photo");
    expect(layoutEmptyHintKind({ photoSlots: [slot], textSlot: null })).toBe("photo");
  });

  it("maps the real catalog templates", () => {
    for (const list of [MUG_TEMPLATES, NOTEBOOK_TEMPLATES]) {
      for (const tpl of list) {
        expect(layoutEmptyHintKind(tpl)).toBe(
          tpl.id === "panorama_no_text" ? "photo" : "photoOrText",
        );
      }
    }
    const pen = (id: string) => PEN_TEMPLATES.find((t) => t.id === id)!;
    expect(layoutEmptyHintKind(pen("logo_only"))).toBe("logo");
    expect(layoutEmptyHintKind(pen("photo_only"))).toBe("photo");
    expect(layoutEmptyHintKind(pen("text_only"))).toBe("photoOrText");
    expect(layoutEmptyHintKind(pen("text_logo"))).toBe("photoOrText");
  });
});
