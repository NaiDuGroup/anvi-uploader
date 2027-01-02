import { describe, expect, it } from "vitest";
import { DEFAULT_PRINT_SETTINGS, customSizeOk, hasBadSize, photoLowDpi, resolveFile, typedPhotoSize, type FormFile, type PrintSettings } from "./printForm";

const file = (name: string, section: "photo" | "doc", own?: PrintSettings): FormFile => ({ file: new File(["x"], name), section, ...(own ? { own } : {}) });

describe("the settings of the upload form", () => {
  it("«same for all»: nothing of a file's own choice stays, whatever it was", () => {
    const own: PrintSettings = { ...DEFAULT_PRINT_SETTINGS, docCopies: 5, doc: { ...DEFAULT_PRINT_SETTINGS.doc, color: "color", sides: "two", paper: "A3" } };
    const same = resolveFile(file("a.pdf", "doc", own), DEFAULT_PRINT_SETTINGS, "same");
    expect(same).toEqual(resolveFile(file("a.pdf", "doc"), DEFAULT_PRINT_SETTINGS, "same"));
    expect(same).toMatchObject({ color: "bw", copies: 1, paperType: "A4" });
    expect(resolveFile(file("a.pdf", "doc", own), DEFAULT_PRINT_SETTINGS, "perFile")).toMatchObject({ color: "color", copies: 5, paperType: "A3" });
  });

  it("a typed size: both sides, from 2 cm, no wider than the roll", () => {
    const ok = (width: string, height: string) => customSizeOk({ width, height });
    for (const [w, h] of [["10", "15"], ["2", "2"], ["160", "500"], ["500", "160"], ["10,5", "14.8"]] as const) expect([w, h, ok(w, h)]).toEqual([w, h, true]);
    for (const [w, h] of [["", ""], ["10", ""], ["0", "0"], ["1.9", "10"], ["900", "900"], ["161", "161"], ["10", "501"], ["-5", "10"], ["abc", "10"]] as const) expect([w, h, ok(w, h)]).toEqual([w, h, false]);
  });

  it("a bad typed size of a photo or a document is found, a size of the list never", () => {
    const shared = (width: string, height: string): PrintSettings => ({
      ...DEFAULT_PRINT_SETTINGS,
      photo: typedPhotoSize(DEFAULT_PRINT_SETTINGS.photo, { width, height }),
      doc: { ...DEFAULT_PRINT_SETTINGS.doc, paper: "other", custom: { width, height } },
    });
    const bad = (s: PrintSettings) => [file("a.jpg", "photo"), file("a.pdf", "doc")].map((f) => hasBadSize(resolveFile(f, s, "same")));
    expect([bad(shared("", "")), bad(shared("0", "0")), bad(shared("900", "900")), bad(shared("12", "17")), bad(DEFAULT_PRINT_SETTINGS)]).toEqual([[true, true], [true, true], [true, true], [false, false], [false, false]]);
  });

  it("low resolution: of the list and of a typed size; not of a document or an unread picture", () => {
    const px = { width: 300, height: 200 };
    const of = (s: PrintSettings, p: Parameters<typeof photoLowDpi>[0]["px"] = px, section: "photo" | "doc" = "photo") => photoLowDpi({ ...resolveFile(file("a.jpg", section), s, "same"), px: p });
    // 10×15 cm: 300 px on 15 cm.
    expect(of(DEFAULT_PRINT_SETTINGS)).toBe(51);
    expect(of(DEFAULT_PRINT_SETTINGS, { width: 1800, height: 1200 })).toBeNull();
    const typed = { ...DEFAULT_PRINT_SETTINGS, photo: typedPhotoSize(DEFAULT_PRINT_SETTINGS.photo, { width: "31", height: "46" }) };
    expect(of(typed)).toBeLessThan(20);
    expect([of(typed, null), of(typed, "reading"), of(typed, px, "doc")]).toEqual([null, null, null]);
  });
});
