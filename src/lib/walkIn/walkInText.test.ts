import { describe, expect, it } from "vitest";
import { getDictionary } from "@/lib/i18n";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { walkInText } from "./walkInText";

const flat = (v: unknown): string[] => (typeof v === "string" ? [v] : typeof v === "function" ? [String(v("luni"))] : v && typeof v === "object" ? Object.values(v).flatMap(flat) : []);

describe("the walk-in pages' wording", () => {
  it("Romanian says «tu» everywhere, never «voi»", () => {
    const t = walkInText(getDictionary("ro"), "ro");
    const { staffConflict: _staff, ...orderSend } = t.orderSend;
    void _staff;
    const said = [t.mug.mugProductOtherHint, t.notebook.notebookProductOtherHint, t.pen.penProductOtherHint, t.upload.phoneError, t.upload.dataNotice, t.upload.gdprSubmit, t.privacy.successReminder, ...flat(orderSend), ...flat(t.success)];
    for (const s of said) expect(s).not.toMatch(/\bdvs|dumneavoastr|\bVă\b|(?:^|[\s:—])\p{L}+(?:ați|eți|iți|îți)(?=[\s,.:;—]|$)/u);
  });

  it("the wishes field is called by its name, a notebook «carnet»", () => {
    for (const [l, word] of [["ro", "dorințe"], ["ru", "пожелани"], ["en", "wishes"]] as const) {
      const t = walkInText(getDictionary(l), l);
      expect(constructorT(l)("notes").toLowerCase()).toContain(word);
      for (const h of [t.mug.mugProductOtherHint, t.notebook.notebookProductOtherHint, t.pen.penProductOtherHint]) expect(h).toContain(word);
    }
    expect(walkInText(getDictionary("ro"), "ro").notebook.productNotebook).toBe("Carnet");
  });
});
