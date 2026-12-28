import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GRAPHICS } from "./catalog.gen";
import { GRAPHIC_SECTION_NAMES } from "./sectionNames";
import { GRAPHIC_SECTIONS, type GraphicArt, type GraphicSection } from "./types";

const artDir = path.join(process.cwd(), "public/studio/graphics");
const art = Object.fromEntries(
  GRAPHIC_SECTIONS.map((s) => [s, JSON.parse(fs.readFileSync(path.join(artDir, `${s}.json`), "utf8"))]),
) as Record<GraphicSection, Record<string, GraphicArt>>;
const all = GRAPHIC_SECTIONS.flatMap((s) => Object.entries(art[s]).map(([id, a]) => ({ id, a })));

const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** End points of every segment; throws on anything that is not a valid path. */
function pathPoints(d: string): [number, number][] {
  const points: [number, number][] = [];
  let [x, y, sx, sy] = [0, 0, 0, 0];
  const parts = d.match(/[a-z][^a-z]*/gi) ?? [];
  if (parts.join("") !== d || !/^m/i.test(d)) throw new Error("not a path");
  for (const part of parts) {
    const cmd = part[0];
    const low = cmd.toLowerCase();
    const need = ARGS[low];
    if (need === undefined) throw new Error(`command ${cmd}`);
    const body = part.slice(1);
    const numbers = body.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? [];
    if (body.replace(/-?(?:\d+\.?\d*|\.\d+)/g, "").replace(/[\s,]/g, "") !== "") throw new Error(`text in ${part}`);
    if (numbers.some((n) => (n.split(".")[1] ?? "").length > 2)) throw new Error(`more than 2 decimals in ${part}`);
    if (need === 0) {
      if (numbers.length) throw new Error("numbers after z");
      [x, y] = [sx, sy];
      continue;
    }
    if (!numbers.length || numbers.length % need) throw new Error(`${numbers.length} numbers for ${cmd}`);
    for (let i = 0; i < numbers.length; i += need) {
      const n = numbers.slice(i, i + need).map(Number);
      const rel = cmd === low;
      if (low === "h") x = n[0] + (rel ? x : 0);
      else if (low === "v") y = n[0] + (rel ? y : 0);
      else [x, y] = [n[need - 2] + (rel ? x : 0), n[need - 1] + (rel ? y : 0)];
      if (low === "m" && i === 0) [sx, sy] = [x, y];
      points.push([x, y]);
    }
  }
  return points;
}

describe("graphics library", () => {
  it("has unique kebab-case ids", () => {
    const ids = GRAPHICS.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))).toEqual([]);
  });

  it("has art for every entry and an entry for every art", () => {
    for (const s of GRAPHIC_SECTIONS) {
      const listed = GRAPHICS.filter((g) => g.section === s).map((g) => g.id);
      expect(listed.length, s).toBeGreaterThan(0);
      expect(Object.keys(art[s]).sort(), s).toEqual([...listed].sort());
    }
  });

  it("names every graphic and section in three languages", () => {
    for (const g of GRAPHICS) {
      expect(g.name.ro, g.id).toMatch(/^\P{Script=Cyrillic}+$/u);
      expect(g.name.ro, `${g.id}: ș and ț with a comma`).not.toMatch(/[şţŞŢ]/);
      expect(g.name.ru, g.id).toMatch(/\p{Script=Cyrillic}/u);
      expect(g.name.en, g.id).toMatch(/^\P{Script=Cyrillic}+$/u);
      expect(g.keys, g.id).toBe(g.keys.toLowerCase().trim().replace(/\s+/g, " "));
      expect(g.keys.length, g.id).toBeGreaterThan(5);
      const words = `${g.name.ro} ${g.name.ru} ${g.name.en} ${g.keys}`.split(/[\s-]+/);
      const mixed = words.filter((w) => /\p{Script=Latin}/u.test(w) && /\p{Script=Cyrillic}/u.test(w));
      expect(mixed, `${g.id}: Latin and Cyrillic letters in one word`).toEqual([]);
    }
    for (const lang of ["ro", "ru", "en"] as const)
      for (const s of GRAPHIC_SECTIONS) expect(GRAPHIC_SECTION_NAMES[lang][s].length).toBeGreaterThan(2);
  });

  it("does not repeat a name inside a section", () => {
    for (const lang of ["ro", "ru", "en"] as const) {
      const names = GRAPHICS.map((g) => `${g.section} ${g.name[lang]}`);
      expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    }
  });

  it("keeps art inside the contract", () => {
    for (const { id, a } of all) {
      expect(a.w, id).toBeGreaterThan(0);
      expect(a.h, id).toBeGreaterThan(0);
      expect(a.colors.length, id).toBeGreaterThan(0);
      expect(a.colors.length, id).toBeLessThanOrEqual(8);
      expect(new Set(a.colors).size, id).toBe(a.colors.length);
      for (const c of a.colors) expect(c, id).toMatch(/^#[0-9a-f]{6}$/);
      expect([...new Set(a.paths.map((p) => p.c))].sort(), `${id}: every colour is used`).toEqual(a.colors.map((_, i) => i));
      expect(a.paths.length, id).toBeLessThanOrEqual(60);
      expect(a.paths.reduce((n, p) => n + p.d.length, 0), id).toBeLessThanOrEqual(8000);
      for (const p of a.paths) expect(p.e === undefined || p.e === 1, id).toBe(true);
    }
  });

  it("has valid paths that stay inside the box", () => {
    for (const { id, a } of all) {
      for (const p of a.paths) {
        let points: [number, number][] = [];
        expect(() => (points = pathPoints(p.d)), id).not.toThrow();
        const outside = points.filter(([x, y]) => !(x >= -0.2 && y >= -0.2 && x <= a.w + 0.2 && y <= a.h + 0.2));
        expect(outside, id).toEqual([]);
      }
    }
  });

  it("stays small enough to load", () => {
    for (const s of GRAPHIC_SECTIONS) expect(fs.statSync(path.join(artDir, `${s}.json`)).size, s).toBeLessThan(150 * 1024);
    expect(fs.statSync(path.join(process.cwd(), "src/lib/studio/graphics/catalog.gen.ts")).size).toBeLessThan(150 * 1024);
  });

  it("ships the licences of the third-party sets", () => {
    for (const set of ["fluentui-emoji", "phosphor-icons-core"]) {
      const text = fs.readFileSync(path.join(process.cwd(), `src/lib/studio/graphics/licenses/${set}.txt`), "utf8");
      expect(text).toContain("MIT License");
      expect(text).toContain("Permission is hereby granted");
    }
  });
});
