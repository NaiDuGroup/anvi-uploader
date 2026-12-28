import { describe, expect, it } from "vitest";
import { SHOP_BC_PACKS } from "./businessCards";
import { SHOP_LANGS, type Localized } from "./i18n";
import { SHOP_LF_PRODUCTS } from "./largeFormat";
import { HOME_SEO, LF_SEO_TITLE, PRINT_SEO, printSeoMeta, printSeoText } from "./printSeo";
import { psProduct } from "./printShop/config";

describe("search texts of the printing pages", () => {
  const pages = Object.values(PRINT_SEO);
  const metas = [HOME_SEO, ...pages];

  it("titles and descriptions fit a search result, name the city and differ per page", () => {
    for (const lang of SHOP_LANGS) {
      const titles = [...metas.map((m) => printSeoMeta(m, lang).title), ...SHOP_LF_PRODUCTS.map((p) => LF_SEO_TITLE[p][lang])];
      expect(new Set(titles).size).toBe(titles.length);
      for (const x of titles) {
        expect(x.length, x).toBeLessThanOrEqual(60);
        expect(x).toMatch(lang === "ru" ? /Кишин/ : /Chișinău/);
      }
      for (const m of metas) {
        const { description } = printSeoMeta(m, lang);
        expect(description.length, description).toBeLessThanOrEqual(180);
      }
    }
  });

  it("no placeholder is left unfilled", () => {
    const all: Localized[] = pages.flatMap((p) => [p.title, p.description, p.heading, ...p.text, ...p.faq.flatMap((f) => [f.q, f.a])]);
    for (const lang of SHOP_LANGS) for (const x of all) expect(printSeoText(x, lang)).not.toMatch(/[{}]|undefined|NaN/);
  });

  it("the minimum runs in the text are the shop's own", () => {
    expect(SHOP_BC_PACKS[0]).toBe(100);
    expect(psProduct("flyers")!.packs[0]).toBe(50);
    expect(psProduct("menus")!.packs[0]).toBe(5);
    expect(psProduct("stickerSheets")!.packs[0]).toBe(1);
  });

  it("the magnets page answers 2–3 working days, the photo page 1–2", () => {
    const said = (page: "magnets" | "print", lang: (typeof SHOP_LANGS)[number]) =>
      PRINT_SEO[page].faq.map((f) => printSeoText(f.a, lang)).join(" ").match(/\d–\d (zile|рабочих|working)/g);
    const word = { ro: "zile", ru: "рабочих", en: "working" };
    for (const lang of SHOP_LANGS) {
      expect(said("magnets", lang)).toEqual([`2–3 ${word[lang]}`]);
      expect(said("print", lang)).toEqual([`1–2 ${word[lang]}`]);
    }
  });

  it("the print-shop page names the longer lead time of invitations", () => {
    const days = String(psProduct("invitations")!.leadDays);
    for (const lang of SHOP_LANGS) {
      const answers = PRINT_SEO.tipografie.faq.map((f) => printSeoText(f.a, lang)).join(" ");
      expect(answers).toMatch(new RegExp(`(de la|от|from) ${days} `));
    }
  });
});
