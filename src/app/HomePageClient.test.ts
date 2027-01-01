import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { getDictionary, type Locale } from "@/lib/i18n";
import { ServerLocaleProvider } from "@/stores/useLanguageStore";
import { walkInText } from "@/lib/walkIn/walkInText";
import HomePageClient from "./HomePageClient";

function tiles(locale: Locale, mousePad = false): { label: string; cls: string }[] {
  const home = createElement(HomePageClient, { showPublicCabinetLoginCta: false, mousePad } as Parameters<typeof HomePageClient>[0]);
  const html = renderToStaticMarkup(createElement(ServerLocaleProvider, { locale }, home));
  const grid = html.slice(html.indexOf("grid grid-cols-6"));
  return [...grid.slice(0, grid.indexOf("border-dashed")).matchAll(/class="([^"]*\brounded-xl[^"]*)".*?<span[^>]*>([^<]+)<\/span>/g)].map((m) => ({ cls: m[1]!, label: m[2]! }));
}

describe("walk-in home: product tiles", () => {
  /** Places each tile takes of a row of six. */
  const spans = (all: { cls: string }[]): number[] => all.map((x) => Number(/\bcol-span-(\d)\b/.exec(x.cls)?.[1]));

  it.each(["ro", "ru", "en"] as const)("%s: documents and photos, then mug, notebook, pen, thermos, pillow, puzzle in full rows", (locale) => {
    const t = walkInText(getDictionary(locale), locale);
    const all = tiles(locale);
    expect(all.map((x) => x.label)).toEqual([
      t.walkInPrint.docTile, t.walkInPrint.photoTile,
      t.mug.productMug, t.notebook.productNotebook, t.pen.productPen, t.thermos.productThermos, t.pillow.productPillow, t.puzzle.productPuzzle,
    ]);
    expect(spans(all)).toEqual([3, 3, 2, 2, 2, 2, 2, 2]);
  });

  it.each(["ro", "ru", "en"] as const)("%s: the mouse pad on sale adds its tile, nine tiles are three rows of three", (locale) => {
    const all = tiles(locale, true);
    expect(all.at(-1)!.label).toBe(getDictionary(locale).mousepad.productMousepad);
    expect(spans(all)).toEqual(Array<number>(9).fill(2));
  });
});
