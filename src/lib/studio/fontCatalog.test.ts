import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FONT_OPTIONS } from "@/lib/editor/editorPalette";
import { STUDIO_FONTS, STUDIO_FONT_MOODS, STUDIO_FONT_PAIRS, STUDIO_ONLY_FONTS, pickStudioFonts, studioFontByFamily } from "./fontCatalog";
import { STUDIO_PARTNER_FONTS, cyrillicPartner } from "./artFonts";
import type { StudioTextLayer } from "./document";
import { newTextPair } from "./textPair";

const FONT_DIR = join(process.cwd(), "src/fonts");
const REG = readFileSync(join(process.cwd(), "src/lib/studio/studioNextFonts.ts"), "utf8");

describe("studio fonts", () => {
  it("57 fonts, the shared ones first and unchanged, no id / family / variable twice", () => {
    expect(STUDIO_FONTS).toHaveLength(57);
    expect(STUDIO_FONTS.slice(0, FONT_OPTIONS.length).map((f) => f.family)).toEqual(FONT_OPTIONS.map((f) => f.family));
    for (const key of ["id", "family", "cssVar"] as const) expect(new Set(STUDIO_FONTS.map((f) => f[key])).size).toBe(57);
  });

  it("every Studio font is registered, and its files and licence are in the repository", () => {
    for (const f of STUDIO_ONLY_FONTS) expect(REG, f.id).toContain(`variable: "${f.cssVar.slice(4, -1)}"`);
    // The Cyrillic partners are registered too, but are no choice of the picker.
    for (const p of STUDIO_PARTNER_FONTS) {
      expect(REG, p.family).toContain(`variable: "${p.cssVar.slice(4, -1)}"`);
      expect(studioFontByFamily(p.family), p.family).toBeNull();
    }
    expect(REG.match(/localFont\(/g)).toHaveLength(STUDIO_ONLY_FONTS.length + STUDIO_PARTNER_FONTS.length);
    const files = [...REG.matchAll(/fonts\/([a-z0-9]+)\/([\w-]+\.woff2)/g)];
    expect(files.length).toBeGreaterThanOrEqual(STUDIO_ONLY_FONTS.length);
    for (const [, dir, file] of files) expect(existsSync(join(FONT_DIR, dir!, file!)), `${dir}/${file}`).toBe(true);
    for (const dir of readdirSync(FONT_DIR)) if (!dir.startsWith(".")) expect(existsSync(join(FONT_DIR, dir, "OFL.txt")), dir).toBe(true);
  });

  it("the display fonts of the drawn mugs are found in the picker; a partner stands in only for a font without Cyrillic", () => {
    for (const [f, mood] of [["Shrikhand", "festive"], ["Pinyon Script", "festive"], ["DM Serif Display", "elegant"], ["Bodoni Moda", "elegant"], ["Titan One", "kids"], ["Rubik Black", "poster"], ["Graduate", "poster"]] as const) {
      expect(pickStudioFonts({ mood, query: "", text: "Ștefania" }).map((x) => x.family)).toContain(f);
    }
    for (const f of STUDIO_FONTS) if (cyrillicPartner(f.family)) expect(f.latinOnly, f.family).toBe(true);
  });

  it("every mood has a choice for a Cyrillic text", () => {
    for (const m of STUDIO_FONT_MOODS) expect(STUDIO_FONTS.filter((f) => f.mood === m && !f.latinOnly).length, m).toBeGreaterThanOrEqual(4);
  });

  it("searches by the font's name and by the mood in any language, accents ignored", () => {
    const find = (query: string) => pickStudioFonts({ mood: null, query, text: "" }).map((f) => f.family);
    expect(find("lobs")).toEqual(["Lobster"]);
    expect(find("Детские")).toEqual(find("copii"));
    expect(find("mana")).toContain("Caveat");
    expect(find("zzz")).toEqual([]);
  });

  it("puts the fonts without Cyrillic last for a Cyrillic text", () => {
    const list = pickStudioFonts({ mood: "festive", query: "", text: "С днём рождения" });
    const firstLatin = list.findIndex((f) => f.latinOnly);
    expect(firstLatin).toBeGreaterThan(0);
    expect(list.slice(firstLatin).every((f) => f.latinOnly)).toBe(true);
    expect(pickStudioFonts({ mood: "festive", query: "", text: "La mulți ani" })).toHaveLength(list.length);
  });

  it("does not offer Parisienne (no ș / ț), but still draws the layouts that use it", () => {
    for (const text of ["", "С днём рождения"]) expect(pickStudioFonts({ mood: null, query: "", text }).map((f) => f.family)).not.toContain("Parisienne");
    expect(pickStudioFonts({ mood: null, query: "parisienne", text: "" })).toEqual([]);
    expect(studioFontByFamily("Parisienne")?.cssVar).toBe("var(--font-mug-parisienne)");
    expect(STUDIO_FONT_PAIRS.flatMap((p) => [p.title, p.body])).not.toContain("Parisienne");
  });

  it("pairs use known fonts with Cyrillic", () => {
    for (const p of STUDIO_FONT_PAIRS) for (const f of [p.title, p.body]) expect(studioFontByFamily(f)?.latinOnly, f).toBeFalsy();
    for (const p of STUDIO_FONT_PAIRS) for (const f of [p.title, p.body]) expect(studioFontByFamily(f), f).not.toBeNull();
  });
});

describe("newTextPair", () => {
  // A wide font: a letter as wide as it is high.
  const fit = (l: StudioTextLayer): StudioTextLayer => ({ ...l, w: l.text.length * l.sizePt * 0.3528, h: l.sizePt * 0.3528 * 1.2 });
  for (const [name, area] of [["mug", { widthMm: 210, heightMm: 95 }], ["notebook", { widthMm: 138, heightMm: 200 }], ["thermos", { widthMm: 170, heightMm: 25 }], ["upright thermos", { widthMm: 25, heightMm: 170 }], ["pen", { widthMm: 40, heightMm: 6 }]] as const) {
    it(`${name}: both texts inside the area, one under the other`, () => {
      const [a, b] = newTextPair(area, STUDIO_FONT_PAIRS[7]!, { title: "Ваш заголовок", body: "Подзаголовок" }, fit);
      for (const l of [a, b]) {
        expect(l.x).toBeGreaterThanOrEqual(0);
        expect(l.y).toBeGreaterThanOrEqual(0);
        expect(l.x + l.w).toBeLessThanOrEqual(area.widthMm + 0.01);
        expect(l.y + l.h).toBeLessThanOrEqual(area.heightMm + 0.01);
      }
      expect(b.y).toBeGreaterThanOrEqual(a.y + a.h - 0.01);
      expect(a.fontFamily).toBe("Unbounded");
    });
  }

  it("goes to a free spot beside a design in the middle, smaller when it has to", () => {
    const area = { widthMm: 210, heightMm: 95 };
    const middle = { x: 20, y: 25, w: 170, h: 45 };
    const [a, b] = newTextPair(area, STUDIO_FONT_PAIRS[0]!, { title: "Ваш заголовок", body: "Подзаголовок" }, fit, [middle]);
    for (const l of [a, b]) expect(l.y + l.h <= middle.y || l.y >= middle.y + middle.h).toBe(true);
    expect(a.sizePt).toBeLessThan(newTextPair(area, STUDIO_FONT_PAIRS[0]!, { title: "Ваш заголовок", body: "Подзаголовок" }, fit)[0].sizePt);
  });
});
